import { examples as exampleRoot } from './fixtures/seed.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const fixture = path.join(exampleRoot, 'stamp-counter');

function build(t, episode, edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-counter-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let input = path.join(fixture, episode + '.json');
  if (edit) {
    const data = JSON.parse(fs.readFileSync(input, 'utf8'));
    edit(data);
    input = path.join(dir, episode + '.json');
    fs.writeFileSync(input, JSON.stringify(data));
  }
  const plan = path.join(dir, 'plan.json');
  const result = spawnSync(process.execPath, [
    path.join(skill, 'scripts', 'build_storyboard.mjs'), path.join(fixture, 'bible.json'), input,
    '--out', dir, '--production-plan', plan
  ], { encoding: 'utf8' });
  if (!edit) assert.doesNotMatch(result.stdout, /頭三鏡沒有遠景或全景|補一個建立鏡頭/);
  return { status: result.status, message: result.stdout + result.stderr, output: fs.existsSync(plan)
    ? JSON.parse(fs.readFileSync(plan, 'utf8')) : null };
}

const task = (plan, id) => plan.tasks.find((entry) => entry.id === id);

test('懸章單首幀保留影片落點並排除無用背景', (t) => {
  const { status, message, output } = build(t, 'EP01');
  assert.equal(status, 0, message);
  assert.equal(output.shots[0].tailFrame, null);
  assert.match(output.shots[0].tailReason.zh, /懸停/);
  const first = task(output, 'EP01-001:first');
  assert.deepEqual(first.inputs.map(ref => ref.taskId), ['asset:P01 道具圖', 'asset:P03 道具圖']);
  assert.match(first.prompts.zh, /圖1只用於黑木柄[^。]*不沿用道具圖/);
  const clip = task(output, 'EP01-001:video');
  assert.deepEqual(clip.inputs, [{ role: 'first_frame', taskId: first.id }]);
  assert.match(clip.prompts.zh, /結束時[^。]*空白契紙上方兩厘米/);
});

test('雙幀只在尾幀掛狀態圖，影片按順序拿到兩張端點', (t) => {
  const { status, message, output } = build(t, 'EP02');
  assert.equal(status, 0, message);
  const first = task(output, 'EP02-001:first');
  const tail = task(output, 'EP02-001:tail');
  const clip = task(output, 'EP02-001:video');
  assert.doesNotMatch(first.prompts.zh, /獸爪印|已蓋章/);
  assert.deepEqual(tail.inputs.map(input => [input.role, input.taskId]), [
    ['source', first.id], ['reference', 'asset:P03 道具圖・已蓋章']
  ]);
  assert.match(tail.inputs[1].use.zh, /朱紅獸爪印/);
  assert.match(tail.prompts.zh, /圖2只用於完整朱紅獸爪印/);
  assert.deepEqual(clip.inputs, [{ role: 'first_frame', taskId: first.id }, { role: 'last_frame', taskId: tail.id }]);
});

test('偷換印章依序遮擋、易手、反打揭示並用各自的首幀來源', (t) => {
  const { status, message, output } = build(t, 'EP03');
  assert.equal(status, 0, message);
  assert.equal(output.shots.length, 3);
  const edit = task(output, 'EP03-002:first');
  assert.equal(edit.kind, 'image_edit');
  assert.deepEqual(edit.inputs[0], { role: 'source', taskId: 'EP03-001:first' });
  assert.match(edit.prompts.zh, /^以圖1編輯[^。]+保留原光向/);
  assert.match(edit.prompts.zh, /圖3只用於黃銅色/);
  const reverse = task(output, 'EP03-003:first');
  assert.equal(reverse.kind, 'image');
  assert.equal(reverse.inputs[0].taskId, 'asset:S01-B 機位背景圖');
  assert.ok(reverse.inputs.every(input => input.role === 'reference'));
  assert.match(task(output, 'EP03-001:video').prompts.zh, /印面被袖口遮住/);
  assert.match(task(output, 'EP03-002:video').prompts.zh, /放開黑木柄[^。]*捏住/);
  assert.match(task(output, 'EP03-003:video').prompts.zh, /露出四方的銅章完整輪廓/);
  assert.ok(output.shots.every(shot => shot.tailFrame === null));
});

test('拒絕從不同機位硬改反打和缺用途的參考圖設定', (t) => {
  const result = build(t, 'EP03', data => {
    data.shots[2].first_edit = { from: 'EP03-002', change: '翻到反面' };
    data.shots[2].ref_roles = { 'P02 道具圖': { ignore: '背景' } };
  });
  assert.notEqual(result.status, 0);
  assert.equal(result.output, null);
  assert.match(result.message, /first_edit 限圖生影片/);
  assert.match(result.message, /ref_roles 要以參考圖名稱為鍵/);
});
