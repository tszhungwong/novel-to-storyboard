#!/usr/bin/env node
// The host chooses the configured generation tool. This CLI owns the durable hand-off.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { checkMedia, getFfmpeg } from './check_media.mjs';
import { reviewCuts, writeTimeline } from './merged_media.mjs';
import { prepareImageRequest } from './image_request.mjs';

const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const json = (value) => JSON.stringify(value, null, 2);
const fail = (message) => { throw new Error(message); };
const exists = fs.existsSync;
const kinds = new Set(['image', 'image_edit', 'video_i2v', 'video_t2v', 'extract_last_frame', 'still_post', 'external']);
const isVideo = (kind) => ['video_i2v', 'video_t2v', 'still_post'].includes(kind);
// 驗收時照什麼解碼：已有的參考素材檔標了 media（video、audio），其餘照任務種類
const mediaKind = (t) => t.media || (isVideo(t.kind) ? 'video' : 'image');
// 生成紀錄：送件與完成（或登記、失敗）的時間，status 會一併列出供應商與模型
const now = () => new Date().toISOString();
const logOf = (r) => Object.fromEntries(['provider', 'model', 'startedAt', 'finishedAt'].filter(k => r?.[k]).map(k => [k, r[k]]));
const mediaValidation = 1;

function fingerprint(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const digest = crypto.createHash('sha256');
    const buffer = Buffer.alloc(1024 * 1024);
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) digest.update(buffer.subarray(0, count));
    return digest.digest('hex');
  } finally { fs.closeSync(fd); }
}

function loadGraph(plan, goal, selected, records, single) {
  if (plan.schemaVersion !== 1 || !Array.isArray(plan.tasks) || !Array.isArray(plan.shots)) fail('不支援的製作清單');
  const tasks = new Map();
  for (const t of plan.tasks) {
    if (typeof t.id !== 'string' || !t.id || tasks.has(t.id) || !kinds.has(t.kind) || !Array.isArray(t.inputs)) fail('無效或重複的任務：' + t.id);
    tasks.set(t.id, t);
  }
  const shots = plan.shots.filter(s => !selected.length || selected.includes(s.id));
  const shotIds = new Set(shots.map(s => s.id));
  const alternatives = new Map(), groups = new Map();
  for (const merge of plan.merges || []) {
    if (!Array.isArray(merge.shots) || merge.shots.length < 2 || !tasks.has(merge.video) || groups.has(merge.video)) fail('無效的合併段：' + merge.id);
    const members = merge.shots.map(({ id }) => plan.shots.find(s => s.id === id) || fail('合併段找不到鏡號：' + id));
    const covered = goal === 'clips' && members.every(s => shotIds.has(s.id));
    // Preserve previously commissioned individual takes when returning to a wider scope.
    const awaitingSolo = records.get(merge.video)?.status === 'retry_requested' &&
      members.some(s => ['started', 'submitted'].includes(records.get(s.video)?.status));
    const automatic = covered && !single && !awaitingSolo && (records.has(merge.video) || members.every(s => !records.has(s.video)));
    groups.set(merge.video, { merge, covered });
    for (const s of members) {
      if (alternatives.has(s.video)) fail('合併段的鏡號重疊：' + s.id);
      const individualTake = goal === 'clips' && single && selected.includes(s.id);
      alternatives.set(s.video, { merge, automatic, individualTake, shot: s });
    }
  }
  const order = [];
  const visited = new Set(), visiting = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) fail('製作依賴成環：' + id);
    const task = tasks.get(id);
    if (!task) fail('找不到任務：' + id);
    visiting.add(id);
    const alt = alternatives.get(id);
    const take = alt && records.get(alt.merge.video);
    const inFlight = goal === 'clips' && ['started', 'submitted'].includes(take?.status);
    if (alt && (groups.get(alt.merge.video).covered || take?.review || inFlight)) visit(alt.merge.video);
    for (const input of task.inputs) visit(input.taskId);
    for (const ref of task.optionalReferences || []) visit(ref.taskId);
    visiting.delete(id);
    visited.add(id);
    order.push(task);
  }
  if (!['frames', 'clips'].includes(goal)) fail('goal 請用 frames 或 clips');
  for (const id of selected) if (!plan.shots.some(s => s.id === id)) fail('找不到鏡號：' + id);
  if (!shots.length) fail('清單沒有可製作的鏡頭');
  const targets = new Set();
  for (const s of shots) {
    const ids = goal === 'frames' ? [s.firstFrame, s.tailFrame].filter(Boolean) : [s.video];
    for (const id of ids) { visit(id); targets.add(id); }
  }
  if (!targets.size) fail('此範圍沒有對應產物');
  return { order, targets, alternatives, groups, shots };
}

function generationSignature(inputSignature, references) {
  if (!references.length) return inputSignature;
  return hash(JSON.stringify([inputSignature, references.map(ref => [ref.taskId, ref.digest])]));
}

function getView(graph, records, goal) {
  const byId = new Map(), checked = new Map();
  let upgraded = false;
  for (const t of graph.order) {
    const refs = t.inputs.map(i => ({ ...i, dependency: byId.get(i.taskId) }));
    const optionalReferences = (t.optionalReferences || []).map(ref => {
      const { file, digest } = byId.get(ref.taskId);
      return { ...ref, file, digest };
    });
    const ready = refs.every(i => i.dependency.status === 'done');
    // Include the full dependency identity even when a reference is being regenerated.
    const recipeSignature = hash(JSON.stringify(t));
    const inputSignature = hash(JSON.stringify([t, refs.map(i => [i.dependency.signature, i.dependency.digest])]));
    const record = records.get(t.id);
    const adopted = (record?.adoptedReferences || []).map(ref =>
      optionalReferences.find(candidate => candidate.taskId === ref.taskId) || { taskId: ref.taskId, digest: null });
    const computed = generationSignature(inputSignature, adopted);
    const unknownReferences = optionalReferences.length > 0 && record && !record.adoptedReferences &&
      (record.origin === 'generated' || ['started', 'submitted'].includes(record.status));
    if (record && !record.attemptId && (record.origin === 'generated' || ['started', 'submitted', 'failed'].includes(record.status))) {
      record.attemptId = crypto.randomUUID();
      upgraded = true;
    }
    if (record?.status === 'done' && exists(record.file) && !checked.has(record.file)) checked.set(record.file, fingerprint(record.file));
    let intact = record?.status === 'done' && checked.has(record.file) && checked.get(record.file) === record.digest;
    let validationError;
    if (intact && record.mediaValidation !== mediaValidation) {
      try {
        checkMedia(record.file, mediaKind(t));
        intact = fingerprint(record.file) === record.digest;
        if (intact) {
          record.mediaValidation = mediaValidation;
          upgraded = true;
        }
      } catch (error) {
        intact = false;
        validationError = error.message;
      }
    }
    if (intact && unknownReferences) validationError = '舊生成紀錄缺少可選參考圖採用明細，請核對成品後綁定或 retry 重做';
    const bound = intact && record.origin === 'bound' && record.recipeSignature === recipeSignature;
    const signature = bound ? recipeSignature : computed;
    let status = 'waiting', digest = null, file = null;
    if (intact && !unknownReferences && record.signature === signature) {
      status = 'done'; file = record.file; digest = record.digest;
    }
    if (validationError) {
      status = 'needs_validation';
    } else if (record?.status === 'failed') {
      status = 'failed';
    } else if (record && ['started', 'submitted'].includes(record.status)) {
      status = !unknownReferences && record.signature === signature ? record.status : 'changed_during_job';
    } else if (status !== 'done') {
      const needsClip = isVideo(t.kind);
      if (t.kind === 'external' || (goal === 'frames' && needsClip)) status = 'needs_file';
      else if (ready) status = 'ready';
    }
    const item = { id: t.id, kind: t.kind, status, signature, inputSignature, recipeSignature, file, digest, task: t,
      inputs: refs.map(({ dependency, ...input }) => ({ ...input, file: dependency.file })),
      ...(optionalReferences.length ? { optionalReferences } : {}),
      ...(record?.adoptedReferences ? { adoptedReferences: record.adoptedReferences } : {}),
      ...(record?.imageRequest ? { imageRequest: record.imageRequest } : {}),
      ...(record?.attemptId ? { attemptId: record.attemptId } : {}),
      ...(record?.job ? { job: record.job } : {}),
      ...(validationError ? { registeredFile: record.file, reason: validationError } : record?.reason ? { reason: record.reason } : {}) };
    const group = graph.groups.get(t.id);
    if (group && status === 'done') {
      item.reviewSignature = hash(JSON.stringify([group.merge, signature, digest, record.attemptId || record.takeId || file]));
      item.review = record.review?.signature === item.reviewSignature ? record.review.cuts : null;
    }
    const alt = graph.alternatives.get(t.id);
    const source = alt && byId.get(alt.merge.video);
    if (source && !['done', 'started', 'submitted', 'changed_during_job'].includes(status)) {
      const cut = source.review?.find(c => c.id === alt.shot.id);
      if (!alt.individualTake && cut?.file && exists(cut.file) && fingerprint(cut.file) === cut.digest) {
        Object.assign(item, { status: 'done', file: cut.file, digest: cut.digest, cut, mergeId: alt.merge.id,
          attemptId: undefined, job: undefined, reason: undefined, registeredFile: undefined, adoptedReferences: undefined,
          signature: hash(JSON.stringify([source.reviewSignature, cut])) });
      } else if (status !== 'failed' && (['started', 'submitted', 'changed_during_job'].includes(source.status) ||
          (alt.automatic && (cut?.file || !cut) && source.status !== 'failed'))) {
        item.status = source.status === 'done' ? 'needs_review' : 'waiting';
        item.reviewTaskId = source.id;
        item.inputs = [{ taskId: source.id, role: 'source', file: source.file }];
      }
    }
    byId.set(t.id, item);
  }
  return { view: byId, upgraded };
}

function main() {
  const args = process.argv.slice(2);
  const planPath = path.resolve(args.shift() || '');
  const command = args.shift() || 'next';
  function option(name, fallback) {
    const index = args.indexOf(name);
    if (index < 0) return fallback;
    const pair = args.splice(index, 2);
    if (!pair[1]) fail('缺少 ' + name + ' 的值');
    return pair[1];
  }
  const goal = option('--goal', 'clips');
  const single = args.includes('--no-merges');
  if (single) args.splice(args.indexOf('--no-merges'), 1);
  const selected = option('--shots', '').split(',').filter(Boolean);
  const runDir = path.resolve(option('--state-dir', planPath + '.run'));
  const provider = option('--provider', null), model = option('--model', null);
  if ((provider || model) && command !== 'start') fail('供應商與模型在 start 時記錄');
  const imageRequestFile = option('--image-request', null);
  if (imageRequestFile && command !== 'start') fail('--image-request 只用於圖片任務的 start');
  const attemptId = option('--attempt', null);
  const callback = ['submitted', 'finish', 'failed', 'retry'].includes(command);
  if (callback && !attemptId) fail(command + ' 需要送件時保存的 --attempt 嘗試 ID');
  if (!callback && attemptId) fail(command + ' 不接受 --attempt');
  const useReferences = new Set();
  while (args.includes('--use-ref')) {
    if (command !== 'start') fail('採用的參考圖在 start 時記錄');
    const ref = option('--use-ref');
    if (useReferences.has(ref)) fail('重複選用參考圖：' + ref);
    useReferences.add(ref);
  }
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8').replace(/^\uFEFF/, ''));
  fs.mkdirSync(runDir, { recursive: true });
  const lock = path.join(runDir, 'write.lock'), state = path.join(runDir, 'state.json');
  // Never steal an active writer's lock. A crashed writer leaves an inspectable PID.
  let lockFd;
  try { lockFd = fs.openSync(lock, 'wx'); } catch (e) {
    if (e.code === 'EEXIST') fail('製作狀態正在使用。若程序已終止，確認鎖內主機與 PID 再移除 ' + lock);
    throw e;
  }
  try {
    fs.writeFileSync(lockFd, json({ pid: process.pid, host: os.hostname() }));
    const data = exists(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : { version: 2, episode: plan.episode, records: [] };
    if (![1, 2].includes(data.version) || data.episode !== plan.episode) fail('狀態檔的版本或集數不符');
    const records = new Map(data.records);
    const graph = loadGraph(plan, goal, selected, records, single);
    function persist() {
      const temp = state + '.' + crypto.randomBytes(8).toString('hex');
      try {
        fs.writeFileSync(temp, json({ ...data, version: 2, records: [...records] }) + '\n', { flag: 'wx' });
        fs.renameSync(temp, state);
      } finally { if (exists(temp)) fs.unlinkSync(temp); }
    }
    const { view, upgraded } = getView(graph, records, goal);
    const needed = new Set();
    function need(id) {
      const item = view.get(id);
      if (needed.has(id) || item.status === 'done') return;
      needed.add(id);
      if (['waiting', 'ready', 'needs_review'].includes(item.status)) item.inputs.forEach(i => need(i.taskId));
    }
    graph.targets.forEach(need);
    if (['next', 'status', 'timeline'].includes(command)) {
      if (args.length) fail('多餘參數：' + args.join(' '));
      if (upgraded) persist();
      const tasks = [...view.values()];
      const complete = [...graph.targets].every(id => view.get(id).status === 'done');
      if (command === 'timeline') {
        if (goal !== 'clips' || !complete) fail('時間線需要選定鏡頭的已驗收影片');
        return writeTimeline(runDir, plan.episode, graph.shots, view);
      }
      if (command === 'next') {
        const pending = tasks.filter(t => needed.has(t.id));
        const active = pending.find(t => ['submitted', 'started', 'failed', 'changed_during_job', 'needs_validation'].includes(t.status));
        let next = active || pending.find(t => t.status === 'needs_review') || pending.find(t => t.status === 'ready') || pending.find(t => t.status === 'needs_file');
        if (next?.status === 'needs_review') {
          const source = view.get(next.reviewTaskId);
          next = { ...source, status: 'needs_review', expectedCuts: graph.groups.get(source.id).merge.shots };
        }
        return { complete, next: complete ? null : next, outputs: complete ? [...graph.targets].map(id => view.get(id).file) : [] };
      }
      return { complete, tasks: tasks.map(({ id, status, file, registeredFile, attemptId, job, reason, adoptedReferences, mergeId, cut, reviewSignature, review }) =>
        ({ id, status, file, registeredFile, attemptId, job, reason, adoptedReferences, mergeId, cut, reviewSignature, review, ...logOf(records.get(id)) })) };
    }
    const id = args.shift(), current = view.get(id);
    if (!current) fail('任務不在所選範圍內：' + id);
    const old = records.get(id);
    if (callback && attemptId !== old?.attemptId) fail('嘗試 ID 不符；此回報不屬於目前的任務');
    const { signature } = current;
    const expect = (...allowed) => { if (!allowed.includes(current.status)) fail(id + ' 當前狀態：' + current.status); };
    function saveFile(file, origin) {
      const absolute = path.resolve(file);
      const digest = fingerprint(absolute);
      checkMedia(absolute, mediaKind(current.task));
      if (digest !== fingerprint(absolute)) fail('驗收期間檔案已改動，請等寫入完成');
      records.set(id, { signature: origin === 'bound' ? current.recipeSignature : signature,
        recipeSignature: current.recipeSignature, status: 'done', file: absolute, digest, origin, mediaValidation, finishedAt: now(),
        ...(origin === 'bound' && graph.groups.has(id) ? { takeId: crypto.randomUUID() } : {}),
        ...(origin === 'generated' ? { provider: old.provider, model: old.model, job: old.job, startedAt: old.startedAt,
          attemptId: old.attemptId, adoptedReferences: old.adoptedReferences || [],
          ...(old.imageRequest ? { imageRequest: old.imageRequest } : {}) } : {}) });
    }
    switch (command) {
      case 'start': {
        expect('ready');
        if (!needed.has(id)) fail('目前選取的交付範圍不需要此任務');
        if (args.shift() !== signature) fail('清單或依賴已更新，請重新讀取 next');
        if (current.kind === 'extract_last_frame') fail('抽幀請用 extract');
        const adoptedReferences = (current.optionalReferences || []).filter(ref => useReferences.has(ref.taskId));
        if (adoptedReferences.length !== useReferences.size) fail('選用的參考圖不在本任務的候選清單');
        for (const ref of adoptedReferences) if (!ref.file || !ref.digest) fail('選用的參考圖尚未驗收：' + ref.taskId);
        const imageTask = current.kind === 'image' || current.kind === 'image_edit';
        if (imageRequestFile && !imageTask) fail('--image-request 只用於圖片任務的 start');
        const imageRequest = imageTask ? prepareImageRequest(current.task,
          [...current.inputs, ...adoptedReferences].map(input => ({ ...input, digest: view.get(input.taskId).digest })),
          imageRequestFile ? JSON.parse(fs.readFileSync(imageRequestFile, 'utf8').replace(/^\uFEFF/, '')) : undefined,
          plan.imageReferenceSyntax, fingerprint) : undefined;
        records.set(id, { signature: generationSignature(current.inputSignature, adoptedReferences),
          status: 'started', attemptId: crypto.randomUUID(), provider, model, adoptedReferences, startedAt: now(),
          ...(imageRequest ? { imageRequest } : {}) });
        break;
      }
      case 'submitted': {
        const job = args.shift(); if (!job?.trim()) fail('缺少生成服務任務 ID');
        if (job === old.job) break;
        // A recipe edit cannot undo a provider's acceptance of this exact attempt.
        if (old.status !== 'started') fail(id + ' 已結束或已登記其他服務任務');
        records.set(id, { ...old, status: 'submitted', job });
        break;
      }
      case 'finish': {
        const file = args.shift() || fail('缺少驗收後的本機檔案');
        if (current.status === 'done' && current.file === path.resolve(file) && old.origin === 'generated') break;
        expect('submitted', 'started');
        saveFile(file, 'generated');
        break;
      }
      case 'bind': {
        expect('ready', 'needs_file', 'needs_validation', 'needs_review', 'done', 'waiting');
        const file = args.shift() || fail('缺少已定稿的本機檔案');
        if (graph.groups.has(id) && !graph.groups.get(id).covered) fail('登記合併段須選取完整段落');
        if (current.status === 'done' && old?.origin === 'bound' && current.file === old.file && old.file === path.resolve(file)) break;
        saveFile(file, 'bound');
        break;
      }
      case 'review': {
        const group = graph.groups.get(id);
        if (!group || !current.reviewSignature || !group.covered) fail('驗收需要已完成的合併來源及完整的鏡頭範圍');
        const cutsFile = args.shift() || fail('缺少實測切點 JSON');
        if (args.shift() !== current.reviewSignature) fail('合併來源已改動，請讀取新的 reviewSignature');
        if (args.length) fail('多餘參數：' + args.join(' '));
        const cuts = JSON.parse(fs.readFileSync(cutsFile, 'utf8').replace(/^\uFEFF/, ''));
        const review = reviewCuts(runDir, group.merge, current, cuts, fingerprint);
        if (fingerprint(current.file) !== current.digest) fail('驗收期間合併來源已改動');
        records.set(id, { ...old, review: { signature: current.reviewSignature, cuts: review } });
        break;
      }
      case 'failed': {
        const reason = args.shift() || fail('缺少失敗原因');
        if (current.status === 'failed' && old.reason === reason) break;
        expect('started', 'submitted', 'changed_during_job');
        records.set(id, { ...old, status: 'failed', reason, finishedAt: now() });
        break;
      }
      case 'retry':
        expect('failed', 'needs_validation');
        if (graph.groups.has(id)) records.set(id, { status: 'retry_requested' });
        else records.delete(id);
        break;
      case 'extract': {
        expect('ready');
        if (!needed.has(id)) fail('目前選取的交付範圍不需要此任務');
        if (current.kind !== 'extract_last_frame' || current.inputs.length !== 1) fail('此任務不是單一影片抽幀');
        const source = current.inputs[0].file;
        const out = path.join(runDir, hash(id + signature) + '.png');
        const result = spawnSync(getFfmpeg(), ['-nostdin', '-v','error','-y','-i',source,
          '-map','0:V:0','-an','-vsync','0','-update','1',out], { encoding:'utf8' });
        if (result.status !== 0) fail(result.error?.message || result.stderr || 'ffmpeg 抽幀失敗');
        saveFile(out, 'extracted');
        break;
      }
      default: fail('未知命令：' + command);
    }
    if (args.length) fail('多餘參數：' + args.join(' '));
    persist();
    const saved = records.get(id);
    return { id, status: saved?.status === 'retry_requested' ? 'reset' : saved?.status || 'reset', file: saved?.file, attemptId: saved?.attemptId,
      ...(command === 'start' ? { adoptedReferences: saved.adoptedReferences,
        ...(saved.imageRequest ? { imageRequest: saved.imageRequest } : {}) } : {}) };
  } finally { fs.closeSync(lockFd); fs.unlinkSync(lock); }
}

try { console.log(json(main())); } catch (error) { console.error(error.message); process.exitCode = 1; }
