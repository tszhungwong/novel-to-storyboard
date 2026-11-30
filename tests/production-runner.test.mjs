// Exercise the host's durable production hand-off without submitting a media job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('../skills/novel-to-storyboard/scripts/run_production.mjs', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+mQAAAAASUVORK5CYII=', 'base64');
const mp4Bytes = fs.readFileSync(fileURLToPath(new URL('./fixtures/one-frame.mp4', import.meta.url)));
const first = 'EP01-001';
const second = 'EP01-002';
const task = (id, kind, inputs = []) => ({ id, kind, inputs });
const input = (taskId, role) => ({ taskId, role });

test('編碼器尚未寫入索引時不接受為已完成影片', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const moov = mp4Bytes.indexOf(Buffer.from('moov')) - 4;
  assert.ok(moov > 8);
  rejects('bind', 'video-1', write('encoding.mp4', mp4Bytes.subarray(0, moov)), ...scope);
  assert.equal(ok('status', ...scope).complete, false);
});

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-runner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const planPath = path.join(dir, 'plan.json');
  const plan = {
    schemaVersion: 1,
    episode: 'EP01',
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
  }
  return { dir, plan, savePlan, ok, rejects, write };
}

test('已定稿的素材跳過自己的上游，送件重啟後按原任務 ID 繼續', (t) => {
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
  ok('start', step.id, step.signature, ...scope);
  assert.equal(ok('next', ...scope).next.status, 'started');
  rejects('start', step.id, step.signature, ...scope);
  ok('submitted', step.id, 'provider-job-71', ...scope);
  ok('submitted', step.id, 'provider-job-71', ...scope);
  rejects('submitted', step.id, 'different-job', ...scope);
  const resumed = ok('next', ...scope).next;
  assert.equal(resumed.status, 'submitted');
  assert.equal(resumed.job, 'provider-job-71');
  rejects('start', step.id, step.signature, ...scope);

  rejects('finish', step.id, frame, ...scope);
  assert.equal(ok('next', ...scope).next.job, 'provider-job-71');
  const clip = write('first clip.mp4', mp4Bytes);
  ok('finish', step.id, clip, ...scope);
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
  assert.equal(record.digest, createHash('sha256').update(mp4Bytes).digest('hex'));
  assert.equal(record.origin, 'generated');
});

test('相鄰兩鏡由第一段的最後一幀接到第二段，兩段皆登記後才算完成', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first + ',' + second];
  const clip1 = write('first.mp4', mp4Bytes);
  const clip2 = write('second.mp4', mp4Bytes);
  ok('bind', 'video-1', clip1, ...scope);
  const extraction = ok('next', ...scope).next;
  assert.equal(extraction.id, 'end-1');
  assert.equal(extraction.kind, 'extract_last_frame');
  assert.deepEqual(extraction.inputs.map(i => i.file), [clip1]);
  rejects('start', 'end-1', extraction.signature, ...scope);
  const end = write('last verified frame.png', png);
  ok('bind', 'end-1', end, ...scope);
  const step = ok('next', ...scope);
  assert.equal(step.complete, false);
  assert.equal(step.next.id, 'video-2');
  assert.deepEqual(step.next.inputs.map(i => i.file), [end]);
  ok('start', 'video-2', step.next.signature, ...scope);
  ok('finish', 'video-2', clip2, ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [clip1, clip2]);
});

test('素材檔案或製作配方改變時舊結果失效，執行中的任務保留供查詢', (t) => {
  const { plan, savePlan, ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  const frame = write('frame.png', png);
  ok('bind', 'frame-1', frame, ...scope);
  const job = ok('next', ...scope).next;
  ok('start', job.id, job.signature, ...scope);
  ok('submitted', job.id, 'old-job', ...scope);
  fs.appendFileSync(frame, 'changed');
  let step = ok('next', ...scope).next;
  assert.equal(step.status, 'changed_during_job');
  assert.equal(step.job, 'old-job');
  rejects('finish', job.id, write('outdated.mp4', mp4Bytes), ...scope);
  ok('failed', job.id, '原任務已確認失效', ...scope);
  ok('retry', job.id, ...scope);
  ok('bind', 'frame-1', frame, ...scope);
  step = ok('next', ...scope).next;
  assert.notEqual(step.signature, job.signature);
  rejects('start', job.id, job.signature, ...scope);
  ok('start', job.id, step.signature, ...scope);
  ok('finish', job.id, write('current.mp4', mp4Bytes), ...scope);
  assert.equal(ok('next', ...scope).complete, true);
  plan.tasks.find(row => row.id === 'video-1').prompt = '修訂後的運鏡';
  savePlan();
  const revised = ok('next', ...scope);
  assert.equal(revised.complete, false);
  assert.equal(revised.next.id, job.id);
  assert.notEqual(revised.next.signature, step.signature);
});

test('只要續接鏡頭的關鍵幀時，先要前鏡的成片，不發起該影片或其付費上游', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'frames', '--shots', second];
  const step = ok('next', ...scope).next;
  assert.equal(step.id, 'video-1');
  assert.equal(step.status, 'needs_file');
  rejects('start', step.id, step.signature, ...scope);
  ok('bind', 'video-1', write('available clip.mp4', mp4Bytes), ...scope);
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

test('同一完工回報可安全重送，已登記的檔案不會被其他 finish 換掉', (t) => {
  const { ok, rejects, write } = setup(t);
  const scope = ['--goal', 'clips', '--shots', first];
  ok('bind', 'frame-1', write('frame.png', png), ...scope);
  const step = ok('next', ...scope).next;
  ok('start', step.id, step.signature, ...scope);
  const saved = write('chosen.mp4', mp4Bytes);
  ok('finish', step.id, saved, ...scope);
  ok('finish', step.id, saved, ...scope);
  rejects('finish', step.id, write('other.mp4', mp4Bytes), ...scope);
  assert.deepEqual(ok('next', ...scope).outputs, [saved]);
});
