import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';

const runner = fileURLToPath(new URL('../plugin/shared/scripts/run_production.mjs', import.meta.url));
const still = fileURLToPath(new URL('./fixtures/one-frame.mp4', import.meta.url));
const frame = fileURLToPath(new URL('./fixtures/one-frame.png', import.meta.url));
const shots = fileURLToPath(new URL('./fixtures/signal.mp4', import.meta.url));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function project(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-clip-adoption-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const planPath = path.join(folder, 'plan.json');
  const media = path.join(folder, 'audio.mp4');
  const codec = spawnSync(getFfmpeg(), [
    '-nostdin', '-v', 'error', '-i', still, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-t', '1', media,
  ], { encoding: 'utf8' });
  assert.equal(codec.status, 0, codec.stderr);
  const write = (filename, value) => fs.writeFileSync(filename, JSON.stringify(value));
  const task = { id: 'A:video', kind: 'video_i2v', inputs: [], aspect: '1:1', duration: 1, nativeAudio: true };
  const shot = { id: 'A', video: task.id, duration: 1, acceptance: ['說完才抬手'] };
  const plan = { schemaVersion: 1, clipAcceptance: 1, episode: 'EP01', models: { image_tool: 'FLUX.1 dev', video_tool: 'Veo 3.1' },
    shots: [shot], tasks: [task] };
  const save = () => write(planPath, plan);
  const invoke = (...args) => spawnSync(process.execPath, [runner, planPath, ...args], { encoding: 'utf8' });
  const ok = (...args) => {
    const result = invoke(...args);
    assert.equal(result.status, 0, result.stderr || args.join(' '));
    return JSON.parse(result.stdout);
  };
  const bad = (expected, ...args) => {
    const result = invoke(...args);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, expected);
  };
  save();
  return { plan, planPath, folder, media, task, shot, save, ok, bad, write };
}

mediaTest('登記與採用分開，原生音軌、畫幅與片長皆通過技術校驗才收件', t => {
  const { shot, task, media, save, ok, bad } = project(t);
  bad(/原生音軌/, 'bind', task.id, still);
  task.aspect = '16:9';
  save();
  bad(/影片畫幅.*不符合/, 'bind', task.id, media);
  task.aspect = '1:1';
  task.duration = 2;
  shot.duration = 2;
  save();
  bad(/不符合片長/, 'bind', task.id, media);
  task.duration = 1;
  shot.duration = 1;
  save();

  const next = ok('next').next;
  const attempt = ok('start', task.id, next.signature);
  const received = ok('finish', task.id, media, '--attempt', attempt.attemptId);
  assert.equal(received.status, 'needs_clip_review');
  assert.equal(received.technical.audioChecked, true);
  assert.equal(received.registeredFile, media);
  assert.equal(received.file, undefined);
  assert.equal(ok('finish', task.id, media, '--attempt', attempt.attemptId).clipReviewSignature, received.clipReviewSignature);
  assert.equal(ok('next').complete, false);
  bad(/已驗收影片/, 'timeline');
  assert.equal(ok('review-clip', task.id, received.clipReviewSignature, 'accept').status, 'done');
  assert.equal(ok('next').complete, true);
  assert.equal(ok('timeline').shots[0].file, media);
  assert.equal(ok('review-clip', task.id, received.clipReviewSignature, 'reject', '末格遮住手勢').status, 'rejected_clip');
  assert.equal(ok('next').complete, false);
});

mediaTest('聲畫驗收鏡頭拒收待驗、失敗或其他試片的單，原版清單也受保護', t => {
  const { plan, planPath, shot, task, folder, media, save, ok, bad, write } = project(t);
  delete plan.clipAcceptance;
  shot.takeReview = {
    events: [{ id: 'voice', at: .1, audio: '句尾' }, { id: 'lift', at: .2, frame: '抬手' }],
    before: [['voice', 'lift', .03]],
  };
  save();
  const received = ok('bind', task.id, media);
  const args = ['review-clip', task.id, received.clipReviewSignature, 'accept'];
  assert.equal(received.status, 'needs_clip_review');
  bad(/需要聲畫驗收單/, ...args);
  const file = path.join(folder, 'audit.json');
  const audit = {
    shotId: 'A', planSha256: sha(planPath), clipSha256: sha(media), status: 'pass',
    events: [{ id: 'voice', observed: .15, status: 'seen' }, { id: 'lift', observed: .1, status: 'seen' }],
  };
  for (const status of ['unreviewed', 'fail']) {
    write(file, { ...audit, status });
    bad(/尚未通過/, ...args, '--audit', file);
    assert.equal(ok('next').complete, false);
  }
  write(file, audit);
  bad(/實測時間未達/, ...args, '--audit', file);
  audit.events[1].observed = .28;
  write(file, { ...audit, clipSha256: sha(still) });
  bad(/影片內容不符/, ...args, '--audit', file);
  write(file, audit);
  const accepted = ok(...args, '--audit', file);
  assert.equal(accepted.status, 'done');
  assert.equal(accepted.clipReview.audit.digest, sha(file));
  const stateFile = path.join(planPath+'.run','state.json');
  const state = JSON.parse(fs.readFileSync(stateFile,'utf8'));
  const record = new Map(state.records).get(task.id);
  const signature = record.clipReview.signature;
  record.clipReview.signature = createHash('sha256').update(JSON.stringify([
    record.signature,record.digest,record.attemptId || record.takeId || record.file,
    shot.id,shot.duration,shot.acceptance,shot.takeReview,record.technical?.signature,
  ])).digest('hex');
  write(stateFile,state);
  assert.equal(ok('next').next.status,'needs_clip_review');
  record.clipReview.signature = signature;
  write(stateFile,state);
  assert.equal(ok('next').complete,true);
  shot.acceptance = ['要看清食指'];
  save();
  assert.equal(ok('next').next.status, 'needs_clip_review');
});

mediaTest('試片退回後先排入尚未綁定的首幀', t => {
  const { plan, task, media, save, ok } = project(t);
  const first = { id: 'A:first', kind: 'image', inputs: [] };
  plan.tasks.unshift(first);
  task.inputs = [{ taskId: first.id, role: 'first_frame' }];
  save();
  const received = ok('bind', task.id, media);
  ok('review-clip', task.id, received.clipReviewSignature, 'reject', '手勢被遮住');
  assert.equal(ok('next').next.id, first.id);
  ok('bind', first.id, frame);
  const { next } = ok('next');
  assert.equal(next.id, task.id);
  assert.equal(next.status, 'rejected_clip');
  assert.equal(ok('start', task.id, next.signature).status, 'started');
});

mediaTest('舊綁定片缺少新版必需的原生音軌時可以重試', t => {
  const { plan, task, save, ok } = project(t);
  delete plan.clipAcceptance;
  save();
  assert.equal(ok('bind', task.id, still).status, 'done');
  plan.clipAcceptance = 1;
  save();
  const { next } = ok('next');
  assert.equal(next.status, 'needs_validation');
  assert.match(next.reason, /原生音軌/);
  assert.ok(next.attemptId);
  ok('retry', task.id, '--attempt', next.attemptId);
  assert.equal(ok('next').next.status, 'ready');
  assert.ok(fs.existsSync(still));
});

mediaTest('沿著已受理任務保存實送影片請求，下一輪返修留存獨立紀錄', t => {
  const { task, folder, media, ok, bad, write } = project(t);
  const requestFile = path.join(folder, 'video-request.json');
  const request = {
    provider: '實送平台', model: 'real-model', mode: 'reference', duration: 1,
    prompt: '第一版實送內容\n',
    attachments: [
      { role: 'reference_image', label: '取景', referenceId: 'ref-a' },
      { role: 'reference_image', label: '人物', referenceId: 'ref-b' },
    ],
  };
  write(requestFile, { request });
  const started = ok('start', task.id, ok('next').next.signature, '--model', 'planned-model');
  const args = ['submitted', task.id, 'remote-1', '--attempt', started.attemptId, '--video-request', requestFile];
  assert.equal(ok(...args).status, 'submitted');
  assert.equal(ok(...args).status, 'submitted');
  write(requestFile, { request: { ...request, prompt: '覆蓋歷史提示詞' } });
  bad(/送件紀錄已保存/, ...args);
  const first = ok('finish', task.id, media, '--attempt', started.attemptId);
  const expected = { schemaVersion: 1, clipSha256: sha(media), shotId: 'A', jobId: 'remote-1', request };
  assert.equal(first.status, 'needs_clip_review');
  assert.deepEqual(JSON.parse(fs.readFileSync(first.submissionFile, 'utf8')), expected);
  assert.equal(ok('finish', task.id, media, '--attempt', started.attemptId).submissionFile, first.submissionFile);
  const logged = ok('status').tasks.find(item => item.id === task.id);
  assert.equal(logged.plannedModel, 'planned-model');
  assert.equal(logged.model, 'real-model');
  assert.match(logged.reconciliation, /不要重送/);

  ok('review-clip', task.id, first.clipReviewSignature, 'reject', '換掛圖順序');
  const secondStart = ok('start', task.id, ok('next').next.signature);
  const secondRequest = { ...request, model: 'real-model-2', prompt: '第二版實送內容', attachments: [...request.attachments].reverse() };
  const revision = { fromTake: 'take-01', changes: ['交換兩張參考圖的順序'] };
  write(requestFile, { request: secondRequest, revision });
  ok('submitted', task.id, 'remote-2', '--attempt', secondStart.attemptId, '--video-request', requestFile);
  const second = ok('finish', task.id, media, '--attempt', secondStart.attemptId);
  assert.notEqual(second.submissionFile, first.submissionFile);
  assert.deepEqual(JSON.parse(fs.readFileSync(second.submissionFile, 'utf8')),
    { ...expected, jobId: 'remote-2', request: secondRequest, revision });
  assert.deepEqual(JSON.parse(fs.readFileSync(first.submissionFile, 'utf8')), expected);
});

mediaTest('新版製作清單保留合併段切點採用，聲畫所需鏡頭才回到逐鏡', t => {
  const { plan, shot, task, folder, save, ok, write } = project(t);
  task.nativeAudio = false;
  shot.duration = .5;
  plan.shots.push({ id: 'B', video: 'B:video', duration: .5 });
  plan.tasks.push({ ...task, id: 'B:video' }, { ...task, id: 'G:video' });
  plan.merges = [{ id: 'G', video: 'G:video', duration: 1, shots: [{ id: 'A', start: 0, end: .5 }, { id: 'B', start: .5, end: 1 }] }];
  save();
  assert.equal(ok('next').next.id, 'G:video');
  ok('bind', 'G:video', shots);
  const { next } = ok('next');
  assert.equal(next.status, 'needs_review');
  const cuts = path.join(folder, 'cuts.json');
  write(cuts, plan.merges[0].shots);
  ok('review', 'G:video', cuts, next.reviewSignature);
  assert.equal(ok('next').complete, true);
  shot.takeReview = { events: [{ id: 'look', at: .2, frame: '看向牆' }] };
  save();
  const separate = ok('next');
  assert.equal(separate.complete, false);
  assert.equal(separate.next.id, 'A:video');
});
