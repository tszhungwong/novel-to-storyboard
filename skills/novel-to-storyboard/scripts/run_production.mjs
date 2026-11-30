#!/usr/bin/env node
// The host chooses the configured generation tool. This CLI owns the durable hand-off.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const json = (value) => JSON.stringify(value, null, 2);
const fail = (message) => { throw new Error(message); };
const exists = fs.existsSync;
const kinds = new Set(['image', 'image_edit', 'video_i2v', 'video_t2v', 'extract_last_frame', 'still_post', 'external']);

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

function checkMedia(file, video) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(32);
  let size;
  try { size = fs.readSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
  const hex = head.toString('hex');
  const ascii = head.toString('ascii');
  const ok = video
    ? ascii.slice(4, 8) === 'ftyp' || hex.startsWith('1a45dfa3')
    : hex.startsWith('89504e470d0a1a0a') || hex.startsWith('ffd8ff') || ascii.slice(8, 12) === 'WEBP';
  if (size < 12 || !ok) fail(video ? '預期本機 MP4/MOV/WebM 影片' : '預期本機 PNG/JPEG/WebP 圖片');
  if (video && ascii.slice(4, 8) === 'ftyp') checkMovieBoxes(file);
  if (video && process.env.FFMPEG_PATH) {
    const decoded = spawnSync(process.env.FFMPEG_PATH, ['-nostdin','-v','error','-xerror','-i',file,'-map','0:v:0','-f','null','-'],
      { encoding: 'utf8' });
    if (decoded.status !== 0) fail(decoded.error?.message || decoded.stderr || '影片解碼失敗');
  }
}

// A writer can create ftyp and mdat long before the movie index (moov) exists.
function checkMovieBoxes(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const end = fs.fstatSync(fd).size, head = Buffer.alloc(16);
    let movie = false, media = false, pos = 0;
    while (pos < end) {
      if (fs.readSync(fd, head, 0, 8, pos) !== 8) fail('影片容器尚未寫完');
      const type = head.toString('ascii', 4, 8);
      let size = head.readUInt32BE(0), header = 8;
      if (size === 1) {
        if (fs.readSync(fd, head, 8, 8, pos + 8) !== 8) fail('影片容器尚未寫完');
        size = Number(head.readBigUInt64BE(8)); header = 16;
      } else if (!size) size = end - pos;
      if (!Number.isSafeInteger(size) || size < header || size > end - pos) fail('影片容器不完整');
      if (type === 'moov' && size > header) movie = true;
      if (type === 'mdat' && size > header) media = true;
      pos += size;
    }
    if (!movie || !media) fail('影片缺少索引或媒體資料，請等編碼完成');
  } finally { fs.closeSync(fd); }
}

function loadGraph(plan, goal, selected) {
  if (plan.schemaVersion !== 1 || !Array.isArray(plan.tasks) || !Array.isArray(plan.shots)) fail('不支援的製作清單');
  const tasks = new Map();
  for (const t of plan.tasks) {
    if (typeof t.id !== 'string' || !t.id || tasks.has(t.id) || !kinds.has(t.kind) || !Array.isArray(t.inputs)) fail('無效或重複的任務：' + t.id);
    tasks.set(t.id, t);
  }
  const order = [];
  const visited = new Set(), visiting = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) fail('製作依賴成環：' + id);
    const task = tasks.get(id);
    if (!task) fail('找不到任務：' + id);
    visiting.add(id);
    for (const input of task.inputs) visit(input.taskId);
    visiting.delete(id);
    visited.add(id);
    order.push(task);
  }
  if (!['frames', 'clips'].includes(goal)) fail('goal 請用 frames 或 clips');
  for (const id of selected) if (!plan.shots.some(s => s.id === id)) fail('找不到鏡號：' + id);
  const shots = plan.shots.filter(s => !selected.length || selected.includes(s.id));
  if (!shots.length) fail('清單沒有可製作的鏡頭');
  const targets = new Set();
  for (const s of shots) {
    const ids = goal === 'frames' ? [s.firstFrame, s.tailFrame].filter(Boolean) : [s.video];
    for (const id of ids) { visit(id); targets.add(id); }
  }
  if (!targets.size) fail('此範圍沒有對應產物');
  return { order, targets };
}

function getView(graph, records, goal) {
  const byId = new Map(), checked = new Map();
  for (const t of graph.order) {
    const refs = t.inputs.map(i => ({ ...i, dependency: byId.get(i.taskId) }));
    const ready = refs.every(i => i.dependency.status === 'done');
    // Include the full dependency identity even when a reference is being regenerated.
    const recipeSignature = hash(JSON.stringify(t));
    const computed = hash(JSON.stringify([t, refs.map(i => [i.dependency.signature, i.dependency.digest])]));
    const record = records.get(t.id);
    if (record?.status === 'done' && exists(record.file) && !checked.has(record.file)) checked.set(record.file, fingerprint(record.file));
    const intact = record?.status === 'done' && checked.get(record.file) === record.digest;
    const bound = intact && record.origin === 'bound' && record.recipeSignature === recipeSignature;
    const signature = bound ? recipeSignature : computed;
    let status = 'waiting', digest = null, file = null;
    if (intact && record.signature === signature) {
      status = 'done'; file = record.file; digest = record.digest;
    }
    if (record && ['started', 'submitted', 'failed'].includes(record.status)) {
      status = record.signature === signature ? record.status : 'changed_during_job';
    } else if (status !== 'done') {
      const needsClip = ['video_i2v', 'video_t2v', 'still_post'].includes(t.kind);
      if (t.kind === 'external' || (goal === 'frames' && needsClip)) status = 'needs_file';
      else if (ready) status = 'ready';
    }
    byId.set(t.id, { id: t.id, kind: t.kind, status, signature, recipeSignature, file, digest, task: t,
      inputs: refs.map(({ dependency, ...input }) => ({ ...input, file: dependency.file })),
      ...(record?.job ? { job: record.job } : {}), ...(record?.reason ? { reason: record.reason } : {}) });
  }
  return byId;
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
  const selected = option('--shots', '').split(',').filter(Boolean);
  const runDir = path.resolve(option('--state-dir', planPath + '.run'));
  const provider = option('--provider', null), model = option('--model', null);
  if ((provider || model) && command !== 'start') fail('供應商與模型在 start 時記錄');
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8').replace(/^\uFEFF/, ''));
  const graph = loadGraph(plan, goal, selected);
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
    const data = exists(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : { version: 1, episode: plan.episode, records: [] };
    if (data.version !== 1 || data.episode !== plan.episode) fail('狀態檔的版本或集數不符');
    const records = new Map(data.records);
    const view = getView(graph, records, goal);
    const needed = new Set();
    function need(id) {
      const item = view.get(id);
      if (needed.has(id) || item.status === 'done') return;
      needed.add(id);
      if (item.status !== 'needs_file') item.inputs.forEach(i => need(i.taskId));
    }
    graph.targets.forEach(need);
    if (command === 'next' || command === 'status') {
      if (args.length) fail('多餘參數：' + args.join(' '));
      const tasks = [...view.values()];
      const complete = [...graph.targets].every(id => view.get(id).status === 'done');
      if (command === 'next') {
        const pending = tasks.filter(t => needed.has(t.id));
        const active = pending.find(t => ['submitted', 'started', 'failed', 'changed_during_job'].includes(t.status));
        const next = active || pending.find(t => t.status === 'ready') || pending.find(t => t.status === 'needs_file');
        return { complete, next: complete ? null : next, outputs: complete ? [...graph.targets].map(id => view.get(id).file) : [] };
      }
      return { complete, tasks: tasks.map(({ id, status, file, job, reason }) => ({ id, status, file, job, reason })) };
    }
    const id = args.shift(), current = view.get(id);
    if (!current) fail('任務不在所選範圍內：' + id);
    const old = records.get(id);
    const { signature } = current;
    const expect = (...allowed) => { if (!allowed.includes(current.status)) fail(id + ' 當前狀態：' + current.status); };
    function saveFile(file, origin) {
      const absolute = path.resolve(file);
      checkMedia(absolute, ['video_i2v','video_t2v','still_post'].includes(current.kind));
      records.set(id, { signature: origin === 'bound' ? current.recipeSignature : signature,
        recipeSignature: current.recipeSignature, status: 'done', file: absolute, digest: fingerprint(absolute), origin,
        ...(origin === 'generated' ? { provider: old.provider, model: old.model, job: old.job } : {}) });
    }
    switch (command) {
      case 'start':
        expect('ready');
        if (!needed.has(id)) fail('目前選取的交付範圍不需要此任務');
        if (args.shift() !== signature) fail('清單或依賴已更新，請重新讀取 next');
        if (current.kind === 'extract_last_frame') fail('抽幀請用 extract');
        records.set(id, { signature, status: 'started', provider, model });
        break;
      case 'submitted': {
        const job = args.shift(); if (!job?.trim()) fail('缺少生成服務任務 ID');
        if (current.status === 'submitted' && job === old.job) break;
        expect('started');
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
      case 'bind':
        expect('ready', 'needs_file', 'done', 'waiting');
        saveFile(args.shift() || fail('缺少已定稿的本機檔案'), 'bound');
        break;
      case 'failed': {
        expect('started', 'submitted', 'changed_during_job');
        const reason = args.shift() || fail('缺少失敗原因');
        records.set(id, { ...old, signature, status: 'failed', reason });
        break;
      }
      case 'retry':
        expect('failed');
        records.delete(id);
        break;
      case 'extract': {
        expect('ready');
        if (current.kind !== 'extract_last_frame' || current.inputs.length !== 1) fail('此任務不是單一影片抽幀');
        const source = current.inputs[0].file;
        const out = path.join(runDir, hash(id + signature) + '.png');
        const result = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-v','error','-y','-i',source,
          '-map','0:v:0','-an','-vsync','0','-update','1',out], { encoding:'utf8' });
        if (result.status !== 0) fail(result.error?.message || result.stderr || 'ffmpeg 抽幀失敗');
        saveFile(out, 'extracted');
        break;
      }
      default: fail('未知命令：' + command);
    }
    if (args.length) fail('多餘參數：' + args.join(' '));
    const temp = state + '.' + crypto.randomBytes(8).toString('hex');
    fs.writeFileSync(temp, json({ ...data, records: [...records] }) + '\n', { flag: 'wx' });
    fs.renameSync(temp, state);
    return { id, status: records.get(id)?.status || 'reset', file: records.get(id)?.file };
  } finally { fs.closeSync(lockFd); fs.unlinkSync(lock); }
}

try { console.log(json(main())); } catch (error) { console.error(error.message); process.exitCode = 1; }
