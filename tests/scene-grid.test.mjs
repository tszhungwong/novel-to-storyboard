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

test('registered crops bind the correct camera in each shot and merge segment', t => {
  const p = project(t);
  p.bible.project.tool_limits.multi_shot_reference = true;
  p.bible.project.video_ref_max = 6;
  p.bible.project.video_ref_syntax = '@圖{n}';
  const [wide, close, returnWide] = p.episode.shots.slice(1, 4);
  const plateA = 'S01-A 機位背景圖', plateB = 'S01-B 機位背景圖';
  const firstFrame = () => ({ mode: 'first_frame', first: { use: '同機位起幅' } });
  wide.setup = 'S01-A';
  close.setup = 'S01-B';
  returnWide.setup = 'S01-A';
  wide.video_inputs = { mode: 'reference' };
  close.video_inputs = firstFrame();
  close.video_beats = [{ at: 0, text: '窗光掠過信封的折角' }];
  returnWide.video_inputs = { mode: 'reference', references: [{ asset: plateA, use: '入口與牆面位置' }] };
  p.episode.merges = [{
    id: 'G01', from: wide.id, to: returnWide.id, why: '三鏡連續，跟著同一段動作切換取景',
    references: [{ file: 'room-tone.wav', use: '共用聲場' }, { asset: plateA, use: '入口方向', name: '入口側裁圖' }],
  }];

  function buildTasks() {
    const result = p.build();
    assert.equal(result.status, 0, result.text);
    const plan = read(path.join(p.dir, 'plan.json'));
    return { plan, tasks: new Map(plan.tasks.map(task => [task.id, task])) };
  }
  const idsOf = task => task.inputs.map(input => input.taskId);
  const a = 'asset:' + plateA, b = 'asset:' + plateB;
  const { plan, tasks } = buildTasks();
  assert.deepEqual(idsOf(tasks.get(wide.id + ':video')), [a]);
  assert.deepEqual(idsOf(tasks.get(returnWide.id + ':video')), [a]);
  assert.equal(tasks.get(returnWide.id + ':video').inputs[0].use.zh, '入口與牆面位置');
  assert.ok(idsOf(tasks.get(close.id + ':first')).includes(b));
  assert.deepEqual(idsOf(tasks.get(close.id + ':video')), [close.id + ':first']);
  assert.equal(tasks.get(a).cell, 6);
  assert.equal(tasks.get(b).cell, 9);
  const merge = tasks.get('G01:merged-video');
  assert.deepEqual(idsOf(merge), ['external:file:room-tone.wav', a, b]);
  const segments = merge.prompts.zh.split('\n').filter(line => /^\d+.*s \| EP01-/u.test(line));
  assert.deepEqual(segments.map(line => line.match(/本鏡背景與透視參照 (@圖\d+)/u)?.[1]), ['@圖1', '@圖2', '@圖1']);
  const template = plan.referenceTemplates[merge.id];
  assert.deepEqual(template.inputs, idsOf(merge));
  const templateSegments = template.prompts.zh.split('\n').filter(line => /^\d+.*s \| EP01-/u.test(line));
  assert.deepEqual(templateSegments.map(line => line.match(/本鏡背景與透視參照 (\{\{ref:\d+\}\})/u)?.[1]),
    ['{{ref:2}}', '{{ref:3}}', '{{ref:2}}']);

  wide.video_inputs = firstFrame();
  returnWide.video_inputs = firstFrame();
  p.bible.project.video_ref_mode = '文字';
  const allFrameMerge = buildTasks().tasks.get(merge.id);
  assert.deepEqual(idsOf(allFrameMerge), idsOf(merge));
  assert.match(allFrameMerge.prompts.zh, /EP01-002[^\n]*本鏡背景與透視參照 入口側裁圖/u);

  close.ref_roles = { [plateB]: false };
  const skipped = buildTasks().tasks.get(merge.id);
  assert.deepEqual(idsOf(skipped), idsOf(merge).slice(0, -1));
  assert.doesNotMatch(skipped.prompts.zh, /EP01-003[^\n]*本鏡背景與透視參照/u);
});
