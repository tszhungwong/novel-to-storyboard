#!/usr/bin/env node
// The host chooses the configured generation tool. This CLI owns the durable hand-off.
import { checkObservations } from './scene_blockout.mjs';
import { sceneOverlay } from './scene_overlay.mjs';
import { productionReview, reserveProduction } from './review_stages.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { previewImageInputs } from './reference_preview.mjs';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { checkMedia, getFfmpeg } from './check_media.mjs';
import { checkDeliveryClip, reviewCuts, writeTimeline } from './merged_media.mjs';
import { solidFrameSize } from './aspect_ratio.mjs';
import { evaluateTake, takeReviewError } from './take_review.mjs';
import { shotFrames, keyframeGates, keyframeView, keyframeBoard, frameDecision } from './keyframe_review.mjs';
import { prepareImageRequest } from './image_request.mjs';
import { sceneGridPng } from './scene_grid.mjs';
import { concreteModel, productionModels } from './production_preflight.mjs';
import { readVideoSubmission, writeTakeSubmission } from './take_submission.mjs';

const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const json = (value) => JSON.stringify(value, null, 2);
const fail = (message) => { throw new Error(message); };
const exists = fs.existsSync;
const kinds = new Set(['image', 'image_edit', 'video_i2v', 'video_t2v', 'extract_last_frame', 'solid_frame', 'crop_grid_cell', 'compose_scene_grid', 'still_post', 'external']);
const isVideo = (kind) => ['video_i2v', 'video_t2v', 'still_post'].includes(kind);
// 驗收時照什麼解碼：已有的參考素材檔標了 media（video、audio），其餘照任務種類
const mediaKind = (t) => t.media || (isVideo(t.kind) ? 'video' : 'image');
// 生成紀錄：送件與完成（或登記、失敗）的時間，status 會一併列出供應商與模型
const now = () => new Date().toISOString();
function logOf(r) {
  const log = Object.fromEntries(['provider', 'model', 'plannedProvider', 'plannedModel', 'startedAt', 'finishedAt', 'submissionFile']
    .filter(k => r?.[k]).map(k => [k, r[k]]));
  if (log.plannedProvider || log.plannedModel) {
    log.reconciliation = '實送與預送不符。先按原服務任務 ID 查詢、核對收據及費用，不要重送；超出核准範圍須停下重審。';
  }
  return log;
}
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
  if (plan.clipAcceptance !== undefined && plan.clipAcceptance !== 1) fail('不支援的影片驗收規格');
  const tasks = new Map();
  for (const t of plan.tasks) {
    if (typeof t.id !== 'string' || !t.id || tasks.has(t.id) || !kinds.has(t.kind) || !Array.isArray(t.inputs)) fail('無效或重複的任務：' + t.id);
    tasks.set(t.id, t);
  }
  for (const t of tasks.values()) {
    if (t.sceneView && (t.kind !== 'image_edit' || !t.sceneView.scene ||
        !Number.isInteger(t.sceneView.cell) || t.sceneView.cell < 1 || t.sceneView.cell > 9)) {
      fail(t.id + ' 需要場景與 1 至 9 的機位格號');
    }
    if (t.kind === 'compose_scene_grid' && (!t.scene || t.inputs.length !== 9 || t.inputs.some((input, i) => {
      const view = tasks.get(input.taskId)?.sceneView;
      return input.role !== 'cell' || view?.scene !== t.scene || view?.cell !== i + 1;
    }))) {
      fail(t.id + ' 需要同一場景的九張機位依格號排列');
    }
    if (t.kind === 'compose_scene_grid') {
      const models = new Set(t.inputs.map(i => tasks.get(i.taskId).sceneView.blockout?.modelDigest));
      if (models.size !== 1) fail('拼版必須使用同一套白模');
    }
    const projection = t.sceneView?.blockout;
    if (projection && (projection.cell !== t.sceneView.cell || t.inputs.length !== 3 ||
        t.inputs[0].role !== 'source' || !projection.guideDigest || !projection.layoutDigest ||
        !projection.modelDigest || !projection.points || !(projection.tolerance > 0 && projection.tolerance <= 10))) {
      fail('白模機位須依序掛取景圖、場景定稿和俯視圖');
    }
    if (t.kind !== 'crop_grid_cell') continue;
    const grid = tasks.get(t.inputs[0]?.taskId);
    if (!Number.isInteger(t.cell) || t.cell < 1 || t.cell > 9 || t.inputs.length !== 1 ||
        t.inputs[0]?.role !== 'grid' || !grid || mediaKind(grid) !== 'image') {
      fail(t.id + ' 需要一張九宮格原圖與 1 至 9 的格號（從左上逐行編號）');
    }
  }
  const keyframes = keyframeGates(plan, tasks, records);
  const shots = plan.shots.filter(s => !selected.length || selected.includes(s.id));
  const shotIds = new Set(shots.map(s => s.id));
  const clipReviews = new Map(), clipChecks = new Map();
  for (const shot of plan.shots) {
    const task = tasks.get(shot.video);
    if ((!plan.clipAcceptance && !shot.takeReview) || !task || !isVideo(task.kind)) continue;
    clipReviews.set(shot.video, shot);
    clipChecks.set(shot.video, {
      aspect: task.aspect || plan.aspect, minimum: shot.duration, maximum: task.duration,
      audio: task.nativeAudio === true || (Array.isArray(shot.takeReview?.events) && shot.takeReview.events.some(e => e.audio)),
    });
  }
  const alternatives = new Map(), groups = new Map(), blockedMergeJobs = new Set();
  const protectedIds = new Set();
  if (plan.clipAcceptance && plan.filmReview?.rows) {
    const shotIndex = new Map(plan.shots.map((shot, index) => [shot.id, index]));
    for (const event of plan.filmReview.rows) {
      if (event.status === 'na') continue;
      const from = shotIndex.get(event.shot), to = shotIndex.get(event.end_shot || event.shot);
      if (from == null || to == null || from > to) fail('影片複核事件鏡號無效：' + event.id);
      for (let n = from; n <= to; n++) protectedIds.add(plan.shots[n].id);
    }
  }
  for (const merge of plan.merges || []) {
    if (!Array.isArray(merge.shots) || merge.shots.length < 2 || !tasks.has(merge.video) || groups.has(merge.video)) fail('無效的合併段：' + merge.id);
    const members = merge.shots.map(({ id }) => plan.shots.find(s => s.id === id) || fail('合併段找不到鏡號：' + id));
    const covered = goal === 'clips' && members.every(s => shotIds.has(s.id));
    if (plan.mergeAssumption) {
      if (records.has(merge.video)) fail('既有合併紀錄請使用原製作清單，不能換成多鏡試排。');
      if (covered && !single) fail('多鏡試排不能排入製作。核實工具後重建，或加 --no-merges 逐鏡核對。');
      continue;
    }
    // Preserve previously commissioned individual takes when returning to a wider scope.
    const awaitingSolo = records.get(merge.video)?.status === 'retry_requested' &&
      members.some(s => ['started', 'submitted'].includes(records.get(s.video)?.status));
    const automatic = covered && !single && !awaitingSolo && (records.has(merge.video) || members.every(s => !records.has(s.video)));
    groups.set(merge.video, { merge, covered, members, protectedIds });
    if (keyframes.individual.has(merge.video) || members.some(s => s.takeReview)) {
      if (!['started', 'submitted'].includes(records.get(merge.video)?.status)) continue;
      blockedMergeJobs.add(merge.video);
    }
    if (plan.clipAcceptance) {
      const task = tasks.get(merge.video);
      clipChecks.set(merge.video, {
        aspect: task.aspect || plan.aspect, minimum: merge.duration, maximum: task.duration, audio: task.nativeAudio === true,
      });
    }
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
    if (plan.mergeAssumption && (task.mergeId || plan.merges?.some(m=>m.video===id))) fail('逐鏡任務仍依賴多鏡試排：'+id);
    if (blockedMergeJobs.has(id)) {
      visited.add(id);
      order.push(task);
      return;
    }
    visiting.add(id);
    const alt = alternatives.get(id);
    const take = alt && records.get(alt.merge.video);
    const inFlight = goal === 'clips' && ['started', 'submitted'].includes(take?.status);
    if (alt && (groups.get(alt.merge.video).covered || take?.review || inFlight)) visit(alt.merge.video);
    for (const input of task.inputs) visit(input.taskId);
    for (const gate of keyframes.required.get(id) || []) visit(gate);
    for (const context of task.context || []) visit(context.taskId);
    if (task.priorGate) visit(task.priorGate);
    for (const ref of task.optionalReferences || []) {
      visit(ref.taskId);
      for (const gate of keyframes.owners.get(ref.taskId) || []) visit(gate.id);
    }
    visiting.delete(id);
    visited.add(id);
    order.push(task);
  }
  if (!['frames', 'clips', 'scene-assets'].includes(goal)) fail('goal 請用 frames、clips 或 scene-assets');
  for (const id of selected) if (!plan.shots.some(s => s.id === id)) fail('找不到鏡號：' + id);
  if (!shots.length) fail('清單沒有可製作的鏡頭');
  const targets = new Set();
  if (goal === 'scene-assets') {
    const scenes = new Set(shots.map(shot => shot.scene));
    for (const t of tasks.values()) {
      if (t.kind === 'compose_scene_grid' && (!selected.length || scenes.has(t.scene))) {
        visit(t.id);
        targets.add(t.id);
      }
    }
    if (!targets.size) fail('所選範圍沒有逐機位生成的場景');
    return { order, targets, alternatives, groups, shots, keyframes, blockedMergeJobs, clipReviews, clipChecks };
  }
  for (const s of shots) {
    const ids = goal === 'frames' ? shotFrames(s).map(frame => frame.taskId) : [s.video];
    for (const id of ids) { visit(id); targets.add(id); }
    const gate = s.id + ':keyframe-review';
    if (goal === 'frames' && keyframes.gates.has(gate)) {
      visit(gate); targets.add(gate);
    }
  }
  return { order, targets, alternatives, groups, shots, keyframes, blockedMergeJobs, clipReviews, clipChecks };
}

function generationSignature(inputSignature, references) {
  if (!references.length) return inputSignature;
  const identities = references.map(ref => ref.approvals?.length
    ? [ref.taskId, ref.digest, ref.approvals] : [ref.taskId, ref.digest]);
  return hash(JSON.stringify([inputSignature, identities]));
}

function clipReviewState(shot, record) {
  if (!shot) return {};
  const clipReviewSignature = hash(JSON.stringify([
    record.signature, record.digest, record.attemptId || record.takeId || record.file,
    shot.id, shot.duration, shot.acceptance, shot.takeReview, record.technical?.signature,
    // Recheck previously adopted takes against the cut and the event order. Keep ordinary clip signatures intact.
    ...(shot.takeReview ? ['cut-event-review-v2'] : []),
  ]));
  const clipReview = record.clipReview?.signature === clipReviewSignature ? record.clipReview : null;
  return { clipReviewSignature, clipReview };
}

const clipStatus = (review) => review?.verdict === 'accept' ? 'done'
  : review?.verdict === 'reject' ? 'rejected_clip' : 'needs_clip_review';

function sceneReviewState(task, record) {
  if (!task.sceneView) return {};
  const sceneReviewSignature = hash(JSON.stringify([record.signature, record.digest, record.attemptId || record.file]));
  return { sceneReviewSignature, sceneReview: record.sceneReview?.signature === sceneReviewSignature ? record.sceneReview : null };
}

const sceneStatus = (review) => review?.verdict === 'accept' ? 'done'
  : review?.verdict === 'reject' ? 'rejected_scene_view' : 'needs_scene_view_review';

function sceneGridRender(inputs, aspect, output) {
  const size = solidFrameSize(aspect);
  if (!size) fail('九宮格需要可用的畫幅');
  const scale = Math.min(1, 960 / Math.max(...size));
  const [w, h] = size.map(n => Math.max(1, Math.round(n * scale)));
  const filters = inputs.map((_, i) =>
    '[' + i + ':v]scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1,format=rgb24[p' + i + ']');
  const layout = inputs.map((_, i) => (i % 3) * w + '_' + Math.floor(i / 3) * h).join('|');
  filters.push(inputs.map((_, i) => '[p' + i + ']').join('') + 'xstack=inputs=9:layout=' + layout + '[grid]');
  const args = ['-nostdin', '-v', 'error', '-xerror', ...inputs.flatMap(input => ['-i', input.file]),
    '-filter_complex_threads', '1', '-filter_complex', filters.join(';'), '-map', '[grid]',
    '-frames:v', '1', '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', output];
  return { args, width: 3 * w, height: 3 * h };
}

function validateTaskFile(file, task, requirements) {
  if (requirements) return checkDeliveryClip(file, requirements);
  checkMedia(file, mediaKind(task));
  return null;
}

function acceptAudit(auditFile, shot, record, planSha256) {
  if (!auditFile) {
    if (shot.takeReview) fail('這一鏡需要聲畫驗收單，請以 --audit 指定 take_review 產出的 audit.json');
    return null;
  }
  const raw = fs.readFileSync(auditFile);
  const audit = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
  if (audit.shotId !== shot.id || audit.planSha256 !== planSha256 || audit.clipSha256 !== record.digest) {
    fail('聲畫驗收單與本次鏡號、製作清單或影片內容不符');
  }
  if (audit.status !== 'pass') fail('聲畫驗收尚未通過，請完成檢查或退回試片');
  if (shot.takeReview) {
    const duration = record.technical.duration;
    const spec = shot.takeReview;
    if (takeReviewError(spec, Number.POSITIVE_INFINITY, shot.duration) || !Array.isArray(audit.events) ||
        audit.events.length !== spec.events.length || audit.events.some((e, i) => e.id !== spec.events[i].id || e.status !== 'seen' || !Number.isFinite(e.observed))) {
      fail('聲畫驗收單缺少已核定的事件');
    }
    const observed = Object.fromEntries(audit.events.map(e => [e.id, e.observed]));
    if (evaluateTake(spec, duration, observed, shot.duration).status !== 'pass') fail('聲畫驗收所列實測時間未達本次要求');
  }
  return { file: path.resolve(auditFile), digest: hash(raw) };
}

function getView(graph, records, goal, candidateLog) {
  const byId = new Map(), checked = new Map();
  let upgraded = false;
  for (const t of graph.order) {
    if (graph.blockedMergeJobs.has(t.id)) {
      const job = records.get(t.id);
      if (!job.attemptId) { job.attemptId = crypto.randomUUID(); upgraded = true; }
      byId.set(t.id, { id: t.id, kind: t.kind, task: t, inputs: [], status: 'changed_during_job',
        file: null, digest: null, signature: null, attemptId: job.attemptId, job: job.job,
        reason: '本版關鍵幀或聲畫驗收須逐鏡製作。請先用原服務任務 ID 核對、結束在途合併任務，再處理替補' });
      continue;
    }
    if (graph.keyframes.gates.has(t.id)) {
      byId.set(t.id, keyframeView(t, byId, records.get(t.id), candidateLog));
      continue;
    }
    const gates = [...(graph.keyframes.required.get(t.id) || [])].map(id => byId.get(id));
    const cleared = gates.every(g => g.status === 'done');
    const refs = t.inputs.map(i => ({ ...i, dependency: byId.get(i.taskId) }));
    const optionalReferences = (t.optionalReferences || []).map(ref => {
      const reviews = (graph.keyframes.owners.get(ref.taskId) || []).map(g => byId.get(g.id));
      const approved = reviews.every(g => g.status === 'done');
      const { file, digest } = approved ? byId.get(ref.taskId) : { file: null, digest: null };
      return { ...ref, file, digest, ...(reviews.length ? { approvals: reviews.map(g => [g.id, g.digest]) } : {}) };
    });
    const projection = t.sceneView?.blockout;
    const wrongProjection = projection && ((refs[0].dependency.digest && refs[0].dependency.digest !== projection.guideDigest) ||
      (refs[2].dependency.digest && refs[2].dependency.digest !== projection.layoutDigest));
    const ready = cleared && !wrongProjection && refs.every(i => i.dependency.status === 'done');
    // Include the full dependency identity even when a reference is being regenerated.
    const recipe = gates.length ? [t, gates.map(g => [g.id, g.signature, g.digest])] : t;
    const recipeSignature = hash(JSON.stringify(recipe));
    const inputSignature = hash(JSON.stringify([recipe, refs.map(i => [i.dependency.signature, i.dependency.digest])]));
    const record = records.get(t.id);
    const adopted = (record?.adoptedReferences || []).map(ref =>
      optionalReferences.find(candidate => candidate.taskId === ref.taskId) || { taskId: ref.taskId, digest: null });
    const computed = generationSignature(inputSignature, adopted);
    const requirements = graph.clipChecks.get(t.id);
    const technicalSignature = requirements ? hash(JSON.stringify(requirements)) : null;
    const unknownReferences = optionalReferences.length > 0 && record && !record.adoptedReferences &&
      (record.origin === 'generated' || ['started', 'submitted'].includes(record.status));
    if (record && !record.attemptId && (record.origin === 'generated' || ['started', 'submitted', 'failed'].includes(record.status))) {
      record.attemptId = crypto.randomUUID();
      upgraded = true;
    }
    if (record?.status === 'done' && exists(record.file) && !checked.has(record.file)) checked.set(record.file, fingerprint(record.file));
    let intact = record?.status === 'done' && checked.has(record.file) && checked.get(record.file) === record.digest;
    let validationError = wrongProjection ? '取景圖或俯視圖與白模不符，請重新核對' : undefined;
    if (intact && (record.mediaValidation !== mediaValidation || (requirements && record.technical?.signature !== technicalSignature))) {
      try {
        const technical = validateTaskFile(record.file, t, requirements);
        intact = fingerprint(record.file) === record.digest;
        if (intact) {
          record.mediaValidation = mediaValidation;
          if (technical) record.technical = { signature: technicalSignature, ...technical };
          upgraded = true;
        }
      } catch (error) {
        intact = false;
        validationError = error.message;
      }
    }
    if (intact && unknownReferences) validationError = '舊生成紀錄缺少可選參考圖採用明細，請核對成品後綁定或 retry 重做';
    const bound = intact && record.origin === 'bound' && !t.sceneView && record.recipeSignature === recipeSignature;
    const signature = bound ? recipeSignature : computed;
    let status = 'waiting', digest = null, file = null;
    let evaluation = {};
    if (intact && cleared && (!t.sceneView || ready) && !unknownReferences && record.signature === signature) {
      evaluation = t.sceneView ? sceneReviewState(t, record) : clipReviewState(graph.clipReviews.get(t.id), record);
      status = t.sceneView ? sceneStatus(evaluation.sceneReview) : evaluation.clipReviewSignature ? clipStatus(evaluation.clipReview) : 'done';
      if (status === 'done') { file = record.file; digest = record.digest; }
    }
    if (validationError) {
      status = 'needs_validation';
      if (record.origin === 'bound' && !record.attemptId) {
        record.attemptId = crypto.randomUUID();
        upgraded = true;
      }
    } else if (record?.status === 'failed') {
      status = 'failed';
    } else if (record && ['started', 'submitted'].includes(record.status)) {
      status = !unknownReferences && record.signature === signature ? record.status : 'changed_during_job';
    } else if (status === 'waiting') {
      const needsClip = isVideo(t.kind);
      if (cleared && (t.kind === 'external' || (goal === 'frames' && needsClip))) status = 'needs_file';
      else if (ready) status = 'ready';
    }
    const item = { id: t.id, kind: t.kind, status, signature, inputSignature, recipeSignature, file, digest, task: t,
      inputs: refs.map(({ dependency, ...input }) => ({ ...input, file: dependency.file })),
      ...(gates.length ? { gateIds: gates.map(g => g.id) } : {}),
      ...(optionalReferences.length ? { optionalReferences } : {}),
      ...(record?.adoptedReferences ? { adoptedReferences: record.adoptedReferences } : {}),
      ...(record?.imageRequest ? { imageRequest: record.imageRequest } : {}),
      ...(record?.attemptId ? { attemptId: record.attemptId } : {}),
      ...(record?.job ? { job: record.job } : {}),
      ...evaluation,
      ...(evaluation.sceneReviewSignature ? { registeredFile: record.file } : {}),
      ...(evaluation.clipReviewSignature ? { registeredFile: record.file, technical: record.technical,
        acceptance: graph.clipReviews.get(t.id).acceptance, takeReview: graph.clipReviews.get(t.id).takeReview } : {}),
      ...(validationError ? { registeredFile: record.file, reason: validationError } : record?.reason ? { reason: record.reason } : {}) };
    const group = graph.groups.get(t.id);
    if (group && status === 'done') {
      const cutPolicy = group.members.map(s => graph.clipChecks.get(s.video));
      const parts = [group.merge, signature, digest, record.attemptId || record.takeId || file];
      if (requirements) parts.push(technicalSignature, cutPolicy, 'cut-timing-v1',
        group.members.map(s => [s.id, s.duration, s.acceptance, s.subtitles, group.protectedIds.has(s.id)]));
      item.reviewSignature = hash(JSON.stringify(parts));
      item.review = record.review?.signature === item.reviewSignature ? record.review.cuts : null;
    }
    const alt = graph.alternatives.get(t.id);
    const source = alt && byId.get(alt.merge.video);
    if (source && !['done', 'needs_clip_review', 'started', 'submitted', 'changed_during_job'].includes(status)) {
      const cut = source.review?.find(c => c.id === alt.shot.id);
      if (cleared && !alt.individualTake && cut?.file && exists(cut.file) && fingerprint(cut.file) === cut.digest) {
        Object.assign(item, { status: 'done', file: cut.file, digest: cut.digest, cut, mergeId: alt.merge.id,
          sourceFile: source.file, sourceDigest: source.digest,
          attemptId: undefined, job: undefined, reason: undefined, registeredFile: undefined, adoptedReferences: undefined,
          clipReviewSignature: undefined, clipReview: undefined,
          signature: hash(JSON.stringify([source.reviewSignature, cut])) });
      } else if ((cleared || graph.blockedMergeJobs.has(source.id)) && status !== 'failed' && (['started', 'submitted', 'changed_during_job'].includes(source.status) ||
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
  if (imageRequestFile && !['start', 'preview-inputs'].includes(command)) fail('--image-request 只用於圖片任務的 start 或 preview-inputs');
  const videoRequestFile = option('--video-request', null);
  if (videoRequestFile && command !== 'submitted') fail('--video-request 只用於逐鏡影片任務的 submitted');
  const auditFile = option('--audit', null);
  if (auditFile && command !== 'review-clip') fail('--audit 只用於 review-clip');
  const attemptId = option('--attempt', null);
  const callback = ['submitted', 'finish', 'failed', 'retry'].includes(command);
  if (callback && !attemptId) fail(command + ' 需要送件時保存的 --attempt 嘗試 ID');
  if (!callback && attemptId) fail(command + ' 不接受 --attempt');
  const useReferences = new Set();
  while (args.includes('--use-ref')) {
    if (!['start', 'preview-inputs'].includes(command)) fail('請用 start 或 preview-inputs 選擇參考圖');
    const ref = option('--use-ref');
    if (useReferences.has(ref)) fail('重複選用參考圖：' + ref);
    useReferences.add(ref);
  }
  const planRaw = fs.readFileSync(planPath);
  const plan = JSON.parse(planRaw.toString('utf8').replace(/^\uFEFF/, ''));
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
    const { view, upgraded } = getView(graph, records, goal, data.keyframeCandidates || []);
    const needed = new Set();
    function need(id) {
      const item = view.get(id);
      if (needed.has(id) || item.status === 'done') return;
      needed.add(id);
      if (['waiting', 'ready', 'needs_review', 'rejected_clip', 'rejected_scene_view'].includes(item.status)) {
        item.inputs.forEach(i => need(i.taskId));
        for (const gateId of item.gateIds || []) need(gateId);
      }
    }
    graph.targets.forEach(need);
    const review = ['status','next','start','extract','render-solid','crop-grid-cell','compose-scene-grid'].includes(command)
      ? productionReview(planPath) : undefined;
    const gate = review ? { userReview: review.summary } : {};
    if (['next', 'status', 'timeline', 'scene-overlay'].includes(command)) {
      if (args.length) fail('多餘參數：' + args.join(' '));
      if (upgraded) persist();
      const tasks = [...view.values()];
      if (command === 'scene-overlay') return sceneOverlay(runDir,tasks);
      const complete = [...graph.targets].every(id => view.get(id).status === 'done');
      if (command === 'timeline') {
        if (goal !== 'clips' || !complete) fail('時間線需要選定鏡頭的已驗收影片');
        return writeTimeline(runDir, plan.episode, graph.shots, view);
      }
      if (command === 'next') {
        const inFlight = t => ['submitted', 'started', 'failed', 'changed_during_job', 'needs_validation'].includes(t.status);
        // A trial can require manual comparisons that do not exist in the submitted task list.
        // Follow only review edges, never grant permission to generate a dependency.
        if ((review?.summary.stage === 'trial' || review?.limits) && graph.keyframes.gates.size) {
          function showReview(gateId, blockedId) {
            if (!needed.has(gateId)) return;
            const item = view.get(gateId);
            const blocks = item.keyframeReview.blocks ||= [];
            if (blocks.includes(blockedId)) return;
            blocks.push(blockedId);
            for (const prior of item.gateIds || []) showReview(prior, blockedId);
          }
          for (const id of needed) {
            const item = view.get(id);
            if (item.kind === 'keyframe_review' && graph.targets.has(id)) {
              // In a frames-only delivery the comparison itself is a target.
              for (const { taskId } of item.inputs) if (review.allowed(taskId)) showReview(id, taskId);
            } else if (item.gateIds && review.allowed(id)) {
              for (const gateId of item.gateIds) showReview(gateId, id);
            }
          }
        }
        const pending = tasks.filter(t => needed.has(t.id) && (!review || review.allowed(t.id) || t.keyframeReview?.blocks || inFlight(t) ||
          (review.limits?.has(t.id) && ['needs_review','needs_clip_review','needs_scene_view_review'].includes(t.status))));
        const active = pending.find(inFlight);
        let next = active || pending.find(t => t.status === 'needs_keyframe_repair' ||
          (t.status === 'needs_keyframe_review' && !t.keyframeReview.missingPrevious)) ||
           pending.find(t => t.status === 'needs_review' || t.status === 'needs_clip_review' || t.status === 'needs_scene_view_review') ||
           pending.find(t => t.status === 'ready' || (['rejected_clip', 'rejected_scene_view'].includes(t.status) && t.inputs.every(input => input.file))) ||
          pending.find(t => t.status === 'needs_keyframe_review') || pending.find(t => t.status === 'needs_file');
        if (next?.status === 'needs_review') {
          const source = view.get(next.reviewTaskId);
          const group = graph.groups.get(source.id);
          next = { ...source, status: 'needs_review', expectedCuts: group.merge.shots,
            ...(plan.clipAcceptance ? { cutRequirements: group.members.map(s => ({
              id:s.id, plannedDuration:s.duration, protectedTiming:group.protectedIds.has(s.id),
              subtitles:s.subtitles || [], acceptance:s.acceptance || [],
            })) } : {}) };
        }
        return { ...gate, complete, next: complete ? null : next ?? (review ? null : undefined), outputs: complete ? [...graph.targets].map(id => view.get(id).file).filter(Boolean) : [] };
      }
      const adoption = id => (graph.keyframes.owners.get(id) || []).flatMap(g =>
        (view.get(g.id)?.keyframeReview.frames || []).filter(f => f.taskId === id).map(f => ({ shotId: g.shot.id, role: f.role, disposition: f.disposition })));
      return { ...gate, complete, tasks: tasks.map(({ id, status, file, registeredFile, attemptId, job, reason, adoptedReferences, mergeId, cut, reviewSignature, review, clipReviewSignature, clipReview, technical }) =>
        ({ id, status, file, registeredFile, attemptId, job, reason, adoptedReferences, mergeId, cut, reviewSignature, review, clipReviewSignature, clipReview, technical,
          ...(view.get(id).keyframeReview ? { signature: view.get(id).signature, keyframeReview: view.get(id).keyframeReview } : {}),
           ...((view.get(id).task?.sceneView || view.get(id).kind === 'compose_scene_grid') ? {
             signature: view.get(id).signature, sceneView: view.get(id).task.sceneView,
             sceneReviewSignature: view.get(id).sceneReviewSignature, sceneReview: view.get(id).sceneReview,
           } : {}),
          ...(adoption(id).length ? { adoption: adoption(id) } : {}), ...logOf(records.get(id)) })) };
    }
    const id = args.shift(), current = view.get(id);
    if (!current) fail('任務不在所選範圍內：' + id);
    if (review && !review.allowed(id)) fail('使用者審核尚未放行任務 ' + id + '，請查看 review_stages.mjs 的 status');
    const old = records.get(id);
    if (callback && attemptId !== old?.attemptId) fail('嘗試 ID 不符；此回報不屬於目前的任務');
    const { signature } = current;
    const expect = (...allowed) => { if (!allowed.includes(current.status)) fail(id + ' 當前狀態：' + current.status); };
    function saveFile(file, origin) {
      const absolute = path.resolve(file);
      const digest = fingerprint(absolute);
      if (current.task.sceneView?.blockout && current.inputs.some(i => view.get(i.taskId).digest === digest)) {
        fail('不能把白模、定稿或俯視圖當成機位成品');
      }
      for (const t of plan.tasks) {
        const blockout = t.sceneView?.blockout;
        if (!blockout) continue;
        if ((t.inputs[0].taskId === id && digest !== blockout.guideDigest) ||
            (t.inputs[2].taskId === id && digest !== blockout.layoutDigest)) fail('綁定檔與白模取景或俯視圖不符');
      }
      const requirements = graph.clipChecks.get(id);
      const technical = validateTaskFile(absolute, current.task, requirements);
      if (digest !== fingerprint(absolute)) fail('驗收期間檔案已改動，請等寫入完成');
      const submissionFile = origin === 'generated' && old.videoSubmission
        ? writeTakeSubmission(runDir, old.attemptId, {
          schemaVersion: 1, clipSha256: digest, jobId: old.job, ...old.videoSubmission,
        }) : null;
      if (graph.keyframes.owners.has(id)) {
        (data.keyframeCandidates ||= []).push({ taskId: id, digest, file: absolute, origin, time: now(),
          ...(origin === 'generated' ? { attemptId: old.attemptId, provider: old.provider, model: old.model } : {}) });
      }
      records.set(id, { signature: origin === 'bound' && !current.task.sceneView ? current.recipeSignature : signature,
        recipeSignature: current.recipeSignature, status: 'done', file: absolute, digest, origin, mediaValidation, finishedAt: now(),
        ...(technical ? { technical: { signature: hash(JSON.stringify(requirements)), ...technical } } : {}),
        ...(origin === 'bound' && (graph.groups.has(id) || graph.clipReviews.has(id)) ? { takeId: crypto.randomUUID() } : {}),
        ...(origin === 'generated' ? { provider: old.provider, model: old.model, job: old.job, startedAt: old.startedAt,
          attemptId: old.attemptId, adoptedReferences: old.adoptedReferences || [],
          ...(submissionFile ? { submissionFile, videoSubmission: old.videoSubmission,
            plannedModel: old.plannedModel, plannedProvider: old.plannedProvider } : {}),
          ...(old.imageRequest ? { imageRequest: old.imageRequest } : {}) } : {}) });
    }
    if (current.kind === 'keyframe_review' && !['keyframe-board', 'review-keyframes', 'redo-frame'].includes(command)) {
      fail('關鍵幀審核請用 keyframe-board、review-keyframes 或 redo-frame');
    }
    switch (command) {
      case 'keyframe-board': {
        expect('needs_keyframe_review', 'needs_keyframe_repair', 'done');
        if (current.kind !== 'keyframe_review' || args.length) fail('請指定鏡頭的 keyframe-review 任務');
        const board = keyframeBoard(runDir, current, fingerprint);
        records.set(id, { ...old, board });
        persist();
        return { id, status: current.status, signature, board: board.file, keyframeReview: current.keyframeReview };
      }
      case 'review-keyframes': {
        expect('needs_keyframe_review', 'needs_keyframe_repair', 'done');
        const report = args.shift() || fail('缺少逐幀畫面審核 JSON');
        if (current.kind !== 'keyframe_review' || args.shift() !== signature || args.length) fail('請重讀本次關鍵幀對照的 signature');
        const decision = frameDecision(current, old, JSON.parse(fs.readFileSync(report, 'utf8').replace(/^\uFEFF/, '')), fingerprint);
        const last = current.keyframeReview.decision;
        if (last && (json(last.frames) !== json(decision.frames) || last.previousUnavailable !== decision.previousUnavailable)) {
          fail('此版本已有不同審核結果，請供應修訂影格後再審');
        }
        if (!last) {
          records.set(id, { ...old, history: [...(old.history || []), decision] });
          persist();
        }
        return { id, status: decision.frames.every(f => f.verdict === 'accept') ? 'done' : 'needs_keyframe_repair', decision: last || decision };
      }
      case 'redo-frame': {
        expect('needs_keyframe_repair');
        const taskId = args.shift();
        const frame = current.keyframeReview.decision.frames.find(f => f.taskId === taskId && f.verdict === 'reject');
        if (!frame || args.shift() !== signature || args.length) fail('請指定本版審核退回的幀任務、signature');
        records.delete(taskId);
        persist();
        return { id: taskId, status: 'reset', observation: frame.observation };
      }
      case 'preview-inputs':
      case 'start': {
        expect('ready', 'rejected_clip', 'rejected_scene_view');
        if (['rejected_clip', 'rejected_scene_view'].includes(current.status) && current.inputs.some(input => !input.file)) fail('先補齊返修所需的素材');
        if (!needed.has(id)) fail('目前選取的交付範圍不需要此任務');
        if (args.shift() !== signature) fail('清單或依賴已更新，請重新讀取 next');
        if (current.kind === 'extract_last_frame') fail('抽幀請用 extract');
        if (current.kind === 'solid_frame') fail('剪輯色底請用 render-solid 本機產生，或用 bind 登記剪輯器輸出的色底');
        if (current.kind === 'crop_grid_cell') fail('九宮格取景請用 crop-grid-cell 從原圖裁切');
        if (current.kind === 'compose_scene_grid') fail('九宮格請用 compose-scene-grid 拼接已驗收的機位圖');
        const adoptedReferences = (current.optionalReferences || []).filter(ref => useReferences.has(ref.taskId));
        if (adoptedReferences.length !== useReferences.size) fail('選用的參考圖不在本任務的候選清單');
        for (const ref of adoptedReferences) if (!ref.file || !ref.digest) fail('選用的參考圖尚未驗收：' + ref.taskId);
        const imageTask = current.kind === 'image' || current.kind === 'image_edit';
        if (command === 'preview-inputs' && !imageTask) fail('preview-inputs 適用於圖片送件');
        if (imageRequestFile && !imageTask) fail('--image-request 只用於圖片任務的 start');
        let attemptModel = model;
        if (command === 'start' && (imageTask || ['video_i2v', 'video_t2v'].includes(current.kind))) {
          const pair = productionModels(plan.models);
          if (pair.errors.length) fail(pair.errors.join('\n') + '\n請從已確認的設定重建製作清單，或補齊本清單的 models。');
          const shotModel = current.task.model;
          if (shotModel != null && !concreteModel(shotModel)) fail(id + ' 需指定可辨識的模型名稱');
          if (model != null && !concreteModel(model)) fail('--model 需指定實際生成模型');
          const planned = shotModel?.trim() ?? pair.models[imageTask ? 'image_tool' : 'video_tool'];
          if (model && (shotModel || review) && model.trim() !== planned) {
            fail('--model ' + model + ' 與' + (shotModel ? '本鏡指定模型 ' : '已核准的清單模型 ') + planned + ' 不符，請先更新清單' + (review ? '並重新送審' : ''));
          }
          attemptModel = model?.trim() ?? planned;
        }
        const imageRequest = imageTask ? prepareImageRequest(current.task,
          [...current.inputs, ...adoptedReferences].map(input => ({ ...input, digest: view.get(input.taskId).digest })),
          imageRequestFile ? JSON.parse(fs.readFileSync(imageRequestFile, 'utf8').replace(/^\uFEFF/, '')) : undefined,
          plan.imageReferenceSyntax, fingerprint) : undefined;
        if (command === 'preview-inputs') {
          if (args.length) fail('多餘參數：' + args.join(' '));
          return previewImageInputs(runDir, current.task, imageRequest);
        }
        if (args.length) fail('多餘參數：' + args.join(' '));
        const generated = generationSignature(current.inputSignature, adoptedReferences);
        const started = crypto.randomUUID();
        if (review?.limits) reserveProduction(planPath, { id, attemptId: started, provider, model: attemptModel,
          signature: generated, version: review.version, planHash: hash(planRaw) });
        records.set(id, { signature: generated,
          status: 'started', attemptId: started, provider, model: attemptModel, adoptedReferences, startedAt: now(),
          ...(imageRequest ? { imageRequest } : {}) });
        break;
      }
      case 'submitted': {
        const job = args.shift(); if (!job?.trim()) fail('缺少生成服務任務 ID');
        let details;
        if (videoRequestFile) {
          const shot = graph.shots.find(item => item.video === id);
          if (!shot || !isVideo(current.kind)) fail('--video-request 只適用有對應鏡號的逐鏡影片');
          details = { shotId: shot.id, ...readVideoSubmission(JSON.parse(fs.readFileSync(videoRequestFile, 'utf8').replace(/^\uFEFF/u, ''))) };
        }
        if (job === old.job) {
          if (!details) break;
          if (old.videoSubmission) {
            if (!isDeepStrictEqual(old.videoSubmission, details)) fail('這次生成的送件紀錄已保存，請核對同一次的實送請求');
            break;
          }
          if (old.status !== 'submitted') fail('這次生成已結束，請將既有送件紀錄掛到試片');
        } else if (old.status !== 'started') fail(id + ' 已結束或已登記其他服務任務');
        // A recipe edit cannot undo a provider's acceptance of this exact attempt.
        records.set(id, { ...old, status: 'submitted', job,
          ...(details ? { videoSubmission: details, provider: details.request.provider, model: details.request.model,
            plannedProvider: old.provider !== details.request.provider ? old.provider : undefined,
            plannedModel: old.model !== details.request.model ? old.model : undefined } : {}) });
        break;
      }
      case 'finish': {
        const file = args.shift() || fail('缺少驗收後的本機檔案');
        if (args.length) fail('多餘參數：' + args.join(' '));
        if (['done', 'needs_clip_review', 'rejected_clip', 'needs_scene_view_review', 'rejected_scene_view'].includes(current.status) &&
            old?.file === path.resolve(file) && old.origin === 'generated') break;
        expect('submitted', 'started');
        saveFile(file, 'generated');
        break;
      }
      case 'bind': {
        expect('ready', 'needs_file', 'needs_validation', 'needs_review', 'needs_clip_review', 'rejected_clip',
          'needs_scene_view_review', 'rejected_scene_view', 'done', 'waiting');
        if (current.kind === 'crop_grid_cell') fail('請先 bind 九宮格原圖，再用 crop-grid-cell 裁出指定格');
        if (current.kind === 'compose_scene_grid') fail('請用 compose-scene-grid 從已驗收的機位圖拼接');
        if (current.task.sceneView && (current.status === 'waiting' || current.inputs.some(input => !input.file))) fail('請先登記場景定稿與空間參考圖');
        const file = args.shift() || fail('缺少已定稿的本機檔案');
        if (graph.groups.has(id) && !graph.groups.get(id).covered) fail('登記合併段須選取完整段落');
        if (current.gateIds?.some(g => view.get(g).status !== 'done')) fail('下游檔案須在相依關鍵幀通過審核後綁定');
        if (['done', 'needs_clip_review', 'rejected_clip'].includes(current.status) && old?.origin === 'bound' &&
            (current.file || current.registeredFile) === old.file && old.file === path.resolve(file)) break;
        saveFile(file, 'bound');
        break;
      }
      case 'review-scene-view': {
        expect('needs_scene_view_review', 'rejected_scene_view', 'done');
        if (!current.sceneReviewSignature || args.shift() !== current.sceneReviewSignature) {
          fail('請重讀本次機位圖的 sceneReviewSignature');
        }
        const verdict = args.shift();
        const note = args.shift()?.trim();
        let observations;
        if (verdict === 'accept' && current.task.sceneView.blockout) {
          observations = JSON.parse(args.shift() || 'null');
          checkObservations(current.task.sceneView.blockout, observations);
        }
        if (!['accept', 'reject'].includes(verdict) || !note || args.length) {
          fail('請填 accept 或 reject，並記錄地標、透視或遮擋的核對結果');
        }
        if (fingerprint(old.file) !== old.digest) fail('驗收期間機位圖已改動');
        records.set(id, { ...old, sceneReview: { signature: current.sceneReviewSignature, verdict, note, ...(observations ? { observations } : {}), reviewedAt: now() } });
        break;
      }
      case 'review-clip': {
        expect('needs_clip_review', 'rejected_clip', 'done');
        const shot = graph.clipReviews.get(id);
        if (!shot || !current.clipReviewSignature || args.shift() !== current.clipReviewSignature) {
          fail('請重讀本次試片的 clipReviewSignature');
        }
        const verdict = args.shift();
        const note = args.shift()?.trim();
        if (!['accept', 'reject'].includes(verdict) || (verdict === 'reject' && !note) || args.length) {
          fail('請填 accept，或 reject 及原因');
        }
        if (auditFile && verdict === 'reject') fail('退回試片只需填寫原因');
        const audit = verdict === 'accept' ? acceptAudit(auditFile, shot, old, hash(planRaw)) : null;
        if (fingerprint(old.file) !== old.digest) fail('驗收期間影片已改動');
        records.set(id, { ...old, clipReview: {
          signature: current.clipReviewSignature, verdict, note, audit, reviewedAt: now(),
        } });
        break;
      }
      case 'review': {
        const group = graph.groups.get(id);
        if (!group || !current.reviewSignature || !group.covered) fail('驗收需要已完成的合併來源及完整的鏡頭範圍');
        const cutsFile = args.shift() || fail('缺少實測切點 JSON');
        if (args.shift() !== current.reviewSignature) fail('合併來源已改動，請讀取新的 reviewSignature');
        if (args.length) fail('多餘參數：' + args.join(' '));
        const cuts = JSON.parse(fs.readFileSync(cutsFile, 'utf8').replace(/^\uFEFF/, ''));
        const validateCut = plan.clipAcceptance ? (file, shotId) => {
          const member = plan.shots.find(shot => shot.id === shotId);
          const rules = graph.clipChecks.get(member.video);
          checkDeliveryClip(file, { aspect: rules?.aspect || plan.aspect, audio: rules?.audio });
        } : undefined;
        const review = reviewCuts(runDir, group.merge, current, cuts, fingerprint, validateCut,
          plan.clipAcceptance ? group : undefined);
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
          '-map','0:V:0','-an','-fps_mode','passthrough','-update','1',out], { encoding:'utf8' });
        if (result.status !== 0) fail(result.error?.message || result.stderr || 'ffmpeg 抽幀失敗');
        saveFile(out, 'extracted');
        break;
      }
      case 'render-solid': {
        expect('ready');
        if (!needed.has(id) || current.kind !== 'solid_frame') fail('此任務不是目前範圍內的剪輯色底');
        if (args.shift() !== signature || args.length) fail('請指定本次剪輯色底的 signature');
        const { aspect, color } = current.task;
        const size = solidFrameSize(aspect);
        if (!size || !/^#[0-9a-f]{6}$/i.test(color)) fail('剪輯色底須有有效的畫幅與 #RRGGBB 顏色');
        const output = path.join(runDir, hash(id + signature) + '.png');
        const filter = `color=c=0x${color.slice(1)}:s=${size.join('x')},format=rgb24`;
        const result = spawnSync(getFfmpeg(), ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi',
          '-i', filter, '-frames:v', '1', '-threads', '1', '-update', '1', output], { encoding: 'utf8' });
        if (result.status !== 0) fail(result.error?.message || result.stderr || 'ffmpeg 色底渲染失敗');
        saveFile(output, 'rendered');
        break;
      }
      case 'crop-grid-cell': {
        if (current.kind !== 'crop_grid_cell' || args.shift() !== signature || args.length) {
          fail('請指定九宮格裁切任務與本次的 signature');
        }
        if (current.status === 'done' && old.origin === 'cropped') break;
        expect('ready', 'needs_validation');
        if (!needed.has(id)) fail('目前選取的交付範圍不需要此任務');
        const grid = view.get(current.inputs[0].taskId);
        if (!grid.file || !grid.digest) fail('請先登記九宮格原圖');
        const index = current.task.cell - 1;
        const col = index % 3, row = Math.floor(index / 3);
        // Partition at integer pixel boundaries, including uneven widths and heights.
        const x = 'floor(iw*' + col + '/3)', y = 'floor(ih*' + row + '/3)';
        const w = 'floor(iw*' + (col + 1) + '/3)-' + x, h = 'floor(ih*' + (row + 1) + '/3)-' + y;
        const pngFormats = 'rgb24|rgba|rgb48be|rgba64be|gray|gray16be|ya8|ya16be|pal8';
        const filter = 'format=' + pngFormats + ",crop=w='gte(iw,3)*(" + w + ")':h='gte(ih,3)*(" + h + ")':x=" + x + ':y=' + y + ':exact=1';
        const output = path.join(runDir, hash(id + signature) + '.png');
        const temporary = path.join(runDir, crypto.randomUUID() + '.png');
        try {
          const result = spawnSync(getFfmpeg(), ['-nostdin', '-v', 'error', '-xerror', '-i', grid.file,
            '-map', '0:V:0', '-an', '-vf', filter, '-frames:v', '1', '-threads', '1', '-update', '1', temporary],
          { encoding: 'utf8', windowsHide: true });
          if (result.status !== 0) fail(result.error?.message || result.stderr || '無法從九宮格原圖裁切');
          if (fingerprint(grid.file) !== grid.digest) fail('裁切期間九宮格原圖已改動，請重新核對素材');
          fs.renameSync(temporary, output);
          saveFile(output, 'cropped');
        } finally {
          if (exists(temporary)) fs.unlinkSync(temporary);
        }
        break;
      }
      case 'compose-scene-grid': {
        if (current.kind !== 'compose_scene_grid' || args.shift() !== signature || args.length) {
          fail('請指定九宮格拼版任務與本次 signature');
        }
        if (current.status === 'done' && old.origin === 'composed') break;
        expect('ready', 'needs_validation');
        const cells = current.inputs.map(input => view.get(input.taskId));
        if (cells.some(cell => !cell.file || !cell.digest)) fail('請先通過所有機位圖的實圖驗收');
        const output = path.join(runDir, hash(id + signature) + '.png');
        const temporary = path.join(runDir, crypto.randomUUID() + '.png');
        const rgb = path.join(runDir, crypto.randomUUID() + '.rgb');
        try {
          const { args: renderArgs, width, height } = sceneGridRender(cells, current.task.aspect, rgb);
          const result = spawnSync(getFfmpeg(), renderArgs, { encoding: 'utf8', windowsHide: true });
          if (result.status !== 0) fail(result.error?.message || result.stderr || '無法拼接九宮格');
          if (cells.some(cell => fingerprint(cell.file) !== cell.digest)) fail('拼接時機位圖已改動');
          fs.writeFileSync(temporary, sceneGridPng(fs.readFileSync(rgb), width, height), { flag: 'wx' });
          fs.renameSync(temporary, output);
          saveFile(output, 'composed');
        } finally {
          if (exists(temporary)) fs.unlinkSync(temporary);
          if (exists(rgb)) fs.unlinkSync(rgb);
        }
        break;
      }
      default: fail('未知命令：' + command);
    }
    if (args.length) fail('多餘參數：' + args.join(' '));
    persist();
    const saved = records.get(id);
    const submission = saved?.submissionFile ? { submissionFile: saved.submissionFile } : {};
    if (current.task.sceneView && ['bind', 'finish', 'review-scene-view'].includes(command)) {
      const evaluation = sceneReviewState(current.task, saved);
      const status = sceneStatus(evaluation.sceneReview);
      return { id, status, ...evaluation, attemptId: saved.attemptId,
        ...(status === 'done' ? { file: saved.file } : { registeredFile: saved.file }) };
    }
    if (graph.clipReviews.has(id) && ['bind', 'finish', 'review-clip'].includes(command)) {
      const evaluation = clipReviewState(graph.clipReviews.get(id), saved);
      const status = clipStatus(evaluation.clipReview);
      return { id, status, ...evaluation, ...submission, technical: saved.technical, attemptId: saved.attemptId,
        ...(status === 'done' ? { file: saved.file } : { registeredFile: saved.file }) };
    }
    const candidate = graph.keyframes.owners.has(id) && ['bind', 'finish', 'extract', 'render-solid', 'crop-grid-cell'].includes(command);
    const previousVerdicts = (graph.keyframes.owners.get(id) || []).flatMap(g =>
      (view.get(g.id)?.keyframeReview.frames || []).filter(f => f.taskId === id && f.digest === saved?.digest).map(f => f.disposition));
    const disposition = previousVerdicts.length && previousVerdicts.every(v => v === 'accept') ? 'accepted' :
      previousVerdicts.includes('reject') ? 'rejected' : 'candidate';
    return { id, status: candidate ? disposition : saved?.status === 'retry_requested' ? 'reset' : saved?.status || 'reset', file: saved?.file, attemptId: saved?.attemptId, ...submission,
      ...(command === 'start' ? { adoptedReferences: saved.adoptedReferences, ...(saved.model ? { model: saved.model } : {}),
        ...(saved.imageRequest ? { imageRequest: saved.imageRequest } : {}) } : {}) };
  } finally { fs.closeSync(lockFd); fs.unlinkSync(lock); }
}

try { console.log(json(main())); } catch (error) { console.error(error.message); process.exitCode = 1; }
