import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const example = name => read(path.join(skill, 'examples', name));

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-grid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = example('bible.json'), episode = example('EP01.json');
  const views = ['入口朝櫃台', '櫃台朝入口', '櫃台側面', '貨架端', '入口側面', '冷櫃側面', '走道高角', '門檻低角', '找零盤近景'];
  bible.scenes[0].grid_views = views;
  episode.setups.forEach((camera, i) => { camera.grid_cell = [6, 9, 6][i]; });
  function build() {
    for (const [file, data] of [['bible.json', bible], ['EP01.json', episode]]) fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
    const result = spawnSync(process.execPath, [path.join(skill, 'scripts/build_storyboard.mjs'), 'bible.json', 'EP01.json',
      '--production-plan', 'plan.json'], { cwd: dir, encoding: 'utf8' });
    return { status: result.status, text: result.stdout + result.stderr };
  }
  return { dir, bible, episode, build };
}

test('registered scene grid uses one master and stable cells across shot lists, with no floorplan side effects', t => {
  const p = project(t);
  p.bible.scenes[0].floorplan = { landmarks: [] };
  p.episode.shots[0].blocking_plan = { attach: true };
  const build = p.build();
  assert.equal(build.status, 0, build.text);
  const plan = read(path.join(p.dir, 'plan.json'));
  const sceneGrid = plan.tasks.find(task => task.id === 'asset:S01 場景九宮格');
  assert.equal(sceneGrid.kind, 'image_edit');
  assert.deepEqual(sceneGrid.inputs, [{ role: 'source', taskId: 'asset:S01 場景定稿圖' }]);
  assert.match(sceneGrid.prompts.zh, /圖1（S01 場景定稿圖）/);
  assert.match(sceneGrid.prompts.zh, /6\. 冷櫃側面/);
  assert.equal((sceneGrid.prompts.zh.match(/^\d\./gm) || []).length, 9);
  const plate = plan.tasks.find(task => task.id === 'asset:S01-A 機位背景圖');
  assert.equal(plate.kind, 'crop_grid_cell');
  assert.equal(plate.cell, 6);
  assert.deepEqual(plate.inputs, [{ role: 'grid', taskId: sceneGrid.id }]);
  assert.deepEqual(plate.prompts, {});
  assert.ok(plan.tasks.some(task => task.inputs.some(input => input.taskId === plate.id)));
  assert.doesNotMatch(JSON.stringify(plan), /走位平面圖|場景平面圖/);
  assert.ok(!fs.readdirSync(path.join(p.dir, 'out')).some(name => name.endsWith('.png')));
  p.episode.setups.reverse();
  assert.equal(p.build().status, 0);
  assert.deepEqual(read(path.join(p.dir, 'plan.json')).tasks.find(task => task.id === sceneGrid.id), sceneGrid);
  p.episode.shots[0].refs = ['S01 場景平面圖'];
  const oldRef = p.build();
  assert.notEqual(oldRef.status, 0); assert.match(oldRef.text, /舊分鏡引用已停用的/);
});

test('bad cell or incomplete grid stops export and preserves the last accepted board', t => {
  const p = project(t);
  assert.equal(p.build().status, 0);
  const board = path.join(p.dir, 'out/EP01-storyboard.md'), saved = fs.readFileSync(board);
  p.episode.setups[0].grid_cell = 10;
  let check = p.build();
  assert.notEqual(check.status, 0); assert.match(check.text, /grid_cell/);
  assert.deepEqual(fs.readFileSync(board), saved);
  p.episode.setups[0].grid_cell = 1;
  p.bible.scenes[0].grid_views.pop();
  check = p.build();
  assert.notEqual(check.status, 0); assert.match(check.text, /grid_views/);
  assert.deepEqual(fs.readFileSync(board), saved);
});
