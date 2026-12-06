import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { selectReferences } from '../skills/novel-to-storyboard/scripts/reference_selection.mjs';
import { sceneGuide, shotGuide } from '../skills/novel-to-storyboard/scripts/spatial_layout.mjs';

test('the builder numbers the adopted tail first and trims optional guides from both prompt and plan', t => {
  const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-reference-cut-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const bible = read(path.join(skill, 'examples/bible.json'));
  const episode = read(path.join(skill, 'examples/EP01.json'));
  const shot = episode.shots.find(s => s.id === 'EP01-007');
  const tail = 'EP01-004 的尾幀圖', wrist = '接筆腕部對照', style = '背景紋理細節';
  bible.project.ref_mode = '參考圖';
  shot.first_edit = {from: 'EP01-004', frame: 'tail', change: '保留右手接筆的腕部位置'};
  shot.refs = [tail, wrist, style];
  shot.ref_roles = {
    [wrist]: {optional: true, priority: 10, use: '手腕入畫點'},
    [style]: {optional: true, priority: 0, use: '遠牆紋理'},
  };
  const source = path.join(dir, 'EP01.json'), config = path.join(dir, 'bible.json'), plan = path.join(dir,'plan.json');
  fs.writeFileSync(source, JSON.stringify(episode));
  const build = () => {
    fs.writeFileSync(config, JSON.stringify(bible));
    const result = spawnSync(process.execPath, [path.join(skill, 'scripts/build_storyboard.mjs'), config, source,
      '--out', path.join(dir, 'out'), '--production-plan', plan], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return read(plan).tasks.find(task => task.id === shot.id + ':first');
  };
  const full = build();
  assert.ok(full.inputs.some(input => input.taskId === 'external:' + style));
  bible.project.ref_max = full.inputs.length - 1;
  const chosen = build();
  assert.deepEqual(chosen.inputs[0], {role: 'source', taskId: 'EP01-004:tail'});
  assert.equal(chosen.inputs.filter(input => input.taskId === 'EP01-004:tail').length, 1);
  assert.equal(chosen.inputs.length, bible.project.ref_max);
  assert.ok(chosen.inputs.some(input => input.taskId === 'external:' + wrist));
  assert.ok(!chosen.inputs.some(input => input.taskId === 'external:' + style));
  assert.match(chosen.prompts.zh, /手腕入畫點/);
  assert.doesNotMatch(chosen.prompts.zh, /背景紋理細節|遠牆紋理/);
  // A pose from another setup must not also borrow its background by default.
  delete shot.first_edit;
  shot.setup = 'S01-A';
  shot.refs = [tail];
  shot.ref_roles = {[tail]: {use: '右踝的位置', ignore: '前鏡門外的背景', inherit_framing: false}};
  fs.writeFileSync(source, JSON.stringify(episode));
  const pose = build();
  const number = pose.inputs.findIndex(input => input.taskId === 'EP01-004:tail') + 1;
  assert.ok(number > 0);
  assert.match(pose.prompts.zh, /右踝的位置/);
  assert.doesNotMatch(pose.prompts.zh, new RegExp('(?:構圖|背景)與光線參照圖' + number + '(?!\\d)'));
  delete shot.ref_roles;
  fs.writeFileSync(source, JSON.stringify(episode));
  assert.match(build().prompts.zh, new RegExp('(?:構圖|背景)與光線參照圖' + number + '(?!\\d)'));
});

test('limited handoff shot keeps the wrist and same-depth scale reference in submission order', () => {
  const entries = ['face', 'wrist', 'desk', 'style'].map(label => ({label}));
  const roles = {
    face: {optional: true, priority: 1},
    desk: {optional: true, priority: 8},
    style: {optional: true, priority: 0},
  };
  assert.deepEqual(selectReferences(entries, roles, 2).map(entry => entry.label), ['wrist', 'desk']);
  assert.deepEqual(selectReferences(entries, roles, 0).map(entry => entry.label), ['wrist']);
  assert.equal(selectReferences(entries, roles, null), entries);
});

test('a camera change preserves the same door and wall geometry', () => {
  const scene = sceneGuide({id: 'alley', floorplan: {
    landmarks: [{id: 'door', label: 'red door', at: [0.5,0.1], outline: [[0.45,0.1],[0.55,0.1]]}],
    cameras: [{id: 'street', at:[0.5,0.9], toward:[0.5,0.1]}, {id:'side', at:[0.1,0.3], toward:[0.5,0.1]}],
  }});
  const shot = camera => ({id: camera, cast:[{char:'C01-a'}], blocking_plan: {
    camera, actors:[{char:'C01-a', at:[0.5,0.15], facing:[0.5,0.1]}],
  }});
  const street = shotGuide(shot('street'), scene);
  const side = shotGuide(shot('side'), scene);
  assert.deepEqual(street.data.fixed, side.data.fixed);
  assert.deepEqual(street.data.actors, side.data.actors);
  assert.notDeepEqual(street.data.cameras, side.data.cameras);
});
