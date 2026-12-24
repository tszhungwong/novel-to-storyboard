// Exercise the host's durable production hand-off without submitting a media job.
import { test } from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';
import { reviewCommand } from '../plugin/shared/scripts/review_stages.mjs';

const runner = fileURLToPath(new URL('../plugin/shared/scripts/run_production.mjs', import.meta.url));
const png = fs.readFileSync(new URL('./fixtures/one-frame.png', import.meta.url));
const alternatePng = fs.readFileSync(new URL('./fixtures/blue-frame.png', import.meta.url));
// Load the clip only for tests that actually use it. Text and still tests run without media fixtures.
const mp4Bytes = () => fs.readFileSync(fileURLToPath(new URL('./fixtures/one-frame.mp4', import.meta.url)));
const first = 'EP01-001';
const second = 'EP01-002';
const task = (id, kind, inputs = []) => ({ id, kind, inputs });
const input = (taskId, role) => ({ taskId, role });

mediaTest('編碼器尚未寫入索引時不接受為已完成影片', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const moov = mp4Bytes().indexOf(Buffer.from('moov')) - 4;
  assert.ok(moov > 8);
  rejects('bind', 'video-1', write('encoding.mp4', mp4Bytes().subarray(0, moov)), ...scope);
  assert.equal(ok('status', ...scope).complete, false);
});

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-runner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const planPath = path.join(dir, 'plan.json');
  const plan = {
    schemaVersion: 1,
    episode: 'EP01',
    models: { image_tool: 'FLUX.1 dev', video_tool: 'Veo 3.1' },
    shots: [
      { id: first, firstFrame: 'frame-1', video: 'video-1' },
      { id: second, firstFrame: 'end-1', video: 'video-2' },
    ],
    tasks: [
      task('design', 'image'),
      task('asset', 'image_edit', [input('design', 'reference')]),
      task('frame-1', 'image_edit', [input('asset', 'reference')]),
      task('video-1', 'video_i2v', [input('frame-1', 'first_frame')]),
      task('end-1', 'extract_last_frame', [input('video-1', 'source')]),
      task('video-2', 'video_i2v', [input('end-1', 'first_frame')]),
    ],
  };
  const savePlan = () => fs.writeFileSync(planPath, JSON.stringify(plan));
  savePlan();
  function write(name, bytes) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, bytes);
    return file;
  }
  function call(args) {
    const result = spawnSync(process.execPath, [runner, planPath, ...args], { encoding: 'utf8' });
    if (result.error) throw result.error;
    return result;
  }
  function ok(...args) {
    const result = call(args);
    assert.equal(result.status, 0, result.stderr || args.join(' '));
    return JSON.parse(result.stdout);
  }
  function rejects(...args) {
    const result = call(args);
    assert.notEqual(result.status, 0, '應拒絕 ' + args.join(' '));
    assert.ok(result.stderr.trim(), '拒絕時應提供原因');
    return result.stderr;
  }
  return { dir, plan, savePlan, ok, rejects, write };
}

test('跨程序執行仍需使用者確認，只放行指定試製任務', t => {
  const { dir, ok, rejects, write } = setup(t);
  const plan = path.join(dir,'plan.json');
  const cmd = (action,...args) => reviewCommand(plan,action,args).current;
  const design = ok('next').next;
  assert.equal(design.id,'design');
  cmd('init','board','trial','final');
  assert.equal(ok('next').next,null);
  assert.match(rejects('start',design.id,design.signature,'--state-dir',path.join(dir,'elsewhere')),/使用者審核/);
  const board = cmd('submit','board','plan='+plan,'sample=design');
  cmd('approve','board',board.version,'只試 design','plan');
  assert.equal(ok('next').next.id,design.id);
  assert.match(rejects('start',design.id,design.signature,'--model','Other Image'),/Other Image.*核准.*FLUX\.1 dev.*重新送審/);
  const file = write('existing.png',png);
  ok('bind','design',file);
  assert.equal(ok('next').next,null);
  const trial = cmd('submit','trial','frame='+file);
  assert.equal(ok('status').userReview.state,'pending');
  cmd('approve','trial',trial.version,'樣片通過，按清單繼續','frame');
  const asset = ok('next').next;
  assert.equal(asset.id,'asset');
  assert.match(rejects('start',asset.id,asset.signature,'--model','Other Image'),/核准.*FLUX\.1 dev/);
  cmd('submit','final','result='+file);
  assert.match(rejects('start',asset.id,asset.signature),/使用者審核/);
});

mediaTest('試製用核准模型；費用條件變更後仍照實收件，保留預送與實送差異', t => {
  const { dir, ok, rejects, write } = setup(t);
  const plan = path.join(dir, 'plan.json');
  const review = (action, ...args) => reviewCommand(plan, action, args).current;
  ok('bind', 'frame-1', write('frame.png', png));
  review('init', 'board', 'trial', 'final');
  const terms = write('terms.txt', '甲平台，Veo 3.1，首幀模式，試製上限 10 點。');
  const board = review('submit', 'board', 'plan=' + plan, 'terms=' + terms, 'sample=video-1');
  review('approve', 'board', board.version, '同意這份清單與試製上限', 'plan', 'terms');
  const video = ok('next').next;
  assert.match(rejects('start', video.id, video.signature, '--model', 'Other Video'), /Other Video.*核准.*Veo 3\.1/);
  const take = ok('start', video.id, video.signature, '--provider', '甲平台', '--model', 'Veo 3.1');
  write('terms.txt', '試製上限改為 20 點。');
  assert.equal(ok('status').userReview.state, 'changed');
  const request = { provider: '乙平台', model: 'Other Video', mode: 'image-to-video', prompt: '抬手。',
    attachments: [{ role: 'first_frame', label: '首幀' }] };
  const receipt = write('receipt.json', JSON.stringify({ request }));
  ok('submitted', video.id, 'job-1', '--attempt', take.attemptId, '--video-request', receipt);
  const status = () => ok('status').tasks.find(item => item.id === video.id);
  const received = status();
  assert.equal(received.job, 'job-1');
  assert.equal(received.plannedModel, 'Veo 3.1');
  assert.equal(received.model, request.model);
  assert.equal(received.plannedProvider, '甲平台');
  assert.equal(received.provider, request.provider);
  assert.match(received.reconciliation, /查詢.*不要重送.*重審/);
  ok('finish', video.id, write('clip.mp4', mp4Bytes()), '--attempt', take.attemptId);
  const finished = status();
  assert.equal(finished.plannedModel, received.plannedModel);
  assert.equal(finished.plannedProvider, received.plannedProvider);
  assert.deepEqual(JSON.parse(fs.readFileSync(finished.submissionFile)).request, request);
  assert.equal(ok('next').next, null);
});

mediaTest('全能參考只送明列附件，純文字鏡頭的獨立關鍵幀只在交付幀圖時排隊', t => {
  const { plan, savePlan, ok, write } = setup(t);
  const frames = ['--goal', 'frames', '--shots'];
  const named = 'keyframe:reaction';
  plan.shots = [
    { id: first, video: 'video-1', duration: 1, keyframeReview: {} },
    { id: second, video: 'video-2', duration: 1, keyframes: [{ id: 'reaction', taskId: named, use: { en: 'Reaction' } }] },
  ];
  plan.tasks = [task('scene', 'external'), task(named, 'image'), task('video-1', 'video_t2v', [input('scene', 'reference')]),
    task('video-2', 'video_t2v')];
  plan.aspect = '1:1';
  plan.clipAcceptance = 1;
  savePlan();
  assert.deepEqual(ok('next', ...frames, first), { complete: true, next: null, outputs: [] });
  assert.equal(ok('next', ...frames, second).next.id, named);
  assert.deepEqual(ok('next', '--shots', second).next.inputs, []);
  const scope = ['--shots', first];
  const scene = write('scene.png', png);
  ok('bind', 'scene', scene, ...scope);
  const video = ok('next', ...scope).next;
  assert.deepEqual(video.inputs, [{ taskId: 'scene', role: 'reference', file: scene }]);
  const { attemptId } = ok('start', video.id, video.signature, ...scope);
  const request = { provider: 'fixture', model: 'reference-model', prompt: 'Hold on the empty room.',
    attachments: [{ role: 'reference', label: 'Room', referenceId: 'scene' }] };
  const receipt = write('request.json', JSON.stringify({ request }));
  ok('submitted', video.id, 'job', '--video-request', receipt, '--attempt', attemptId, ...scope);
  const clip = write('clip.mp4', mp4Bytes());
  const result = ok('finish', video.id, clip, '--attempt', attemptId, ...scope);
  assert.equal(result.status, 'needs_clip_review');
  assert.deepEqual(JSON.parse(fs.readFileSync(result.submissionFile)).request, request);
  ok('review-clip', video.id, result.clipReviewSignature, 'accept', ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [clip]);
});

test('九宮格裁切保留九個位置的實際像素，原圖重綁後重算並拒絕舊版簽章', t => {
  const { dir, plan, savePlan, ok, rejects } = setup(t);
  const program = getFfmpeg();
  const width = 11, height = 10;
  const pixels = Buffer.alloc(width * height * 4);
  for (let i = 0; i < pixels.length; i++) pixels[i] = i % 251;
  const media = (args, input) => {
    const result = spawnSync(program, ['-nostdin', '-v', 'error', ...args], { input, windowsHide: true });
    assert.equal(result.status, 0, result.stderr?.toString());
    return result.stdout;
  };
  const makeGrid = (name, samples = pixels, format = 'rgba') => {
    const file = path.join(dir, name);
    media(['-f', 'rawvideo', '-pix_fmt', format, '-s', width + 'x' + height, '-i', 'pipe:0',
      '-frames:v', '1', '-threads', '1', file], samples);
    return file;
  };
  const cells = Array.from({ length: 9 }, (_, i) => ({
    ...task('cell-' + (i + 1), 'crop_grid_cell', [input('grid', 'grid')]), cell: i + 1,
  }));
  plan.shots = [{ id: first, video: 'video-1' }];
  plan.tasks = [task('grid', 'external'), ...cells, task('video-1', 'video_t2v', cells.map(t => input(t.id, 'reference')))];
  savePlan();
  assert.equal(ok('next').next.id, 'grid');
  const grid = makeGrid('grid.png');
  ok('bind', 'grid', grid);
  const crops = [];
  for (const cell of cells) {
    const job = ok('next').next;
    assert.equal(job.id, cell.id);
    if (cell.cell === 1) {
      assert.match(rejects('start', job.id, job.signature), /crop-grid-cell/);
      assert.match(rejects('bind', job.id, grid), /crop-grid-cell/);
    }
    const cropped = ok('crop-grid-cell', job.id, job.signature);
    const col = (cell.cell - 1) % 3, row = Math.floor((cell.cell - 1) / 3);
    const x0 = Math.floor(col * width / 3), x1 = Math.floor((col + 1) * width / 3);
    const y0 = Math.floor(row * height / 3), y1 = Math.floor((row + 1) * height / 3);
    const expected = [];
    for (let y = y0; y < y1; y++) expected.push(pixels.subarray((y * width + x0) * 4, (y * width + x1) * 4));
    const bytes = media(['-i', cropped.file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
    assert.deepEqual(bytes, Buffer.concat(expected), '第 ' + cell.cell + ' 格');
    crops.push({ ...cropped, signature: job.signature });
  }
  const video = ok('next').next;
  assert.deepEqual(video.inputs.map(i => i.file), crops.map(c => c.file));
  const last = crops.at(-1);
  assert.equal(ok('crop-grid-cell', last.id, last.signature).file, last.file);
  const highDepth = Buffer.alloc(width * height * 8);
  for (let i = 0; i < highDepth.length; i++) highDepth[i] = (i * 7 + 13) % 211;
  ok('bind', 'grid', makeGrid('revised.png', highDepth, 'rgba64be'));
  const revised = ok('next').next;
  assert.equal(revised.id, crops[0].id);
  assert.notEqual(revised.signature, crops[0].signature);
  assert.match(rejects('crop-grid-cell', revised.id, crops[0].signature), /signature/);
  const revisedFile = ok('crop-grid-cell', revised.id, revised.signature).file;
  assert.notEqual(revisedFile, crops[0].file);
  assert.equal(fs.readFileSync(revisedFile)[24], 16, 'PNG bit depth');
  const revisedPixels = media(['-i', revisedFile, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba64be', '-']);
  const rows = Array.from({ length: Math.floor(height / 3) }, (_, y) =>
    highDepth.subarray(y * width * 8, (y * width + Math.floor(width / 3)) * 8));
  assert.deepEqual(revisedPixels, Buffer.concat(rows));
  cells[0].cell = 10;
  savePlan();
  assert.match(rejects('next'), /1 至 9/);
});

test('圖片返修送件攔住殘留圖號、角色附件調換與未驗收的檔案', (t) => {
  const { dir, plan, savePlan, ok, rejects, write } = setup(t);
  const white = 'asset:C02-a 白素', lead = 'asset:C01-a 小滿';
  const refs = [white, lead, 'asset:老錢', 'asset:門檻', 'asset:破包', 'asset:算盤'];
  const scope = ['--goal', 'frames', '--shots', first];
  const frame = plan.tasks.find(item => item.id === 'frame-1');
  frame.inputs = refs.map(id => input(id, 'reference'));
  frame.prompts = { zh: '圖1定白素，圖2定小滿，圖3定老錢，圖4定門檻；圖5是破包，圖6是算盤。' };
  plan.tasks.push(...refs.map(id => task(id, 'image')));
  savePlan();
  const attachments = refs.map((id, i) => {
    const file = write('ref-' + i + '.png', i === 1 ? alternatePng : png);
    ok('bind', id, file, ...scope);
    return { taskId: id, file };
  });
  const job = ok('next', ...scope).next;
  const start = (prompt, files) => ['start', job.id, job.signature, '--image-request',
    write('request.json', JSON.stringify({ prompt, attachments: files })), ...scope];
  // EP01-022 and 023 kept references to six images in their edited prompt.
  for (const count of [2, 1]) {
    assert.match(rejects(...start('沿用底圖。' + frame.prompts.zh, attachments.slice(0, count))),
      new RegExp('只有 ' + count + ' 張附件'));
  }
  assert.match(rejects(...start('以 Image 7中的角色為準。', attachments)), /Image 7.*只有 6 張附件/);
  assert.match(rejects(...start(frame.prompts.zh, [attachments[1], attachments[0], ...attachments.slice(2)])),
    /圖片附件 1 應為.*白素/);
  assert.match(rejects(...start(frame.prompts.zh,
    [attachments[0], { ...attachments[1], file: attachments[0].file }, ...attachments.slice(2)])),
  /圖片附件 2.*小滿.*檔案與已驗收素材不符/);
  assert.equal(ok('next', ...scope).next.status, 'ready');

  const revised = '附件1定白素，附件2定小滿。' + frame.prompts.zh;
  const receipt = ok(...start(revised, attachments));
  assert.equal(receipt.imageRequest.prompt, revised);
  assert.deepEqual(receipt.imageRequest.attachments.map(({ taskId, file }) => ({ taskId, file })), attachments);
  assert.deepEqual(ok('next', ...scope).next.imageRequest, receipt.imageRequest);
  ok('finish', job.id, write('finished.png', png), '--attempt', receipt.attemptId, ...scope);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json.run', 'state.json'), 'utf8'));
  assert.deepEqual(new Map(state.records).get(job.id).imageRequest, receipt.imageRequest);
});

test('未自訂圖片送件時校驗清單原詞，支援工具自訂圖號與底圖順序', (t) => {
  const { plan, savePlan, ok, rejects, write } = setup(t);
  const frame = plan.tasks.find(item => item.id === 'frame-1');
  frame.inputs[0].role = 'source';
  frame.prompts = { zh: '以 ref[2]-22 為底圖。' };
  plan.imageReferenceSyntax = { zh: 'ref[{n}]-{n}2' };
  savePlan();
  const scope = ['--goal', 'frames', '--shots', first];
  const file = write('base.png', png);
  ok('bind', 'asset', file, ...scope);
  let job = ok('next', ...scope).next;
  assert.match(rejects('start', job.id, job.signature, ...scope), /ref\[2\]-22.*只有 1 張附件/);
  frame.prompts.zh = '以 ref[1]-12 為底圖。';
  savePlan();
  job = ok('next', ...scope).next;
  const { imageRequest } = ok('start', job.id, job.signature, ...scope);
  assert.equal(imageRequest.prompt, frame.prompts.zh);
  assert.deepEqual(imageRequest.attachments, [{ taskId: 'asset', file, role: 'source',
    digest: createHash('sha256').update(png).digest('hex') }]);
});

mediaTest('已定稿的素材跳過自己的上游，送件重啟後按原任務 ID 繼續', (t) => {
  const { dir, ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const asset = write('approved asset.png', png);
  ok('bind', 'asset', asset, ...scope);
  let step = ok('next', ...scope).next;
  assert.equal(step.id, 'frame-1');
  assert.deepEqual(step.inputs.map(i => i.file), [asset]);

  const frame = write('first frame.png', png);
  ok('bind', 'frame-1', frame, ...scope);
  step = ok('next', ...scope).next;
  assert.equal(step.id, 'video-1');
  assert.deepEqual(step.inputs.map(i => i.file), [frame]);
  const { attemptId } = ok('start', step.id, step.signature, ...scope);
  const reply = ['--attempt', attemptId, ...scope];
  assert.equal(ok('next', ...scope).next.status, 'started');
  rejects('start', step.id, step.signature, ...scope);
  ok('submitted', step.id, 'provider-job-71', ...reply);
  ok('submitted', step.id, 'provider-job-71', ...reply);
  rejects('submitted', step.id, 'different-job', ...reply);
  const resumed = ok('next', ...scope).next;
  assert.equal(resumed.status, 'submitted');
  assert.equal(resumed.job, 'provider-job-71');
  rejects('start', step.id, step.signature, ...scope);

  rejects('finish', step.id, frame, ...reply);
  assert.equal(ok('next', ...scope).next.job, 'provider-job-71');
  const clip = write('first clip.mp4', mp4Bytes());
  ok('finish', step.id, clip, ...reply);
  for (let n = 0; n < 2; n++) {
    const finished = ok('next', ...scope);
    assert.equal(finished.complete, true);
    assert.equal(finished.next, null);
    assert.deepEqual(finished.outputs, [clip]);
  }
  const status = ok('status', ...scope);
  assert.equal(status.complete, true);
  const completed = status.tasks.find(row => row.id === step.id);
  assert.equal(completed.file, clip);
  assert.equal(completed.job, 'provider-job-71');
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json.run', 'state.json'), 'utf8'));
  const record = new Map(state.records).get(step.id);
  assert.equal(record.file, clip);
  assert.equal(record.job, 'provider-job-71');
  assert.equal(record.digest, createHash('sha256').update(mp4Bytes()).digest('hex'));
  assert.equal(record.origin, 'generated');
});

mediaTest('相鄰兩鏡由第一段的最後一幀接到第二段，兩段皆登記後才算完成', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first + ',' + second];
  const clip1 = write('first.mp4', mp4Bytes());
  const clip2 = write('second.mp4', mp4Bytes());
  ok('bind', 'video-1', clip1, ...scope);
  const extraction = ok('next', ...scope).next;
  assert.equal(extraction.id, 'end-1');
  assert.equal(extraction.kind, 'extract_last_frame');
  assert.deepEqual(extraction.inputs.map(i => i.file), [clip1]);
  rejects('start', 'end-1', extraction.signature, ...scope);
  const end = ok('extract', 'end-1', ...scope).file;
  assert.ok(fs.statSync(end).size > 0);
  const step = ok('next', ...scope);
  assert.equal(step.complete, false);
  assert.equal(step.next.id, 'video-2');
  assert.deepEqual(step.next.inputs.map(i => i.file), [end]);
  const { attemptId } = ok('start', 'video-2', step.next.signature, ...scope);
  ok('finish', 'video-2', clip2, '--attempt', attemptId, ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [clip1, clip2]);
});

mediaTest('素材檔案或製作配方改變時舊結果失效，執行中的任務保留供查詢', (t) => {
  const { plan, savePlan, ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const frame = write('frame.png', png);
  ok('bind', 'frame-1', frame, ...scope);
  const job = ok('next', ...scope).next;
  const a = ok('start', job.id, job.signature, ...scope).attemptId;
  const replyA = ['--attempt', a, ...scope];
  fs.writeFileSync(frame, alternatePng);
  ok('submitted', job.id, 'old-job', ...replyA);
  let step = ok('next', ...scope).next;
  assert.equal(step.status, 'changed_during_job');
  assert.equal(step.job, 'old-job');
  const outdated = write('outdated.mp4', mp4Bytes());
  rejects('finish', job.id, outdated, ...replyA);
  ok('failed', job.id, '原任務已確認失效', ...replyA);
  ok('failed', job.id, '原任務已確認失效', ...replyA);
  ok('retry', job.id, ...replyA);
  ok('bind', 'frame-1', frame, ...scope);
  step = ok('next', ...scope).next;
  assert.notEqual(step.signature, job.signature);
  rejects('start', job.id, job.signature, ...scope);
  const b = ok('start', job.id, step.signature, ...scope).attemptId;
  assert.notEqual(a, b);
  const replyB = ['--attempt', b, ...scope];
  rejects('submitted', job.id, 'old-job', ...replyA);
  ok('submitted', job.id, 'new-job', ...replyB);
  rejects('finish', job.id, outdated, ...replyA);
  rejects('failed', job.id, '遲到的原因', ...replyA);
  rejects('finish', job.id, outdated, ...scope);
  const pending = ok('next', ...scope).next;
  assert.equal(pending.status, 'submitted');
  assert.equal(pending.attemptId, b);
  assert.equal(pending.job, 'new-job');
  const output = write('current.mp4', mp4Bytes());
  ok('finish', job.id, output, ...replyB);
  ok('finish', job.id, output, ...replyB);
  rejects('finish', job.id, output, ...replyA);
  assert.equal(ok('next', ...scope).complete, true);
  plan.tasks.find(row => row.id === 'video-1').prompt = '修訂後的運鏡';
  savePlan();
  const revised = ok('next', ...scope);
  assert.equal(revised.complete, false);
  assert.equal(revised.next.id, job.id);
  assert.notEqual(revised.next.signature, step.signature);
});

mediaTest('只要續接鏡頭的關鍵幀時，先要前鏡的成片，不發起該影片或其付費上游', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'frames', '--shots', second];
  const step = ok('next', ...scope).next;
  assert.equal(step.id, 'video-1');
  assert.equal(step.status, 'needs_file');
  rejects('start', step.id, step.signature, ...scope);
  ok('bind', 'video-1', write('available clip.mp4', mp4Bytes()), ...scope);
  assert.equal(ok('next', ...scope).next.id, 'end-1');
  const end = write('last frame.png', png);
  ok('bind', 'end-1', end, ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [end]);
  rejects('start', 'video-2', 'unavailable', ...scope);
});

test('範圍改變或素材已綁定後，舊的待執行指令不能啟動已跳過的上游', (t) => {
  const { ok, rejects, write } = setup(t);
  const clips = ['--goal', 'clips', '--shots', first];
  const frames = ['--goal', 'frames', '--shots', second];
  const original = ok('next', ...clips).next;
  assert.equal(original.id, 'design');
  const start = ['start', original.id, original.signature];
  assert.equal(ok('next', ...frames).next.id, 'video-1');
  rejects(...start, ...frames);
  ok('bind', 'asset', write('existing.png', png), ...clips);
  assert.equal(ok('next', ...clips).next.id, 'frame-1');
  rejects(...start, ...clips);
});

mediaTest('同一完工回報可安全重送，已登記的檔案不會被其他 finish 換掉', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  ok('bind', 'frame-1', write('frame.png', png), ...scope);
  const step = ok('next', ...scope).next;
  const { attemptId } = ok('start', step.id, step.signature, ...scope);
  const reply = ['--attempt', attemptId, ...scope];
  const saved = write('chosen.mp4', mp4Bytes());
  ok('finish', step.id, saved, ...reply);
  ok('finish', step.id, saved, ...reply);
  rejects('finish', step.id, write('other.mp4', mp4Bytes()), ...reply);
  assert.deepEqual(ok('next', ...scope).outputs, [saved]);
});

mediaTest('採用的候選圖按清單順序保存內容摘要，只更換未採用的圖片可沿用成品', (t) => {
  const { plan, savePlan, ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const clip = plan.tasks.find(row => row.id === 'video-1');
  const ids = ['asset:F02 特效', 'asset:P01 道具', 'asset:S01 景片'];
  plan.tasks.push(...ids.map(id => task(id, 'external')));
  clip.optionalReferences = ids.map(id => input(id, 'reference'));
  savePlan();
  ok('bind', 'frame-1', write('first.png', png), ...scope);
  let step = ok('next', ...scope).next;
  assert.equal(step.id, clip.id);
  assert.equal(step.status, 'ready');
  rejects('start', step.id, step.signature, '--use-ref', ids[0], ...scope);
  rejects('start', step.id, step.signature, '--use-ref', 'frame-1', ...scope);
  const files = ids.map((id, i) => write(i + '.png', png));
  ids.forEach((id, i) => ok('bind', id, files[i], ...scope));
  step = ok('next', ...scope).next;
  assert.deepEqual(step.optionalReferences.map(ref => ref.file), files);
  const started = ok('start', step.id, step.signature, '--use-ref', ids[1], '--use-ref', ids[0], ...scope);
  assert.deepEqual(started.adoptedReferences.map(ref => ref.file), files.slice(0, 2));
  assert.equal(started.adoptedReferences[0].digest, createHash('sha256').update(png).digest('hex'));
  const output = write('selected.mp4', mp4Bytes());
  ok('finish', step.id, output, '--attempt', started.attemptId, ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [output]);
  fs.writeFileSync(files[2], alternatePng);
  ok('bind', ids[2], files[2], ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [output]);
  fs.writeFileSync(files[0], alternatePng);
  ok('bind', ids[0], files[0], ...scope);
  const replaced = ok('next', ...scope);
  assert.equal(replaced.complete, false);
  assert.equal(replaced.next.id, clip.id);
  assert.equal(replaced.next.status, 'ready');
  const omitted = ok('start', clip.id, replaced.next.signature, ...scope);
  assert.deepEqual(omitted.adoptedReferences, []);
  ok('finish', clip.id, output, '--attempt', omitted.attemptId, ...scope);
  assert.equal(ok('status', ...scope).complete, true);
});

test('舊版的提交斷點可核對後續跑，相同配方重試也有不同的嘗試 ID', (t) => {
  const { dir, ok, rejects, write } = setup(t);
  const scope = ['--goal', 'frames', '--shots', first];
  const id = 'design';
  const step = ok('next', ...scope).next;
  const statePath = path.join(dir, 'plan.json.run', 'state.json');
  const legacy = { signature: step.signature, status: 'submitted', job: 'legacy-job' };
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, episode: 'EP01', records: [[id, legacy]] }));
  const resumed = ok('next', ...scope).next;
  assert.equal(resumed.job, 'legacy-job');
  assert.ok(resumed.attemptId);
  assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).version, 2);
  assert.equal(ok('next', ...scope).next.attemptId, resumed.attemptId);
  const old = ['--attempt', resumed.attemptId, ...scope];
  ok('failed', id, '取消', ...old);
  ok('retry', id, ...old);
  const restarted = ok('start', id, step.signature, ...scope);
  assert.notEqual(resumed.attemptId, restarted.attemptId);
  rejects('submitted', id, 'legacy-job', ...old);
  rejects('finish', id, write('legacy.png', png), ...old);
  assert.equal(ok('next', ...scope).next.status, 'started');
});

test('舊的完工登記重新解碼，壞件保留檔案路徑並等待替換', (t) => {
  const { dir, ok, write } = setup(t);
  const scope = ['--goal', 'frames', '--shots', first];
  const valid = write('valid.png', png);
  ok('bind', 'frame-1', valid, ...scope);
  const statePath = path.join(dir, 'plan.json.run', 'state.json');
  const data = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const record = new Map(data.records).get('frame-1');
  delete record.mediaValidation;
  const bad = write('truncated.png', png.subarray(0, 12));
  record.file = bad;
  record.digest = createHash('sha256').update(png.subarray(0, 12)).digest('hex');
  fs.writeFileSync(statePath, JSON.stringify(data));
  const check = ok('next', ...scope);
  assert.equal(check.complete, false);
  assert.equal(check.next.status, 'needs_validation');
  assert.equal(check.next.registeredFile, bad);
  record.file = valid;
  record.digest = createHash('sha256').update(png).digest('hex');
  fs.writeFileSync(statePath, JSON.stringify(data));
  assert.deepEqual(ok('next', ...scope).outputs, [valid]);
  const verified = new Map(JSON.parse(fs.readFileSync(statePath, 'utf8')).records).get('frame-1');
  assert.equal(verified.mediaValidation, 1);
});

mediaTest('舊成品的候選圖採用情況未知時，需重新確認後才能交付', (t) => {
  const { dir, plan, savePlan, ok, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  plan.tasks.push(task('candidate', 'external'));
  plan.tasks.find(row => row.id === 'video-1').optionalReferences = [input('candidate', 'reference')];
  savePlan();
  ok('bind', 'frame-1', write('frame.png', png), ...scope);
  const step = ok('next', ...scope).next;
  const a = ok('start', step.id, step.signature, ...scope).attemptId;
  const output = write('clip.mp4', mp4Bytes());
  ok('finish', step.id, output, '--attempt', a, ...scope);
  const statePath = path.join(dir, 'plan.json.run', 'state.json');
  const data = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const generated = new Map(data.records).get(step.id);
  delete generated.adoptedReferences;
  delete generated.attemptId;
  fs.writeFileSync(statePath, JSON.stringify(data));
  const review = ok('next', ...scope);
  assert.equal(review.complete, false);
  assert.equal(review.next.status, 'needs_validation');
  assert.equal(review.next.registeredFile, output);
  assert.match(review.next.reason, /可選參考圖/);
  ok('bind', step.id, output, ...scope);
  assert.equal(ok('next', ...scope).complete, true);
});

test('按清單累計預留與實耗，重開、換執行目錄、重報均不能擴權',t=>{
  const {dir,ok,rejects,write}=setup(t);
  const plan=path.join(dir,'plan.json');
  const call=(action,...args)=>reviewCommand(plan,action,args);
  const {signature}=ok('next').next;
  const item={id:'design',provider:'studio',maxAttempts:1,maxCost:15};
  const limits=(name,tasks,cap=15)=>'limits='+write(name,JSON.stringify({unit:'點',cap,tasks}));
  call('init','--scoped','board','trial','final');
  const board=['board','plan='+plan,'sample=design'];
  assert.throws(()=>call('submit',...board),/limits/);
  assert.throws(()=>call('submit',...board,limits('bad',[{...item,id:'asset'}])),/不一致/);
  assert.throws(()=>call('submit',...board,limits('bad',[item,item])),/重複/);
  const send=(...args)=>call('submit',...args).current.version;
  const approve=(stage,v,...keys)=>call('approve',stage,v,'同意本版',...keys,'limits');
  approve('board',send(...board,limits('first',[{...item,signature:'0'.repeat(64)}])),'plan');
  const start=['start','design',signature,'--provider','studio'];
  assert.match(rejects(...start),/指紋/);
  approve('board',send(...board,limits('first',[{...item,signature}])),'plan');
  assert.match(rejects('start','design',signature,'--provider','else'),/供應商/);
  assert.match(rejects(...start,'extra'),/多餘/);
  assert.equal(call('status').spending.length,0);
  const {attemptId}=ok(...start);
  assert.equal(ok('status').userReview.available,0);
  assert.match(rejects(...start,'--state-dir',path.join(dir,'other')),/尚未放行/);
  const file=write('test.png',png);
  ok('finish','design',file,'--attempt',attemptId);
  for(let i=0;i<2;i++)call('settle',attemptId,'11','收據');
  assert.throws(()=>call('settle',attemptId,'10','重報'),/不符/);
  assert.equal(call('status').spending.length,1);
  assert.match(rejects(...start,'--state-dir',path.join(dir,'other')),/尚未放行/);
  const trial=['trial','doc='+file];
  assert.throws(()=>send(...trial),/limits/);
  const asset={...item,id:'asset'};
  approve('trial',send(...trial,limits('batch',[asset],25)),'doc');
  assert.equal(ok('next').next,null);
  const v=send(...trial,limits('batch',[asset],26));
  call('approve','trial',v,'僅認可樣片','doc');
  assert.equal(ok('next').next,null);
  approve('trial',v);
  const next=ok('next').next;
  assert.equal(next.id,'asset');
  assert.match(rejects(...start,'--state-dir',path.join(dir,'other')),/尚未放行/);
  const second=ok('start','asset',next.signature,'--provider','studio');
  call('reopen','trial',v,'停止批量');
  ok('submitted','asset','existing','--attempt',second.attemptId);
  call('settle',second.attemptId,'15','第二張收據');
  assert.equal(ok('status').userReview.used,26);
  assert.equal(call('status').spending.length,2);
});
