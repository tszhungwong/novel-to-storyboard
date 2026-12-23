import { examples as exampleRoot } from './fixtures/seed.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sharedDir = path.join(root, 'plugin/shared');
const cli = path.join(sharedDir, 'scripts/build_storyboard.mjs');
const hook = path.join(root, 'plugin/hooks/check-storyboard.cjs');
const fixture = path.join(exampleRoot, 'multi-scene');
const bible = 'shared/bible.json';
const source = (id) => `episodes/${id}/source/${id}.json`;
const output = (id, name) => `episodes/${id}/out/${name}`;
const workbench = 'shared/out/workbench.html';
const readWorkbench = (html) => JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(html)[1]);

function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'chapter-layout-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const absolute = (name) => path.join(cwd, name);
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(absolute(name)), { recursive: true });
    fs.writeFileSync(absolute(name), value);
  };
  write(bible, fs.readFileSync(path.join(fixture, 'bible.json')));
  for (const id of ['EP01', 'EP02']) write(source(id), fs.readFileSync(path.join(fixture, id + '.json')));
  const run = (file, args, input) => {
    const result = spawnSync(process.execPath, [file, ...args], { cwd, input, encoding: 'utf8' });
    assert.ifError(result.error);
    return { status: result.status, text: result.stdout + result.stderr };
  };
  return { write, absolute, cwd, run, build: (...args) => run(cli, [bible, ...args]),
    read: (name) => fs.readFileSync(absolute(name), 'utf8'), exists: (name) => fs.existsSync(absolute(name)) };
}

test('新專案初始化為全能參考，製作清單沿用預設並接受逐鏡指定首尾幀', (t) => {
  const p = project(t);
  const dir = '新專案';
  const storyboard = path.join(dir, 'storyboard');
  const shared = path.join(storyboard, bible);
  const init = p.run(cli, ['--init', dir]);
  assert.equal(init.status, 0, init.text);
  const initial = JSON.parse(p.read(shared));
  assert.equal(initial.project.video_mode, 't2v');

  const settings = JSON.parse(p.read(bible));
  delete settings.project.video_mode;
  Object.assign(settings.project, initial.project);
  p.write(shared, JSON.stringify(settings));
  const episode = JSON.parse(p.read(source('EP01')));
  const cells = { 'S01-A': 5, 'S01-B': 2, 'S02-A': 1, 'S02-B': 3, 'S02-C': 7, 'S03-A': 1 };
  for (const setup of episode.setups) setup.grid_cell = cells[setup.id];
  const [ordinary, locked] = episode.shots;
  locked.video_inputs = { mode: 'first_last', first: { use: '固定起點' }, last: { use: '固定收尾構圖' } };
  const episodeFile = path.join(storyboard, source('EP01'));
  p.write(episodeFile, JSON.stringify(episode));
  const missing = p.run(cli, [shared, episodeFile]);
  assert.equal(missing.status, 1, missing.text);
  assert.match(missing.text, /影片導演方案/u);
  assert.equal(p.exists(path.join(storyboard, output('EP01', 'EP01-storyboard.md'))), false);
  p.write(path.join(path.dirname(shared), initial.project.director_plan),
    '# 四點十分｜影片導演方案\n跟著林以安進鐘錶行，以櫃台銅鈴和滴答聲銜接回憶。');
  p.write(path.join(path.dirname(episodeFile), 'EP01-director-treatment.md'),
    '# EP01 導演闡述\n先跟著以安聽錶，直到外公替她戴上放大鏡才看見錶冠。');
  p.write(path.join(path.dirname(episodeFile), 'EP01-performance.md'),
    '# EP01 表演稿\n銅鈴一響，以安停在門邊。手掌收住舊錶，才抬眼看外公。');
  const result = p.run(cli, [shared, episodeFile]);
  assert.equal(result.status, 0, result.text);
  const page = p.read(path.join(storyboard, workbench));
  const current = readWorkbench(page).episodes[0];
  assert.equal(current.fullGroups, false);
  assert.equal(current.shots[0].direction.cell, cells[ordinary.setup]);
  assert.match(page, /id="inspector"/);
  assert.match(page, /id="merged"/);
  const plan = JSON.parse(p.read(path.join(storyboard, output('EP01', 'production/EP01.json'))));
  const clip = plan.tasks.find((task) => task.id === ordinary.id + ':video');
  assert.equal(clip.kind, 'video_t2v');
  assert.ok(clip.inputs.length > 0);
  assert.ok(clip.inputs.every(({ role }) => role === 'reference'));
  const anchored = plan.tasks.find((task) => task.id === locked.id + ':video');
  assert.deepEqual(anchored.inputs.map(({ role }) => role), ['first_frame', 'last_frame']);

  settings.project.video_mode = 'text';
  const saved = JSON.stringify(settings);
  p.write(shared, saved);
  const again = p.run(cli, ['--init', dir]);
  assert.equal(again.status, 0, again.text);
  assert.equal(p.read(shared), saved);
});

test('初始化辨認舊平面設定，省略影片模式的原專案仍用圖生影片', (t) => {
  const p = project(t);
  const dir = '既有專案';
  const shared = path.join(dir, 'storyboard', 'bible.json');
  const episode = path.join(dir, 'storyboard', 'EP01.json');
  const examples = exampleRoot;
  const old = JSON.parse(fs.readFileSync(path.join(examples, 'bible.json'), 'utf8'));
  delete old.project.video_mode;
  const saved = JSON.stringify(old);
  p.write(shared, saved);
  p.write(episode, fs.readFileSync(path.join(examples, 'EP01.json')));
  const init = p.run(cli, ['--init', dir]);
  assert.equal(init.status, 0, init.text);
  assert.equal(p.read(shared), saved);
  assert.equal(p.exists(path.join(dir, 'storyboard', bible)), false);

  const result = p.run(cli, [shared, episode, '--production-plan', 'plan.json']);
  assert.equal(result.status, 0, result.text);
  const clip = JSON.parse(p.read('plan.json')).tasks.find((task) => task.id === 'EP01-002:video');
  assert.equal(clip.kind, 'video_i2v');
  assert.equal(clip.inputs[0].role, 'first_frame');
});

test('分集建置分開匯出並保留共用 CSV，工具快照和正式製作清單跟著各集', (t) => {
  const p = project(t);
  const initial = p.build(source('EP01'), '--workbench');
  assert.equal(initial.status, 0, initial.text);
  assert.match(p.read(output('EP01', 'EP01-storyboard.md')), /\.\.\/\.\.\/\.\.\/shared\/bible\.json/u);
  assert.equal(p.exists(workbench), true);
  assert.equal(p.exists('shared/out/assets.csv'), false);
  assert.equal(p.exists(output('EP01', 'EP01-workbench.html')), false);
  const shared = p.build();
  assert.equal(shared.status, 0, shared.text);
  const table = 'shared/out/assets.csv';
  const tracked = p.read(table).replace(/,""\r\n$/u, ',"approved shared asset"\r\n');
  assert.match(tracked, /approved shared asset/u);
  p.write(table, tracked);
  const settings = p.read('shared/out/settings.md');

  p.write('episodes/EP01/source/EP01-workbench.json', '{}');
  p.write('episodes/EP01/source/EP01-performance.md', '# EP01 表演稿\n獨立表演稿。\n');
  const first = p.build(source('EP01'));
  assert.equal(first.status, 0, first.text);
  const guide = p.read(output('EP01', 'EP01-storyboard.md'));
  assert.match(guide, /\.\.\/\.\.\/\.\.\/shared\/out\/assets\.csv/u);
  const html = p.read(workbench);
  assert.match(html, /\.\.\/\.\.\/episodes\/EP01\/source\/EP01-performance\.md/u);
  assert.equal(p.exists(output('EP01', 'assets.csv')), false);
  assert.equal(JSON.parse(p.read(output('EP01', 'production/EP01.json'))).episode, 'EP01');

  const secondSource = JSON.parse(p.read(source('EP02')));
  secondSource.tool_profile = {};
  p.write(source('EP02'), JSON.stringify(secondSource));
  const second = p.build(source('EP02'));
  assert.equal(second.status, 0, second.text);
  assert.equal(JSON.parse(p.read(output('EP02', 'production/EP02.json'))).episode, 'EP02');
  assert.ok(p.exists(output('EP02', 'EP02-settings.md')));
  assert.ok(p.exists(output('EP02', 'EP02-tool-assets.csv')));
  assert.equal(p.exists(output('EP02', 'EP02-workbench.html')), false);
  const updated = readWorkbench(p.read(workbench));
  assert.deepEqual(updated.episodes.map(({ episode }) => episode), ['EP01', 'EP02']);
  assert.deepEqual(updated.episodes[0], readWorkbench(html).episodes[0]);
  assert.ok(updated.episodes[1].exports.every(({ url }) => url.startsWith('../../episodes/EP02/out/')));
  assert.equal(p.read(table), tracked);
  assert.equal(p.read('shared/out/settings.md'), settings);

  const draft = p.build(source('EP01'), '--partial');
  assert.equal(draft.status, 0, draft.text);
  assert.ok(p.exists(output('EP01', 'drafts/EP01/EP01-storyboard.md')));
  assert.equal(p.exists(output('EP01', 'drafts/EP01/production')), false);
});

test('匯入只有舊附件清單的集數，缺片或送件記錄有損時不能沿用採用狀態', t => {
  const p = project(t);
  // 接手封存專案只有文字清單，驗收與片檔皆未交付，送件資料也缺少必要欄位。
  const dir = 'episodes/EP01/source/';
  p.write(dir + 'submission.json', '{}');
  const take = { id: 'archive', label: '封存版', status: '已採用',
    clip: 'missing.mp4', audit: 'missing.json', submission: 'submission.json' };
  p.write(dir + 'EP01-workbench.json', JSON.stringify({ shots: { 'EP01-001': { takes: [take] } } }));
  const built = p.build(source('EP01'), '--workbench');
  assert.equal(built.status, 0, built.text);
  assert.match(built.text, /無法載入此試片的送件紀錄/);
  assert.match(built.text, /聲畫驗收還不能支持採用/);
  const record = readWorkbench(p.read(workbench)).episodes.find(e => e.episode === 'EP01').shots[0].takes[0];
  assert.equal(record.status, '試片');
  assert.deepEqual(record.missing, ['影片', '聲畫驗收單', '送件紀錄']);
  assert.equal(record.clip, null);
  assert.equal(record.audit, null);
  assert.equal(record.submission, undefined);
  assert.equal(p.exists(dir + take.clip), false);
});

test('批次建置核對當集附件，延後到最後一集才刷新全劇工作台', t => {
  const p = project(t);
  p.write(source('EP03'), p.read(source('EP01')).replaceAll('EP01', 'EP03'));
  assert.equal(p.build('--workbench-only').status, 0);
  const before = p.read(workbench);
  const manifest = id => source(id).replace('.json', '-workbench.json');
  p.write(manifest('EP01'), JSON.stringify({ openShot: 'absent' }));
  const blocked = p.build(source('EP01'), '--defer-workbench');
  assert.equal(blocked.status, 1, blocked.text);
  assert.match(blocked.text, /工作台找不到鏡號 absent/);
  assert.equal(p.read(workbench), before);
  for (const id of ['EP01', 'EP02', 'EP03']) {
    p.write(manifest(id), JSON.stringify({ shots: { [id + '-001']: { title: id + ' 修訂' } } }));
    const isLast = id === 'EP03';
    const built = p.build(source(id), isLast ? '--workbench' : '--defer-workbench');
    assert.equal(built.status, 0, built.text);
    for (const file of [id + '-storyboard.md', id + '-shots.csv', 'production/' + id + '.json']) {
      assert.ok(p.exists(output(id, file)), file);
    }
    if (!isLast) assert.equal(p.read(workbench), before);
  }
  const page = readWorkbench(p.read(workbench));
  assert.deepEqual(page.episodes.map(e => e.shots[0].title), ['EP01 修訂', 'EP02 修訂', 'EP03 修訂']);
});

test('全劇工作台可獨立重建、共用資產只列一次，並移除失效集數', (t) => {
  const p = project(t);
  const built = p.build('--workbench-only');
  assert.equal(built.status, 0, built.text);
  assert.equal(p.exists(output('EP01', 'EP01-storyboard.md')), false);
  assert.equal(p.exists(output('EP02', 'EP02-storyboard.md')), false);
  assert.equal(p.exists('shared/out/assets.csv'), false);
  const initial = readWorkbench(p.read(workbench));
  assert.deepEqual(initial.episodes.map(({ episode }) => episode), ['EP01', 'EP02']);
  assert.ok(initial.sharedAssets.length > 0);
  assert.ok(initial.sharedAssets.every(variants => variants.length === 1));
  for (const entry of initial.episodes) {
    const standalone = p.build(source(entry.episode), '--workbench-data', p.absolute('shared/out'));
    assert.equal(standalone.status, 0, standalone.text.slice(-500));
    const library = JSON.parse(standalone.text).library;
    const common = library.filter(item => item.stage === 'asset' && item.id.startsWith('asset:'));
    const sharedHere = initial.sharedAssets.flat().filter(variant => variant.episodes.includes(entry.episode));
    assert.deepEqual(sharedHere.map(variant => variant.item.id).sort(), common.map(item => item.id).sort());
    assert.deepEqual(entry.library.map(item => item.id), library.filter(item => !common.includes(item)).map(item => item.id));
  }

  const asset = initial.sharedAssets[0][0].item.id;
  p.write('shared/assets/sheet.png', Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=', 'base64'));
  p.write('shared/workbench.json', JSON.stringify({ assets: { [asset]: 'assets/sheet.png' } }));
  const existing = JSON.parse(p.read(source('EP02')));
  existing.tool_profile = { prompt_langs: ['en', 'zh'] };
  p.write(source('EP02'), JSON.stringify(existing));
  const withBinding = p.build('--workbench-only');
  assert.equal(withBinding.status, 0, withBinding.text);
  const bound = readWorkbench(p.read(workbench));
  const versions = bound.sharedAssets.find((variants) => variants[0].item.id === asset);
  assert.deepEqual(versions.map(({ episodes }) => episodes), [['EP01'], ['EP02']]);
  assert.ok(versions.every(({ item }) => item.image === '../assets/sheet.png'));

  existing.shots[0].duration = -1;
  p.write(source('EP02'), JSON.stringify(existing));
  const invalid = p.build('--workbench-only');
  assert.equal(invalid.status, 0, invalid.text);
  assert.match(invalid.text, /EP02-001.*duration/u);
  assert.deepEqual(readWorkbench(p.read(workbench)).unavailable.map(({ episode }) => episode), ['EP02']);
  const normalBuild = p.build(source('EP01'));
  assert.equal(normalBuild.status, 0, normalBuild.text);
  assert.match(normalBuild.text, /\[警告\] EP02 工作台：工作台未載入此集。/u);
  assert.equal(p.exists(output('EP01', 'EP01-storyboard.md')), true);
  assert.deepEqual(readWorkbench(p.read(workbench)).unavailable.map(({ episode }) => episode), ['EP02']);
  fs.unlinkSync(p.absolute(source('EP02')));
  assert.equal(p.build('--workbench-only').status, 0);
  const remaining = readWorkbench(p.read(workbench));
  assert.deepEqual(remaining.episodes.map(({ episode }) => episode), ['EP01']);
  assert.deepEqual(remaining.unavailable, []);
  assert.ok(remaining.sharedAssets.every((variants) => variants[0].episodes.join() === 'EP01'));
});

test('共用設定 hook 跨集檢查，工作台及分集來源從新路徑找到共用設定', (t) => {
  const p = project(t);
  function edit(file) {
    const input = JSON.stringify({ cwd: p.cwd, tool_input: { file_path: file } });
    const result = p.run(hook, [], input);
    assert.equal(result.status, 0, result.text);
    return JSON.parse(result.text).hookSpecificOutput.additionalContext;
  }
  p.write('episodes/EP01/source/EP01-workbench.json', JSON.stringify({ openShot: 'absent' }));
  assert.match(edit('episodes/EP01/source/EP01-workbench.json'), /工作台找不到鏡號 absent/u);

  for (const id of ['EP01', 'EP02']) {
    const broken = JSON.parse(p.read(source(id)));
    broken.shots[0].duration = -1;
    p.write(source(id), JSON.stringify(broken));
  }
  assert.match(edit(source('EP02')), /EP02-001.*duration/u);
  const both = edit(bible);
  assert.match(both, /EP01-001.*duration/u);
  assert.match(both, /EP02-001.*duration/u);
  assert.equal(p.exists('shared/out'), false);
  assert.equal(p.exists('episodes/EP01/out'), false);
  assert.equal(p.exists('episodes/EP02/out'), false);
});

test('季集與拆集名稱在建置、工作台及自動檢查一致', (t) => {
  const p = project(t);
  const ids = ['S1E01', 'EP01-2'];
  for (const id of ids) {
    const episode = JSON.parse(p.read(source('EP01')).replaceAll('EP01', id));
    delete episode.episode;
    p.write(source(id), JSON.stringify(episode));
    const run = p.build(source(id), '--check-only');
    assert.equal(run.status, 0, run.text);
    assert.ok(run.text.includes('照檔名用 ' + id));
  }
  const built = p.build('--workbench-only');
  assert.equal(built.status, 0, built.text);
  const data = readWorkbench(p.read(workbench));
  for (const id of ids) assert.ok(data.episodes.some(e => e.episode === id), id);
  function edit(file) {
    return p.run(hook, [], JSON.stringify({ cwd: p.cwd, tool_input: { file_path: file } })).text;
  }
  for (const id of ids) {
    const episode = JSON.parse(p.read(source(id)));
    episode.shots[0].duration = -1;
    p.write(source(id), JSON.stringify(episode));
    assert.match(edit(source(id)), new RegExp(id + '-001.*duration'));
    const sidecar = source(id).replace('.json', '-production.json');
    p.write(sidecar, '{');
    assert.equal(edit(sidecar), '');
  }
  const all = edit(bible);
  for (const id of ids) assert.match(all, new RegExp(id + '-001.*duration'));
  assert.equal(p.build('--workbench-only').status, 0);
  assert.deepEqual(readWorkbench(p.read(workbench)).unavailable.map(e => e.episode).sort(), ids.sort());
  const wrongSeason = JSON.parse(p.read(source('EP01')).replaceAll('EP01', 'S2E01'));
  p.write(source('S1E01'), JSON.stringify(wrongSeason));
  assert.match(p.build(source('S1E01'), '--check-only').text, /S2E01，檔名卻是 S1E01/);
  const chineseShots = p.read(source('EP01')).replaceAll('EP01-', '第2集-');
  p.write('draft.json', chineseShots);
  const mismatch = p.build('draft.json', '--check-only');
  assert.equal(mismatch.status, 1, mismatch.text);
  assert.match(mismatch.text, /鏡號卻全是 第2集- 開頭/);
});

test('分鏡複製到不同集資料夾時停止匯出', (t) => {
  const p = project(t);
  const wrong = 'episodes/EP02/source/EP01.json';
  p.write(wrong, p.read(source('EP01')));
  const invalid = p.build(wrong);
  assert.equal(invalid.status, 1, invalid.text);
  assert.match(invalid.text, /分集資料夾：episode 是 EP01.*目前資料夾是 EP02/u);
  assert.equal(p.exists('episodes/EP02/out'), false);
});

test('共用設定缺件提示先建再匯出，保留原始設定連結且不代寫素材表', t=>{
  const p=project(t), check=/共用設定表或資產表尚未備妥/;
  const build=()=>{
    const run=p.build(source('EP01'),'--workbench');
    assert.equal(run.status,0,run.text);
    return run;
  };
  assert.match(build().text,check);
  assert.equal(p.exists('shared/out/assets.csv'),false);
  assert.match(p.read(output('EP01','EP01-storyboard.md')),/shared\/bible\.json/);
  const shared=p.build();
  assert.equal(shared.status,0,shared.text);
  assert.doesNotMatch(build().text,check);
  const review=()=>JSON.parse(p.build(source('EP01'),'--merge-review').text).issues.some(x=>check.test(x.msg));
  assert.equal(review(),false);
  p.write('shared/out/settings.md','');
  assert.equal(review(),true);
  assert.match(build().text,check);
  assert.match(p.read(output('EP01','EP01-storyboard.md')),/shared\/bible\.json/);
  assert.equal(p.read('shared/out/settings.md'),'');
  assert.doesNotMatch(p.build(source('EP02'),'--workbench').text,check);
});
