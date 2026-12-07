import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const skill = path.join(root, 'skills/novel-to-storyboard');
const cli = path.join(skill, 'scripts/build_storyboard.mjs');
const hook = path.join(root, 'hooks/check-storyboard.cjs');
const fixture = path.join(skill, 'examples/multi-scene');
const bible = 'shared/bible.json';
const source = (id) => `episodes/${id}/source/${id}.json`;
const output = (id, name) => `episodes/${id}/out/${name}`;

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

test('分集建置分開匯出並保留共用 CSV，工具快照和正式製作清單跟著各集', (t) => {
  const p = project(t);
  const initial = p.build(source('EP01'), '--workbench');
  assert.equal(initial.status, 0, initial.text);
  assert.match(p.read(output('EP01', 'EP01-storyboard.md')), /\.\.\/\.\.\/\.\.\/shared\/bible\.json/u);
  assert.equal(p.exists('shared/out'), false);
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
  const html = p.read(output('EP01', 'EP01-workbench.html'));
  assert.match(html, /\.\.\/source\/EP01-performance\.md/u);
  assert.equal(p.exists(output('EP01', 'assets.csv')), false);
  assert.equal(JSON.parse(p.read(output('EP01', 'production/EP01.json'))).episode, 'EP01');

  const secondSource = JSON.parse(p.read(source('EP02')));
  secondSource.tool_profile = {};
  p.write(source('EP02'), JSON.stringify(secondSource));
  const second = p.build(source('EP02'), '--workbench');
  assert.equal(second.status, 0, second.text);
  assert.equal(JSON.parse(p.read(output('EP02', 'production/EP02.json'))).episode, 'EP02');
  assert.ok(p.exists(output('EP02', 'EP02-settings.md')));
  assert.ok(p.exists(output('EP02', 'EP02-tool-assets.csv')));
  assert.equal(p.read(output('EP01', 'EP01-workbench.html')), html);
  assert.equal(p.read(table), tracked);
  assert.equal(p.read('shared/out/settings.md'), settings);

  const draft = p.build(source('EP01'), '--partial');
  assert.equal(draft.status, 0, draft.text);
  assert.ok(p.exists(output('EP01', 'drafts/EP01/EP01-storyboard.md')));
  assert.equal(p.exists(output('EP01', 'drafts/EP01/production')), false);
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

test('分鏡複製到不同集資料夾時停止匯出', (t) => {
  const p = project(t);
  const wrong = 'episodes/EP02/source/EP01.json';
  p.write(wrong, p.read(source('EP01')));
  const invalid = p.build(wrong);
  assert.equal(invalid.status, 1, invalid.text);
  assert.match(invalid.text, /分集資料夾：episode 是 EP01.*目前資料夾是 EP02/u);
  assert.equal(p.exists('episodes/EP02/out'), false);
});
