#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { checkMedia, getFfmpeg } from './check_media.mjs';
import { checkDeliveryClip } from './merged_media.mjs';

const nonblank = value => typeof value === 'string' && !!value.trim();
const seconds = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every(key => keys.includes(key));
const round = value => Math.round(value * 1000) / 1000;

export function eventText(e, lang='zh') {
  const extras = [e.window && e.window.join('–')+'s',
    e.min_duration && (lang==='en'?'hold ≥ ':'至少留 ')+e.min_duration+'s → '+(e.until || (lang==='en'?'cut':'剪點'))];
  return [e.at+'s '+e.id+'｜'+(e.frame ?? e.audio), ...extras].filter(Boolean).join(' · ');
}

export function takeReviewError(spec, duration, cut = duration) {
  if (!object(spec) || !hasOnly(spec, ['events','before']) ||
      !Array.isArray(spec.events) || !spec.events.length || !Array.isArray(spec.before ?? [])) {
    return 'take_review 請填 events 陣列及選填的 before 陣列';
  }
  const end = Math.min(duration, cut);
  const marked = new Map();
  let previous = 0;
  for (const e of spec.events) {
    if (!object(e) || !hasOnly(e, ['id','at','frame','audio','window','min_duration','until']) ||
        typeof e.id !== 'string' || !/^[a-z][a-z0-9_-]*$/u.test(e.id) || marked.has(e.id) ||
        !seconds(e.at) || e.at < previous || !(e.at < end) ||
        Object.prototype.hasOwnProperty.call(e, 'frame') === Object.prototype.hasOwnProperty.call(e, 'audio') ||
        !nonblank(e.frame ?? e.audio)) {
      return 'take_review.events 需依時間排列，at 要在成片片段內，id 唯一且只填 frame 或 audio 的敘述';
    }
    if (e.window !== undefined && (!Array.isArray(e.window) || e.window.length !== 2 ||
        !e.window.every(seconds) || e.window[0] > e.at || e.window[1] < e.at || e.window[1] > end)) {
      return 'take_review.events ' + e.id + ' 的 window 要填含 at 的 [最早秒數, 最晚秒數]，不可超過剪點';
    }
    marked.set(e.id, e.at);
    previous = e.at;
  }
  for (const e of spec.events) {
    if (e.min_duration === undefined && e.until === undefined) continue;
    const stop = e.until === undefined ? end : marked.get(e.until);
    if (!seconds(e.min_duration) || e.min_duration === 0 || !(stop > e.at) || stop - e.at + 1e-9 < e.min_duration) {
      return 'take_review.events ' + e.id + ' 的 min_duration 須為正秒數，至後續 until 事件或剪點須留足時間';
    }
  }
  for (const rule of spec.before ?? []) {
    if (!Array.isArray(rule) || rule.length < 2 || rule.length > 3 ||
        !marked.has(rule[0]) || !marked.has(rule[1]) || rule[0] === rule[1] ||
        !seconds(rule[2] ?? 0) || marked.get(rule[1]) <= marked.get(rule[0]) ||
        marked.get(rule[1]) - marked.get(rule[0]) + 1e-9 < (rule[2] ?? 0)) {
      return 'take_review.before 須引用兩個事件，順序及預留間隔須符合預演時間';
    }
  }
  return '';
}

// An explicit partial order allows independent actions to overlap. Otherwise
// compare successive groups, without imposing an order within the same instant.
function orderRules(spec) {
  if (spec.before?.length) return spec.before;
  const rules = [];
  let previous = [], current = [];
  for (const event of spec.events) {
    if (current.length && current[0].at !== event.at) {
      previous = current;
      current = [];
    }
    for (const first of previous) rules.push([first.id, event.id]);
    current.push(event);
  }
  return rules;
}

export function evaluateTake(spec, duration, observed, cut = duration) {
  if (!object(observed)) throw new Error('observed 須為以事件 id 對應時間或 null 的物件');
  for (const [id, time] of Object.entries(observed)) {
    if (!spec.events.some(e => e.id === id) || time !== null && (!seconds(time) || time >= duration)) {
      throw new Error('未知事件或越界的實測時間：' + id);
    }
  }
  const observation = id => Object.prototype.hasOwnProperty.call(observed, id) ? observed[id] : undefined;
  const end = Math.min(duration, cut);
  const events = spec.events.map(e => {
    const value = observation(e.id);
    const event = { ...e, observed: value ?? null, deviation: seconds(value) ? round(value - e.at) : null,
      status: value === null ? 'missing' : value === undefined ? 'unreviewed' : 'seen' };
    if (!seconds(value)) return event;
    if (value >= end) event.afterCut = true;
    if (e.window) event.inWindow = value >= e.window[0] && value <= e.window[1];
    if (e.min_duration !== undefined) {
      const stop = e.until === undefined ? end : observation(e.until);
      const span = seconds(stop) ? Math.max(0, Math.min(stop, end) - value) : null;
      event.observedDuration = span === null ? null : round(span);
      event.durationMet = span === null ? null : span + 1e-9 >= e.min_duration;
    }
    return event;
  });
  const order = orderRules(spec).map(([first, second, gap = 0]) => {
    const a = observation(first), b = observation(second);
    let status = 'unreviewed';
    if (a === null || b === null) status = 'missing';
    else if (seconds(a) && seconds(b)) {
      const ordered = spec.before?.length ? b > a : b >= a;
      status = ordered && b - a + 1e-9 >= gap ? 'pass' : 'fail';
    }
    return { first, second, minimumGap: gap, observedGap: seconds(a) && seconds(b) ? round(b-a) : null, status };
  });
  const failed = events.some(e => e.status === 'missing' || e.afterCut || e.inWindow === false || e.durationMet === false) ||
    order.some(e => e.status === 'fail' || e.status === 'missing');
  const incomplete = events.some(e => e.status === 'unreviewed');
  return { status: failed ? 'fail' : incomplete ? 'unreviewed' : 'pass', cut: end, events, order };
}

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));
function write(dir, name, value) {
  const out = path.join(dir,name);
  const temporary = out + '.tmp-' + process.pid;
  fs.writeFileSync(temporary,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  fs.renameSync(temporary,out);
  return out;
}
function ffmpeg(exe, args) {
  const r = spawnSync(exe,['-nostdin','-v','error','-y', ...args],{encoding:'utf8',windowsHide:true});
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr || 'FFmpeg 執行失敗');
}
function extractEvidence(exe, args, output, kind) {
  const ext = path.extname(output), nonce = randomUUID();
  const temporary = output + '.' + nonce + ext;
  const archive = path.join(path.dirname(output), 'evidence');
  const staged = path.join(archive, nonce + '.tmp');
  fs.mkdirSync(archive, { recursive: true });
  try {
    ffmpeg(exe, [...args, temporary]);
    checkMedia(temporary, kind);
    const sha256 = hash(temporary);
    const file = path.join(archive, sha256 + ext);
    // Manifests retain their evidence across retries. The familiar filename follows the latest take.
    fs.copyFileSync(temporary, staged);
    fs.renameSync(staged, file);
    fs.renameSync(temporary, output);
    return { file, sha256 };
  } finally {
    fs.rmSync(temporary, { force: true });
    fs.rmSync(staged, { force: true });
  }
}
function previewFrame(exe, file, edges, at, output) {
  // The frame on screen covers [PTS, next PTS), including the final frame.
  const end = edges.findIndex(edge => edge > at);
  if (end < 1) throw new Error('取幀時間越界：' + at);
  const frame = extractEvidence(exe, ['-i',file,'-map','0:V:0','-vf','select=eq(n\\,' + (end - 1) + ')',
    '-frames:v','1'], output, 'image');
  return { at, ...frame };
}
function main(args) {
  const [cmd, planPath, shotId, outputDir, clipPath, observedPath] = args;
  if (!['prepare','sample','audit'].includes(cmd) || !planPath || !shotId || !outputDir ||
      cmd !== 'prepare' && !clipPath || cmd === 'audit' && !observedPath) {
    throw new Error('用法：take_review.mjs prepare|sample|audit  製作清單 鏡號 輸出資料夾 [樣片] [實測.json]');
  }
  const plan = read(planPath);
  const shot = plan.shots.find(item => item.id === shotId);
  const task = plan.tasks.find(t => t.id === shot?.video);
  const spec = shot?.takeReview;
  if (!spec || !task || takeReviewError(spec, task.duration, shot.duration)) throw new Error('該鏡沒有有效的 takeReview');
  const dir = path.resolve(outputDir);
  const planSha256 = hash(planPath);
  fs.mkdirSync(dir,{recursive:true});
  if (cmd === 'prepare') {
    return write(dir,'preview.json',{shotId,planSha256,duration:task.duration,cut:shot.duration ?? task.duration,
      cards:spec.events.filter(e => e.frame).map(({frame,...e}) => ({...e,prompt:frame})),
      audio:spec.events.filter(e=>e.audio),before:spec.before ?? [],
      inputs:task.inputs});
  }
  const key = path.resolve(clipPath);
  const clipSha256 = hash(key);
  const exe = getFfmpeg();
  if (cmd === 'sample') {
    const { duration, frameEdges } = checkDeliveryClip(key, { includeFrameEdges: true });
    if (spec.events.some(e => e.at >= duration)) throw new Error('預演事件時間越界，超出樣片的實測片長');
    let audio = null;
    if (spec.events.some(e => e.audio)) {
      const wave = path.join(dir,'take-audio.wav');
      audio = extractEvidence(exe, ['-i',key,'-map','0:a:0','-ac','1','-ar','16000','-c:a','pcm_s16le'], wave, 'audio');
    }
    const frames = spec.events.filter(e => e.frame).map(e => {
      const file = path.join(dir, 'planned-' + e.id + '.png');
      return {id:e.id,...previewFrame(exe,key,frameEdges,e.at,file)};
    });
    if (hash(key) !== clipSha256) throw new Error('樣片取證期間有變更');
    return write(dir,'media-evidence.json',{shotId,planSha256,clip:key,clipSha256,duration,audio,frames});
  }
  const evidence = read(path.join(dir,'media-evidence.json'));
  const notes = read(observedPath);
  if (evidence.shotId !== shotId || evidence.planSha256 !== planSha256 || evidence.clipSha256 !== clipSha256 ||
      notes.clipSha256 !== clipSha256 || !seconds(evidence.duration) || evidence.duration === 0 ||
      (evidence.audio && hash(evidence.audio.file) !== evidence.audio.sha256)) {
    throw new Error('請使用同一份清單、樣片及抽取音軌；實測須填樣片摘要');
  }
  const { duration, frameEdges } = checkDeliveryClip(key, { includeFrameEdges: true });
  const result = evaluateTake(spec, duration, notes.observed, shot.duration);
  const frames = result.events.filter(e => e.frame && e.status === 'seen').map(e => {
    const file = path.join(dir,'observed-' + e.id + '.png');
    return {id:e.id,...previewFrame(exe,key,frameEdges,e.observed,file)};
  });
  if (hash(key) !== clipSha256) throw new Error('樣片取證期間有變更');
  return write(dir,'audit.json',{shotId,planSha256,clipSha256,actualDuration:duration,
    audio:evidence.audio,observationSha256:hash(observedPath),notes:notes.notes ?? '',frames,...result});
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(main(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
