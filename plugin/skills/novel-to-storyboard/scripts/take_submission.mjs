import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const nonblank = value => typeof value === 'string' && !!value.trim();
const textFields = ['modelLabel', 'mode', 'negativePrompt'];
const revisionLists = ['changes', 'reused', 'toRedo'];

export function readVideoSubmission(data) {
  const request = data?.request;
  if (!object(request) || !nonblank(request.provider) || !nonblank(request.model) || !nonblank(request.prompt) ||
      !Array.isArray(request.attachments)) {
    throw new Error('送件紀錄需填平台、模型、實送提示詞與依序排列的附件');
  }
  if (textFields.some(key => request[key] !== undefined && typeof request[key] !== 'string') ||
      (request.duration !== undefined && (!Number.isFinite(request.duration) || request.duration <= 0))) {
    throw new Error('送件紀錄的模型標籤、模式、負面詞或秒數格式不符');
  }
  const attachments = request.attachments.map((item) => {
    if (!object(item) || !nonblank(item.role) || !nonblank(item.label) ||
        (item.referenceId !== undefined && !nonblank(item.referenceId))) {
      throw new Error('每個送件附件需寫明用途與名稱，可附平台素材 ID');
    }
    const { role, label, referenceId } = item;
    return { role, label, ...(referenceId ? { referenceId } : {}) };
  });
  const revision = data.revision;
  if (revision !== undefined && (!object(revision) ||
      (revision.fromTake !== undefined && !nonblank(revision.fromTake)) ||
      revisionLists.some(key => revision[key] !== undefined && (!Array.isArray(revision[key]) || !revision[key].every(nonblank))))) {
    throw new Error('返修紀錄需填對照試片 ID，或這次變更、沿用與待重做的項目清單');
  }
  const optional = Object.fromEntries([...textFields, 'duration'].filter(key => request[key] !== undefined)
    .map(key => [key, request[key]]));
  return {
    request: { provider: request.provider, model: request.model, prompt: request.prompt, attachments, ...optional },
    ...(revision ? { revision: Object.fromEntries(['fromTake', ...revisionLists]
      .filter(key => revision[key] !== undefined).map(key => [key, revision[key]])) } : {}),
  };
}

export function readTakeSubmission(data) {
  if (data?.schemaVersion !== 1 || !nonblank(data.shotId) || typeof data.clipSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(data.clipSha256) || (data.jobId !== undefined && !nonblank(data.jobId))) {
    throw new Error('送件紀錄版本、鏡號、試片摘要或生成任務 ID 格式不符');
  }
  return {
    schemaVersion: 1, shotId: data.shotId, clipSha256: data.clipSha256,
    ...(data.jobId ? { jobId: data.jobId } : {}), ...readVideoSubmission(data),
  };
}

export function writeTakeSubmission(runDir, attemptId, data) {
  const receipt = readTakeSubmission(data);
  const dir = path.join(runDir, 'submissions');
  fs.mkdirSync(dir, { recursive: true });
  const key = createHash('sha256').update(attemptId).digest('hex');
  const file = path.join(dir, key + '.json');
  const content = JSON.stringify(receipt, null, 2) + '\n';
  if (fs.existsSync(file)) {
    if (fs.readFileSync(file, 'utf8') !== content) throw new Error('這次生成已有不同的送件紀錄');
    return file;
  }
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, content, { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return file;
}
