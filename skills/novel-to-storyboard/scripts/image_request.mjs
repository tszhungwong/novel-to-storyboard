import path from 'node:path';

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const commonReferences = /(?:圖片?|图片?|附件)\s*(\d+)|(?<![a-z0-9_])(?:image|attachment)\s*(\d+)(?![a-z0-9_])/giu;

function checkReferenceNumbers(prompt, count, syntax) {
  const normalized = prompt.normalize('NFKC');
  const patterns = [commonReferences];
  for (const template of new Set(Object.values(syntax || {}))) {
    if (typeof template !== 'string' || !template.includes('{n}')) continue;
    const parts = template.normalize('NFKC').split('{n}').map(escapeRegex);
    if (!parts.some(Boolean)) continue;
    const suffix = parts.slice(1).join('(?:\\1)');
    patterns.push(new RegExp(parts[0] + '(\\d+)' + suffix + '(?!\\d)', 'giu'));
  }
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const number = Number(match[1] ?? match[2]);
      if (number < 1 || number > count) {
        throw new Error(`圖片提示詞引用「${match[0]}」，實際送件只有 ${count} 張附件`);
      }
    }
  }
}

export function prepareImageRequest(task, expected, request, syntax, fingerprint) {
  // Old hand-authored plans may have no prompt. Keep their existing start contract.
  const standardPrompt = Object.values(task.prompts || {}).find(text => typeof text === 'string' && text.trim());
  if (request === undefined && !standardPrompt) return undefined;
  const proposed = request === undefined ? { prompt: standardPrompt, attachments: expected } : request;
  if (typeof proposed?.prompt !== 'string' || !proposed.prompt.trim() || !Array.isArray(proposed.attachments)) {
    throw new Error('圖片送件需要非空的 prompt 和依上傳順序排列的 attachments');
  }
  checkReferenceNumbers(proposed.prompt, proposed.attachments.length, syntax);
  if (proposed.attachments.length !== expected.length) {
    throw new Error(`圖片送件附件數不符：清單需要 ${expected.length} 張，實際送件有 ${proposed.attachments.length} 張`);
  }
  const attachments = expected.map((input, i) => {
    const actual = proposed.attachments[i];
    if (actual?.taskId !== input.taskId || typeof actual.file !== 'string' || !actual.file.trim()) {
      throw new Error(`圖片附件 ${i + 1} 應為「${input.taskId}」（${input.role}）`);
    }
    const file = path.resolve(actual.file);
    if (fingerprint(file) !== input.digest) {
      throw new Error(`圖片附件 ${i + 1}「${input.taskId}」的檔案與已驗收素材不符`);
    }
    return { ...input, file };
  });
  return { prompt: proposed.prompt, attachments };
}
