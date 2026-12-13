import { examples as exampleRoot } from './fixtures/seed.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { sceneGridPng } from '../plugin/skills/novel-to-storyboard/scripts/scene_grid.mjs';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const example = name => read(path.join(exampleRoot, name));
const sceneGridId = 'asset:S01 場景九宮格';
const sceneMasterId = 'asset:S01 場景定稿圖';
const sceneLayoutId = 'asset:S01 場景俯視參考圖';
const viewId = n => 'asset:S01 場景機位 ' + n;

function colorPlate(file, red) {
  fs.writeFileSync(file, sceneGridPng(Buffer.from(Array(16).fill([red, 45, 90]).flat()), 4, 4));
  return file;
}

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

test('scene layout exports independent fixed-landmark views and preserves direct camera references', t => {
  const p = project(t);
  colorPlate(path.join(p.dir, 'layout.png'), 23);
  colorPlate(path.join(p.dir, 'view6.png'), 44);
  p.bible.scenes[0].space = '收銀臺緊靠東牆，出口在南側。';
  p.bible.scenes[0].grid_layout = { file: 'layout.png', guides: { 6: 'view6.png' } };
  const result = p.build();
  assert.equal(result.status, 0, result.text);
  const plan = read(path.join(p.dir, 'plan.json'));
  const get = id => plan.tasks.find(task => task.id === id);
  assert.equal(get(sceneLayoutId).sourceFile, 'layout.png');
  assert.equal(get(sceneGridId).kind, 'compose_scene_grid');
  assert.deepEqual(get(sceneGridId).inputs.map(input => input.taskId), Array.from({ length: 9 }, (_, i) => viewId(i + 1)));
  assert.deepEqual(get(viewId(6)).inputs.map(input => input.taskId), [sceneMasterId, sceneLayoutId, 'asset:S01 第 6 格取景參考圖']);
  assert.match(get(viewId(6)).prompts.zh, /收銀臺緊靠東牆/);
  assert.match(get(viewId(6)).prompts.zh, /冷櫃側面/);
  assert.deepEqual(get(viewId(2)).inputs.map(input => input.taskId), [sceneMasterId, sceneLayoutId]);
  assert.equal(plan.assetAliases['asset:S01-A 機位背景圖'], viewId(6));
  assert.ok(plan.tasks.some(task => task.shotId && task.inputs.some(input => input.taskId === viewId(6))));
  assert.ok(!plan.tasks.some(task => task.kind === 'crop_grid_cell'));
  p.bible.scenes[0].grid_layout.guides[6] = 'missing.png';
  const invalid = p.build();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.text, /grid_layout\.guides\.6/);
});

test('independent scene views reject incomplete camera data and invalid model inputs', t => {
  const p = project(t);
  const scene = p.bible.scenes[0];
  const views = scene.grid_views;
  colorPlate(path.join(p.dir, 'layout.png'), 23);
  scene.grid_layout = { file: 'layout.png' };
  function rejects(pattern) {
    const result = p.build();
    assert.notEqual(result.status, 0);
    assert.match(result.text, pattern);
  }
  delete scene.grid_views;
  rejects(/逐機位生成須提供九格/);
  scene.grid_views = views;
  scene.grid_layout.guides = { 10: 'layout.png' };
  rejects(/取景參考須用/);
  delete scene.grid_layout.guides;
  scene.grid_layout.blockout = 'missing.json';
  rejects(/grid_layout\.blockout/);
  delete scene.grid_layout.blockout;
  delete p.episode.setups[0].grid_cell;
  rejects(/機位須指向場景的第 1 至 9 格/);
});

test('scene grid requires each reviewed plate and composes it in numerical order', t => {
  const p = project(t);
  const layout = colorPlate(path.join(p.dir, 'layout.png'), 3);
  const master = colorPlate(path.join(p.dir, 'master.png'), 4);
  p.bible.scenes[0].grid_layout = { file: 'layout.png' };
  const built = p.build();
  assert.equal(built.status, 0, built.text);
  function run(...args) {
    return spawnSync(process.execPath, [path.join(skill, 'scripts/run_production.mjs'), 'plan.json', ...args, '--goal', 'scene-assets'],
      { cwd: p.dir, encoding: 'utf8' });
  }
  function ok(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const status = id => ok('status').tasks.find(task => task.id === id);
  ok('bind', sceneMasterId, master);
  ok('bind', sceneLayoutId, layout);
  for (let n = 1; n <= 9; n++) {
    const plate = colorPlate(path.join(p.dir, 'plate-' + n + '.png'), n * 24);
    const candidate = ok('bind', viewId(n), plate);
    assert.equal(candidate.status, 'needs_scene_view_review');
    assert.equal(status(sceneGridId).status, 'waiting');
    if (n === 1) {
      const rejected = ok('review-scene-view', viewId(n), candidate.sceneReviewSignature, 'reject', '取景偏差');
      assert.equal(rejected.status, 'rejected_scene_view');
      assert.notEqual(run('review-scene-view', viewId(n), 'stale', 'accept', '已核對').status, 0);
    }
    ok('review-scene-view', viewId(n), candidate.sceneReviewSignature, 'accept', '已核對地標位置與遮擋');
  }
  const ready = status(sceneGridId);
  assert.equal(ready.status, 'ready');
  assert.notEqual(run('bind', sceneGridId, master).status, 0);
  const completed = ok('compose-scene-grid', sceneGridId, ready.signature);
  assert.equal(completed.status, 'done');
  const png = fs.readFileSync(completed.file);
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.equal(width % 3, 0);
  assert.equal(height % 3, 0);
  const raw = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  for (let n = 0; n < 9; n++) {
    const x = Math.floor(width * (n % 3 + 0.5) / 3);
    const y = Math.floor(height * (Math.floor(n / 3) + 0.5) / 3);
    assert.deepEqual([...raw.subarray(y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)], [(n + 1) * 24, 45, 90]);
  }
  colorPlate(layout, 6);
  ok('bind', sceneLayoutId, layout);
  assert.equal(status(viewId(1)).status, 'ready');
  assert.equal(status(sceneGridId).status, 'waiting');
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

import { createHash } from 'node:crypto';
import { renderBlockout, verifyBlockout, checkObservations } from '../plugin/skills/novel-to-storyboard/scripts/scene_blockout.mjs';

function blockoutFixture(t) {
  const p = project(t);
  const layout = colorPlate(path.join(p.dir, 'plan.png'), 35);
  const file = path.join(p.dir, 'model.json');
  p.bible.scenes[0].grid_layout = { file: 'plan.png', blockout: 'model.json' };
  const model = {
    schema: 1, width: 36, height: 64, tolerance: 4,
    layoutDigest: createHash('sha256').update(fs.readFileSync(layout)).digest('hex'),
    landmarks: { front: '前牆', back: '後牆' },
    faces: [
      [[[-3, 0, 0], [3, 0, 0], [3, 0, 6], [-3, 0, 6]], [88, 90, 95], 'front'],
      [[[-1, -2, 2], [1, -2, 2], [1, -2, 4], [-1, -2, 4]], [160, 80, 55], 'back'],
    ],
    cameras: Array.from({ length: 9 }, (_, n) => ({ label: 'c' + n, eye: [n / 2, 9, 3],
      lookXY: [n / 2, 0], fov: 68, pitch: 0 })),
  };
  fs.writeFileSync(file, JSON.stringify(model));
  const manifest = renderBlockout(file, layout);
  return { ...p, file, layout, model, manifest };
}

test('one scene mesh projects nine views, resolves occlusion and rejects stale projections', t => {
  const { file, layout, model, manifest, dir } = blockoutFixture(t);
  assert.equal(manifest.views[0].points.back.xy, null);
  assert.notEqual(manifest.views[0].guideDigest, manifest.views[8].guideDigest);
  assert.equal(verifyBlockout(file, layout, '9:16').length, 9);
  assert.throws(() => verifyBlockout(file, layout, '16:9'), /畫幅/);
  const spec = { ...manifest.views[0], tolerance: model.tolerance };
  const obs = { front: [50, 50], back: null };
  checkObservations(spec, obs);
  for (const invalid of [{}, { ...obs, front: [90, 50] }, { ...obs, back: [50, 50] }, { front: [50, 50] }]) {
    assert.throws(() => checkObservations(spec, invalid));
  }
  const log = path.join(dir, 'projection.json');
  const wrong = read(log);
  wrong.views[0].points.front.xy = [0, 0];
  fs.writeFileSync(log, JSON.stringify(wrong));
  assert.throws(() => verifyBlockout(file, layout, '9:16'), /投影/);
  fs.writeFileSync(log, JSON.stringify(manifest));
  colorPlate(path.join(dir, 'view-3.png'), 66);
  assert.throws(() => verifyBlockout(file, layout, '9:16'), /取景/);
  model.cameras.pop();
  fs.writeFileSync(file, JSON.stringify(model));
  assert.throws(() => renderBlockout(file, layout), /九個/);
  colorPlate(layout, 111);
  assert.throws(() => renderBlockout(file, layout), /俯視圖/);
});

test('blockout plans use geometry as source, reject substitutions and require measured review', t => {
  const p = blockoutFixture(t);
  const result = p.build();
  assert.equal(result.status, 0, result.text);
  const plan = read(path.join(p.dir, 'plan.json'));
  const view = plan.tasks.find(t => t.id === viewId(1));
  assert.equal(view.inputs[0].role, 'source');
  assert.deepEqual(view.inputs.slice(1).map(i => i.taskId), [sceneMasterId,sceneLayoutId]);
  assert.equal(view.sceneView.blockout.guideDigest, p.manifest.views[0].guideDigest);
  function run(...args) {
    return spawnSync(process.execPath, [path.join(skill,'scripts/run_production.mjs'), 'plan.json', ...args, '--goal', 'scene-assets'],
      { cwd: p.dir, encoding: 'utf8' });
  }
  function ok(...args) {
    const r = run(...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  ok('bind', sceneMasterId, colorPlate(path.join(p.dir,'master.png'), 4));
  ok('bind', sceneLayoutId, p.layout);
  assert.notEqual(run('bind',view.inputs[0].taskId,'view-9.png').status,0);
  ok('bind',view.inputs[0].taskId,'view-1.png');
  assert.notEqual(run('bind',view.id,'view-1.png').status,0);
  const candidate = ok('bind', view.id, colorPlate(path.join(p.dir,'camera.png'), 17));
  const args = ['review-scene-view',view.id,candidate.sceneReviewSignature,'accept','核對遮擋'];
  assert.equal(ok('scene-overlay').count,1);
  assert.notEqual(run(...args).status,0);
  assert.notEqual(run(...args,JSON.stringify({ front:[80,50],back:null })).status,0);
  assert.equal(ok(...args,JSON.stringify({ front:[50,50],back:null })).status,'done');
  p.bible.scenes[0].grid_layout.guides = {};
  assert.notEqual(p.build().status,0);
});
