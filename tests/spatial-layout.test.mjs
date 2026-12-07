import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { sceneGuide, shotGuide } from '../skills/novel-to-storyboard/scripts/spatial_layout.mjs';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const read = file => fs.readFileSync(file, 'utf8');
const floorplan = () => ({
  landmarks: [{ id: 'desk', label: { zh: '辦公桌', en: 'desk' }, at: [0.25, 0.25],
    outline: [[0.2, 0.3], [0.4, 0.3]] }],
  cameras: [{ id: 'west', at: [0.15, 0.8], toward: [0.6, 0.8] }],
});
const overlay = () => ({ camera: 'west', actors: [{ char: 'C01-a', at: [0.6, 0.45], facing: [0.9, 0.45] }],
  routes: [{ char: 'C01-a', via: [[0.6, 0.65], [0.8, 0.65]] }], attach: true });

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-spatial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const local = file => path.join(dir, file);
  const bible = readJSON(path.join(skill, 'examples', 'bible.json')), ep = readJSON(path.join(skill, 'examples', 'EP01.json'));
  const shot = ep.shots[1];
  bible.scenes[0].floorplan = floorplan();
  shot.blocking_plan = overlay();
  const guide = shot.id + ' 走位平面圖';
  function call(script, args) {
    const result = spawnSync(process.execPath, [path.join(skill, 'scripts', script), ...args],
      { cwd: dir, encoding: 'utf8', windowsHide: true });
    if (result.error) throw result.error;
    return { status: result.status, text: result.stdout + result.stderr };
  }
  function build(check = false) {
    fs.writeFileSync(local('bible.json'), JSON.stringify(bible));
    fs.writeFileSync(local('EP01.json'), JSON.stringify(ep));
    return call('build_storyboard.mjs', [local('bible.json'), local('EP01.json'),
      ...(check ? ['--check-only'] : ['--production-plan', local('plan.json')])]);
  }
  function run(...args) {
    const result = call('run_production.mjs', [local('plan.json'), ...args, '--goal', 'frames', '--shots', shot.id]);
    assert.equal(result.status, 0, result.text);
    return JSON.parse(result.text);
  }
  const plan = () => readJSON(local('plan.json'));
  const produce = () => { const result = build(); assert.equal(result.status, 0, result.text); return plan(); };
  return { dir, local, bible, ep, shot, guide, build, produce, run };
}

test('分集建置連到共用場景平面圖，逐鏡疊圖與清單供本集使用', t => {
  const f = fixture(t);
  const bible = f.local('shared/bible.json');
  const source = f.local('episodes/EP01/source/EP01.json');
  const out = f.local('episodes/EP01/out');
  for (const [file, data] of [[bible, f.bible], [source, f.ep]]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
  }
  for (const args of [[bible], [bible, source]]) {
    const result = spawnSync(process.execPath, [path.join(skill, 'scripts/build_storyboard.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  const board = read(path.join(out, 'EP01-storyboard.md'));
  const base = /\[S01 場景平面圖\]\(([^)]+)\)/u.exec(board)[1];
  assert.match(base, /\.\.\/\.\.\/\.\.\/shared\/out\//u);
  assert.ok(fs.existsSync(path.resolve(out, base)));
  assert.equal(fs.existsSync(path.join(out, path.basename(base))), false);
  const task = readJSON(path.join(out, 'production/EP01.json')).tasks.find(entry => entry.id === 'external:' + f.guide);
  assert.equal(path.dirname(task.sourceFile), out);
  assert.ok(fs.existsSync(task.sourceFile));
});

// Decode RGB scanlines independently of the drawing code. Fixture coordinates use a square site.
function rgbAt(file) {
  const png = fs.readFileSync(file);
  assert.deepEqual([...png.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
  const compressed = [];
  let width, height;
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('ascii', at+4, at+8);
    if (type === 'IHDR') {
      width = png.readUInt32BE(at+8); height = png.readUInt32BE(at+12);
      assert.equal(png[at+16], 8); assert.equal(png[at+17], 2);
    }
    if (type === 'IDAT') compressed.push(png.subarray(at+8, at+8+length));
    at += 12 + length;
  }
  assert.equal(width, 720); assert.equal(height, 720);
  const scan = inflateSync(Buffer.concat(compressed)), stride = 1 + width*3;
  assert.equal(scan.length, stride*height);
  return (x, y) => {
    const row = Math.round(58 + 604*y) * stride;
    assert.equal(scan[row], 0);
    const off = row + 1 + Math.round(58 + 604*x)*3;
    return [...scan.subarray(off, off+3)];
  };
}

test('CLI renders reusable base and shot PNGs, binds the exact guide, and previews its numbered role', t => {
  const f = fixture(t);
  // Keep the guide as the only image so the real runner can preview it without generating other assets.
  f.shot.ref_roles = { 'C01-a 設定圖': false, 'S01-A 機位背景圖': false, 'C01 頭像': false, 'P01 道具圖': false };
  const plan = f.produce();
  const id = 'external:' + f.guide, guide = plan.tasks.find(task => task.id === id);
  const frame = plan.tasks.find(task => task.id === f.shot.id + ':first');
  assert.equal(guide.kind, 'external');
  assert.deepEqual(frame.inputs.map(input => input.taskId), [id]);
  assert.match(frame.inputs[0].use.zh, /L1=辦公桌.*C1=west.*A1=C01-a.*R1=C01-a/);
  assert.match(frame.inputs[0].ignore.zh, /俯拍/);
  const template = plan.referenceTemplates[frame.id];
  assert.deepEqual(template.inputs, [id]); assert.match(template.prompts.zh, /\{\{ref:1\}\}只用於俯視圖/);
  const sheet = read(f.local('out/settings.md')), board = read(f.local('out/EP01-storyboard.md'));
  const baseName = /\[S01 場景平面圖\]\(([^)]+)\)/.exec(sheet)[1];
  assert.ok(board.includes('[' + f.guide + '](' + path.basename(guide.sourceFile) + ')'));
  const base = rgbAt(f.local('out/' + baseName)), shot = rgbAt(guide.sourceFile);
  const black = [39,48,55], blue = [29,69,164], teal = [0,113,105], red = [170,60,30];
  for (const image of [base, shot]) {
    assert.deepEqual(image(0.25,0.25), black); // desk marker
    assert.deepEqual(image(0.36,0.3), black); // desk outline
    assert.deepEqual(image(0.38,0.8), blue); // west camera sightline
  }
  assert.notDeepEqual(base(0.625,0.45), teal);
  assert.deepEqual(shot(0.625,0.45), teal); // facing arrow
  assert.deepEqual(shot(0.7,0.65), red); // final leg of the route
  assert.equal(f.run('next').next.id, id);
  f.run('bind', id, guide.sourceFile);
  const ready = f.run('next').next;
  assert.equal(ready.id, frame.id);
  const preview = f.run('preview-inputs', frame.id, ready.signature);
  assert.equal(preview.attachments[0].file, guide.sourceFile);
  assert.equal(preview.prompt, frame.prompts.zh);

  const bytes = fs.readFileSync(guide.sourceFile);
  assert.equal(f.produce().tasks.find(task => task.id === id).sourceFile, guide.sourceFile);
  assert.deepEqual(fs.readFileSync(guide.sourceFile), bytes);
  f.shot.blocking_plan.actors[0].at = [0.4, 0.45];
  const revised = f.produce().tasks.find(task => task.id === id);
  assert.notEqual(revised.sourceFile, guide.sourceFile);
  assert.deepEqual(rgbAt(revised.sourceFile)(0.425,0.45), teal);
  assert.deepEqual(fs.readFileSync(guide.sourceFile), bytes);
});

test('explicit video and automatic T2V resolve the guide to its file in their own numbered prompt', t => {
  const f = fixture(t);
  f.shot.video_inputs = { mode: 'reference', references: [{ asset: f.guide, use: '限定機位與走位', ignore: '標字' }] };
  let plan = f.produce(), video = plan.tasks.find(t => t.id === f.shot.id + ':video');
  assert.deepEqual(video.inputs.map(r => r.taskId), ['external:' + f.guide]);
  assert.ok(plan.referenceTemplates[video.id].prompts.zh.includes('{{ref:1}}（' + f.guide + '）只用於限定機位與走位，忽略標字'));
  delete f.shot.video_inputs;
  f.bible.project.video_mode = 't2v';
  plan = f.produce(); video = plan.tasks.find(t => t.id === f.shot.id + ':video');
  const slot = video.inputs.findIndex(r => r.taskId === 'external:' + f.guide);
  assert.ok(slot >= 0);
  assert.ok(plan.referenceTemplates[video.id].prompts.zh.includes('{{ref:' + (slot + 1) + '}}（' + f.guide + '）只用於俯視圖'));
});

test('planning-only, guide opt-out and mandatory or optional budget behavior stay distinct', t => {
  const f = fixture(t), id = 'external:' + f.guide;
  f.shot.blocking_plan.attach = false;
  const planOnly = f.produce();
  assert.ok(!planOnly.tasks.some(t => t.id === id));
  assert.ok(read(f.local('out/EP01-storyboard.md')).includes(f.guide));
  f.shot.blocking_plan.attach = true;
  f.shot.ref_roles = { [f.guide]: false };
  assert.ok(!f.produce().tasks.some(t => t.id === id));
  delete f.shot.ref_roles;
  f.bible.project.ref_max = 1;
  const excess = f.build(true);
  assert.equal(excess.status, 1); assert.match(excess.text, /加入平面圖後超過圖像 ref_max/);
  f.shot.ref_roles = { [f.guide]: { optional: true, priority: 0, use: '機位' } };
  assert.ok(!f.produce().tasks.some(t => t.id === id));
  delete f.shot.ref_roles;
  f.bible.project.ref_max = 20;
  f.bible.project.video_mode = 't2v'; f.bible.project.video_ref_max = 0;
  const vidExcess = f.build(true);
  assert.equal(vidExcess.status, 1); assert.match(vidExcess.text, /\[錯誤\].*自動影片參考圖/);
});

test('invalid geometry is reported at the responsible scene or shot without publishing a plan', t => {
  const f = fixture(t);
  f.bible.scenes[0].floorplan.landmarks[0].at = [-0.1, 0.5];
  const bad = f.build();
  assert.equal(bad.status, 1);
  assert.match(bad.text, /S01\.floorplan.*landmarks\[0\]\.at/);
  assert.match(bad.text, /EP01-002\.blocking_plan.*floorplan/);
  assert.ok(!fs.existsSync(f.local('plan.json')));
  f.bible.scenes[0].floorplan = floorplan();
  f.shot.blocking_plan.camera = 'missing';
  const unknown = f.build();
  assert.equal(unknown.status, 1); assert.match(unknown.text, /blocking_plan.*找不到場景機位 missing/);
});

test('malformed landmarks, cameras, actors, and routes identify the invalid input', () => {
  const scene = floorplan => sceneGuide({ id: 'S01', floorplan });
  const base = scene(floorplan());
  const shot = blocking_plan => shotGuide({ id: 'A', cast: [{ char: 'C01-a' }], blocking_plan }, base);
  for (const [input, error] of [
    [null, /含 landmarks/], [{ landmarks: {} }, /landmarks 請填清單/], [{ landmarks: [] }, /至少需要/],
    [{ landmarks: [null] }, /landmarks 的 id/],
    [{ landmarks: [{ id: 'desk', at: [0,0] }] }, /label/],
    [{ landmarks: [{ id: 'desk', label: '桌', at: [0,0], outline: [[0,0]] }] }, /outline/],
    [{ ...floorplan(), aspect: 0 }, /aspect/],
    [{ ...floorplan(), cameras: [{ id: 'same', at: [0,0], toward: [0,0] }] }, /起點/],
  ]) assert.throws(() => scene(input), error);
  for (const [input, error] of [
    [1, /物件/], [{ attach: 'yes' }, /attach/], [{ actors: [{ char: 'missing', at: [0,0] }] }, /cast/],
    [{ camera: [] }, /物件/], [{ routes: [{ char: 'X', via: [[0,0]] }] }, /對應/],
    [{ ...overlay(), routes: [{ char: 'C01-a', via: [] }] }, /終點/],
    [{ ...overlay(), routes: [{ char: 'C01-a', via: [[0.6,0.45]] }] }, /相鄰/],
  ]) assert.throws(() => shot(input), error);
});

test('separate reference budgets drive numbered plans, prompts, Markdown and CSV for each consumer', t => {
  const f = fixture(t);
  f.bible.project.video_mode = 't2v';
  const guideId = 'external:' + f.guide;
  const other = '獨立尺規圖', otherId = 'external:' + other;
  f.shot.refs = [other];
  f.shot.ref_roles = { 'C01-a 設定圖': false, 'S01-A 機位背景圖': false, 'P01 道具圖': false, 'C01 頭像': false,
    [other]: { use: '尺規的比例錨點', optional: true, priority: 1 } };
  for (const [imageMax, videoMax] of [[1, 2], [2, 1]]) {
    f.bible.project.ref_max = imageMax;
    f.bible.project.video_ref_max = videoMax;
    const plan = f.produce();
    const lists = {};
    for (const [stage, max] of [['first', imageMax], ['video', videoMax]]) {
      const task = plan.tasks.find(t => t.id === f.shot.id + ':' + stage);
      const ids = max === 1 ? [guideId] : [guideId, otherId];
      assert.deepEqual(task.inputs.map(i => i.taskId), ids);
      assert.deepEqual(plan.referenceTemplates[task.id].inputs, ids);
      assert.equal(task.prompts.zh.includes('尺規的比例錨點'), max === 2);
      assert.equal(plan.referenceTemplates[task.id].prompts.zh.includes('{{ref:2}}'), max === 2);
      lists[stage] = ids.map((id, i) => (i+1) + '. ' + id.slice('external:'.length)).join('；');
    }
    const section = read(f.local('out/EP01-storyboard.md')).split('### ' + f.shot.id + '\n').pop().split('\n### ')[0];
    assert.ok(section.includes('首幀製作用參考圖：' + lists.first + '\n'));
    assert.ok(section.includes('影片製作用參考圖：' + lists.video + '\n'));
    assert.ok(read(f.local('out/EP01-shots.csv')).includes('首幀：' + lists.first + '｜影片：' + lists.video));
  }

  // A deliberately explicit video list is independent even when the image limit prunes that same guide.
  f.bible.project.ref_max = 1;
  f.shot.video_inputs = { mode: 'reference', references: [{ asset: other, use: '影片用尺規' }] };
  const explicit = f.produce();
  assert.deepEqual(explicit.tasks.find(t => t.id === f.shot.id + ':first').inputs.map(r => r.taskId), [guideId]);
  assert.deepEqual(explicit.tasks.find(t => t.id === f.shot.id + ':video').inputs.map(r => r.taskId), [otherId]);
});
