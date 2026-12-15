import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getFfmpeg } from './check_media.mjs';

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const reviewId = shot => shot.id + ':keyframe-review';
export function shotFrames(shot) {
  return [
    { role: 'currentFirst', taskId: shot.firstFrame, label: '首幀' },
    { role: 'currentTail', taskId: shot.tailFrame, label: '尾幀' },
    ...(shot.keyframes || []).map(frame => ({
      role: 'keyframe:' + frame.id, taskId: frame.taskId, label: '關鍵幀 ' + frame.id, use: frame.use,
    })),
  ].filter(frame => frame.taskId);
}

export function keyframeGates(plan, tasks, records) {
  const gates = new Map(), owners = new Map(), required = new Map(), individual = new Set();
  const addTask = t => {
    if (tasks.has(t.id)) throw new Error('關鍵幀審核任務名稱衝突：' + t.id);
    tasks.set(t.id, t);
  };
  const addRequirement = (id, gate) => {
    if (!required.has(id)) required.set(id, new Set());
    required.get(id).add(gate);
  };
  for (const [index, shot] of plan.shots.entries()) {
    if (!shot.keyframeReview) continue;
    const frames = shotFrames(shot);
    if (!frames.length) continue;
    const setting = shot.keyframeReview;
    const prior = setting.previousShot === undefined ? plan.shots[index - 1] :
      setting.previousShot === null ? null : plan.shots.slice(0, index).find(s => s.id === setting.previousShot);
    if (setting.previousShot && !prior) throw new Error(shot.id + ' 的對照鏡必須是清單中的較早鏡頭');
    const context = [];
    if (prior) {
      // An independently supplied end image is also available to frame-only commissions.
      const supplied = prior.id + ':review-end-evidence';
      if (!tasks.has(supplied)) addTask({ id: supplied, kind: 'external', stage: 'review_evidence',
        label: prior.id + ' 實際末幀', inputs: [], prompts: {} });
      context.push({ taskId: supplied, source: 'supplied-actual' });
      const last = prior.id + ':last';
      if (tasks.has(last) && (records.get(last)?.status === 'done' || shot.firstFrame === last)) {
        context.push({ taskId: last, source: 'actual-frame' });
      }
      const sharedGroup = plan.merges?.find(g => g.shots.some(s => s.id === prior.id) && g.shots.some(s => s.id === shot.id));
      // A merged take cannot provide evidence for approval of its own inputs.
      const priorMerge = plan.merges?.find(g => g.shots.some(s => s.id === prior.id));
      if (records.get(prior.video)?.status === 'done' || (!sharedGroup && records.get(priorMerge?.video)?.review)) {
        context.push({ taskId: prior.video, source: 'actual-video' });
      }
      if (prior.tailFrame) context.push({ taskId: prior.tailFrame, source: 'planned-tail' });
    }
    const gate = { id: reviewId(shot), kind: 'keyframe_review', shot, previousShot: prior?.id || null,
      priorGate: prior?.keyframeReview && prior.tailFrame ? reviewId(prior) : null, context, inputs: frames };
    addTask(gate);
    gates.set(gate.id, gate);
    addRequirement(shot.video, gate.id);
    for (const { taskId } of frames) {
      if (!owners.has(taskId)) owners.set(taskId, []);
      owners.get(taskId).push(gate);
    }
  }
  for (const task of tasks.values()) {
    if (gates.has(task.id)) continue;
    for (const input of task.inputs) {
      for (const gate of owners.get(input.taskId) || []) {
        // Make the current tail from the current candidate first, then inspect them together.
        if (gate.inputs.some(f => f.taskId === task.id)) continue;
        // A reused extracted frame belongs to the later shot, not to the clip it came from.
        addRequirement(task.id, gate.id);
      }
    }
  }
  for (const merge of plan.merges || []) {
    const memberVideos = new Set();
    for (const member of merge.shots) {
      const shot = plan.shots.find(s => s.id === member.id);
      if (!shot) continue;
      memberVideos.add(shot.video);
      if (gates.has(reviewId(shot))) addRequirement(merge.video, reviewId(shot));
    }
    const seen = new Set();
    function dependsOnMember(id) {
      if (memberVideos.has(id)) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      const t = tasks.get(id);
      return !!t && ([...t.inputs, ...(t.context || []), ...(t.optionalReferences || [])].some(i => dependsOnMember(i.taskId)) ||
        (t.priorGate && dependsOnMember(t.priorGate))) ||
        [...(required.get(id) || [])].some(dependsOnMember);
    }
    if (required.size && dependsOnMember(merge.video)) individual.add(merge.video);
  }
  return { gates, owners, required, individual };
}

const frameIdentity = (role, source, item) => ({
  role, source, taskId: item.id, file: item.file, digest: item.digest, signature: item.signature,
});

export function keyframeView(gate, view, record, candidateLog) {
  const candidateFrames = gate.inputs.map(f => {
    const item = view.get(f.taskId);
    return { ...frameIdentity(f.role, 'candidate', item), label: f.label, use: f.use };
  });
  // Prefer a decoded end from the current clip when it exists. Supplied stills remain a fallback.
  const rank = ['actual-video', 'actual-frame', 'supplied-actual', 'planned-tail'];
  const previous = rank.map(s => gate.context.find(c => c.source === s))
    .find(c => c && view.get(c.taskId)?.status === 'done');
  const evidence = previous ? frameIdentity('previousTail', previous.source, view.get(previous.taskId)) : null;
  const priorGate = evidence?.source === 'planned-tail' && gate.priorGate ? view.get(gate.priorGate) : null;
  const signature = hash(JSON.stringify([gate.shot, gate.previousShot, priorGate?.signature, [evidence, ...candidateFrames].map(f =>
    f && [f.role, f.source, f.taskId, f.digest, f.signature])]));
  const history = record?.history || [];
  const decision = history.at(-1)?.signature === signature ? history.at(-1) : null;
  const registrations = candidateLog.filter(r => candidateFrames.some(f => f.taskId === r.taskId));
  const complete = (!priorGate || priorGate.status === 'done') && candidateFrames.every(frame => frame.file && frame.digest);
  const allAccepted = decision?.frames.every(frame => frame.verdict === 'accept');
  const keyframeStatus = !complete ? 'waiting' : !decision ? 'needs_keyframe_review' :
    allAccepted ? 'done' : 'needs_keyframe_repair';
  return { id: gate.id, kind: gate.kind, task: gate, inputs: gate.inputs, status: keyframeStatus,
    signature, digest: keyframeStatus === 'done' ? signature : null, file: null, ...(priorGate ? { gateIds: [priorGate.id] } : {}),
    keyframeReview: { shotId: gate.shot.id, previousShot: gate.previousShot, previousTail: evidence,
      missingPrevious: !!gate.previousShot && !evidence,
      supplyPreviousTask: gate.context.find(c => c.source === 'supplied-actual')?.taskId,
      frames: candidateFrames.map(f => ({ ...f, disposition: decision?.frames.find(d => d.role === f.role)?.verdict || 'candidate' })),
      brief: { acceptance: gate.shot.acceptance, checks: gate.shot.keyframeReview.checks || [],
        physicalContinuity: gate.shot.physicalContinuity, setup: gate.shot.setup, scene: gate.shot.scene },
      history, decision, registrations, summary: summarizeFrames(candidateFrames, history, decision, registrations), board: record?.board?.signature === signature ? record.board.file : null } };
}

function summarizeFrames(candidates, history, current, registrations) {
  const frames = candidates.map(frame => {
    const reviews = history.flatMap(reading => reading.frames.filter(f => f.role === frame.role));
    const logged = registrations.filter(r => r.taskId === frame.taskId);
    const versions = new Set([...reviews, ...logged].map(r => r.digest));
    if (frame.digest) versions.add(frame.digest);
    const final = current?.frames.find(f => f.role === frame.role);
    return { role: frame.role, observedVersions: versions.size, registeredVersions: new Set(logged.map(r => r.digest)).size,
      completedRunnerAttempts: new Set(logged.filter(r => r.attemptId).map(r => r.attemptId)).size, reviewedVersions: new Set(reviews.map(r => r.digest)).size,
      reviewCount: reviews.length, firstVerdict: reviews[0]?.verdict || null,
      acceptedReviews: reviews.filter(r => r.verdict === 'accept').length, rejectedReviews: reviews.filter(r => r.verdict === 'reject').length,
      currentVerdict: final?.verdict || null, currentDigest: frame.digest,
      acceptedDigest: final?.verdict === 'accept' ? frame.digest : null };
  });
  return { reviewCount: history.length, firstPassAccepted: history.length ? history[0].frames.every(f => f.verdict === 'accept') : null,
    acceptedSet: !!current?.frames.every(f => f.verdict === 'accept'), frames };
}

const html = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const evidenceNames = { 'actual-video': '已採用影片的實際末幀', 'actual-frame': '已登記的影片末幀',
  'supplied-actual': '另行提供的實際末幀', 'planned-tail': '分鏡規劃尾幀', candidate: '本鏡候選' };

export function keyframeBoard(dir, item, fingerprint) {
  const info = item.keyframeReview;
  const program = getFfmpeg();
  const figures = [];
  const slots = info.previousShot ? [info.previousTail, ...info.frames] : info.frames;
  for (const frame of slots) {
    if (!frame) {
      figures.push('<figure><figcaption>上一鏡尾幀</figcaption><p>尚無可對照的實圖</p></figure>');
      continue;
    }
    if (fingerprint(frame.file) !== frame.digest) throw new Error('對照檔案已改動，請重讀 next');
    const isClip = frame.source === 'actual-video';
    const temp = path.join(dir, 'review-' + crypto.randomUUID() + '.png');
    try {
      const result = spawnSync(program, ['-nostdin', '-v', 'error', '-xerror', '-i', frame.file,
        '-map', '0:V:0', '-an', '-vf', 'scale=min(1280\\,iw):-1,setsar=1',
        ...(isClip ? ['-fps_mode', 'passthrough', '-update', '1'] : ['-frames:v', '1']), '-y', temp],
        { windowsHide: true, encoding: 'utf8' });
      if (result.status !== 0 || !fs.existsSync(temp)) throw new Error(result.error?.message || result.stderr || '無法解碼對照圖');
      if (fingerprint(frame.file) !== frame.digest) throw new Error('產生對照圖期間來源已更新');
      const picture = fs.readFileSync(temp).toString('base64');
      const previous = frame.role === 'previousTail';
      const label = previous ? '上一鏡尾幀' : '本鏡' + frame.label;
      const use = typeof frame.use === 'string' ? frame.use : Object.values(frame.use || {}).filter(Boolean).join('／');
      figures.push('<figure><figcaption>' + html(label) + ' · ' + html(previous ? info.previousShot : info.shotId) +
        '</figcaption><img alt="' + html(label) + '" src="data:image/png;base64,' + picture +
        '"><p>' + evidenceNames[frame.source] + ' · ' + html(frame.taskId) + '</p>' + (use ? '<p>' + html(use) + '</p>' : '') +
        '<small>SHA-256 ' + frame.digest + '</small></figure>');
    } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  }
  const document = '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>' + html(info.shotId) +
    ' 關鍵幀並排對照</title><style>body{font:16px/1.5 system-ui;margin:1.3rem;color:#191919}section{display:flex;gap:1rem;align-items:start;overflow-x:auto}figure{margin:0;flex:1;min-width:220px}img{display:block;width:100%;height:auto}figcaption{font-weight:bold}small,pre{overflow-wrap:anywhere;white-space:pre-wrap}</style><h1>' +
    html(info.shotId) + ' 關鍵幀並排對照</h1><section>' + figures.join('') +
    '</section><h2>本鏡驗收依據</h2><pre>' + html(JSON.stringify(info.brief, null, 2)) + '</pre></html>';
  const file = path.join(dir, 'keyframes-' + item.signature + '.html');
  fs.writeFileSync(file, document);
  return { signature: item.signature, file, digest: hash(document) };
}

export function frameDecision(item, record, report, fingerprint) {
  const info = item.keyframeReview;
  if (!record?.board || record.board.signature !== item.signature || !fs.existsSync(record.board.file) ||
      fingerprint(record.board.file) !== record.board.digest) throw new Error('請先用 keyframe-board 製作並開啟本版本的實圖對照頁');
  for (const f of [info.previousTail, ...info.frames].filter(Boolean)) {
    if (fingerprint(f.file) !== f.digest) throw new Error('檔案已更新，請重讀 next 並重新檢視實圖');
  }
  if (!Array.isArray(report?.frames) || report.frames.length !== info.frames.length) throw new Error('每張本鏡候選都須單獨填寫採用或退回與畫面觀察');
  const frames = info.frames.map(f => {
    const d = report.frames.find(r => r?.role === f.role);
    if (!d || !['accept', 'reject'].includes(d.verdict) || typeof d.observation !== 'string' || !d.observation.trim()) {
      throw new Error(f.role + ' 缺少 verdict 和具體畫面觀察 observation');
    }
    return { role: f.role, taskId: f.taskId, file: f.file, digest: f.digest, verdict: d.verdict, observation: d.observation.trim() };
  });
  if (info.missingPrevious && (typeof report.previousUnavailable !== 'string' || !report.previousUnavailable.trim())) {
    throw new Error('上一鏡有指定但缺實圖。請提供末幀，或在 previousUnavailable 說明這次無法觀察的原因');
  }
  return { signature: item.signature, time: new Date().toISOString(), boardDigest: record.board.digest, previousTail: info.previousTail,
    ...(info.missingPrevious ? { previousUnavailable: report.previousUnavailable.trim() } : {}), frames };
}
