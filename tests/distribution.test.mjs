import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { examples } from './fixtures/seed.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(file, 'utf8');
const market = JSON.parse(read(path.join(repo, '.agents/plugins/marketplace.json')));
const entry = market.plugins.find(p => p.name === 'novel-to-storyboard');
const plugin = path.resolve(repo, entry.source.path);

function* files(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    assert.ok(!item.isSymbolicLink(), file);
    if (item.isDirectory()) yield* files(file);
    else yield file;
  }
}

test('市場發佈目錄自足，六個技能均能離線交接，不帶整案或預期輸出', () => {
  assert.equal(plugin, path.join(repo, 'plugin'));
  const links = new Map();
  const headings = new Map();
  function anchors(file) {
    if (!headings.has(file)) {
      const md = read(file).replace(/^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}\s*$/gm, '');
      const ids = new Set();
      for (const [, title] of md.matchAll(/^#{1,6} +(.+)$/gm)) {
        const base = title.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-');
        let id = base;
        for (let n = 1; ids.has(id); n++) id = base + '-' + n;
        ids.add(id);
      }
      headings.set(file, ids);
    }
    return headings.get(file);
  }
  for (const file of files(plugin)) {
    const rel = path.relative(plugin, file).split(path.sep).join('/');
    assert.doesNotMatch(rel, /(^|\/)(patterns|examples|tests|fixtures|out|backups|node_modules|\.git)(\/|$)|(^|\/)(bible|series|EP\d+)\.json$|\.(csv|srt)$/i);
    if (!file.endsWith('.md')) continue;
    const md = read(file);
    assert.doesNotMatch(md, /\bexamples[\\/]/i, rel);
    const targets = [];
    for (const [, href] of md.matchAll(/\]\(([^)\n]+)\)/g)) {
      if (/^https?:/.test(href)) continue;
      const [target, fragment] = href.split('#');
      const absolute = target ? path.resolve(path.dirname(file), decodeURIComponent(target)) : file;
      assert.ok(absolute.startsWith(plugin + path.sep) && fs.existsSync(absolute), rel + ' → ' + href);
      if (fragment && absolute.endsWith('.md')) {
        assert.ok(anchors(absolute).has(decodeURIComponent(fragment)), rel + ' → ' + href);
      }
      if (target) targets.push(absolute);
    }
    links.set(file, targets);
  }
  const skills = ['develop-story','story-to-script','direct-scenes','novel-to-storyboard','produce-shots','edit-and-deliver'];
  const installed = [...links.keys()].filter(f => path.basename(f)==='SKILL.md');
  assert.deepEqual(installed.sort(), skills.map(name => path.join(plugin,'skills',name,'SKILL.md')).sort());
  const workflow = path.join(plugin,'shared/workflow/film-workflow.md');
  const index = path.join(plugin,'README.md');
  for (const name of skills) {
    const file = path.join(plugin,'skills',name,'SKILL.md');
    assert.ok(links.get(index).includes(file), name);
    assert.ok(links.get(file).includes(workflow), name);
  }
});

test('三種單項交稿與修改可直接從責任技能取得，安裝版不留失聯規格', () => {
  const skill = name => path.join(plugin, 'skills', name, 'SKILL.md');
  const seen = new Set();
  function walk(file) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, raw] of read(file).matchAll(/\]\(([^)#\n]+)/g)) {
      if (!raw.endsWith('.md') || /^https?:/.test(raw)) continue;
      walk(path.resolve(path.dirname(file), decodeURIComponent(raw)));
    }
  }
  walk(path.join(plugin, 'README.md'));
  for (const f of files(plugin)) if (f.endsWith('.md')) assert.ok(seen.has(f), f);
  const director = read(skill('direct-scenes'));
  assert.ok(director.includes('shared/directing/director-treatment.md'));
  assert.ok(director.includes('references/performance.md'));
  for (const name of ['novel-to-storyboard', 'produce-shots', 'edit-and-deliver']) {
    assert.ok(read(skill(name)).includes('shared/workflow/revision.md'), name);
  }
});

test('故事單項委託只複製 develop-story 就能讀完整創作與修訂規格', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'story-solo-'));
  t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
  const solo = path.join(temp, 'develop-story');
  fs.cpSync(path.join(plugin, 'skills', 'develop-story'), solo, {recursive:true});
  const entry = path.join(solo, 'SKILL.md');
  const [core, handoff] = read(entry).split(/^## 接續專案時才讀\r?$/m);
  assert.ok(handoff?.includes('story-choices.md'));
  const reached = new Set();
  function visit(file) {
    if (reached.has(file)) return;
    reached.add(file);
    const text = file === entry ? core : read(file);
    for (const [, ref] of text.matchAll(/\]\(([^#)\s]+)/g)) {
      const target = path.resolve(path.dirname(file), decodeURIComponent(ref));
      assert.ok(target.startsWith(solo + path.sep), file + ' → ' + ref);
      visit(target);
    }
  }
  visit(entry);
  for (const name of ['development', 'adaptation', 'character-and-conflict', 'story-architecture', 'genre-and-experience', 'story-review']) {
    assert.ok(reached.has(path.join(solo, 'references', name + '.md')), name);
  }
  assert.deepEqual([...reached].sort(), [...files(solo)].filter(file => file.endsWith('.md')).sort());
});

test('只複製市場實際安裝的目錄，也能從專案來源建置分鏡、工作台及製作清單', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-slim-'));
  t.after(() => fs.rmSync(temp, {recursive:true,force:true}));
  const installed = path.join(temp, 'plugin');
  const source = path.join(temp, 'project');
  fs.cpSync(plugin, installed, {recursive:true});
  fs.mkdirSync(source);
  for (const f of ['bible.json','EP01.json','director-plan.md','EP01-director-treatment.md','EP01-performance.md']) {
    fs.copyFileSync(path.join(examples, f), path.join(source, f));
  }
  const script = path.join(installed, 'shared/scripts/build_storyboard.mjs');
  const r = spawnSync(process.execPath, [script, 'bible.json', 'EP01.json', '--workbench', '--production-plan', 'plan.json'], {cwd:source,encoding:'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const normalize = file => read(file).replaceAll('\r\n', '\n');
  const board = 'out/EP01-storyboard.md';
  assert.equal(normalize(path.join(source, board)), normalize(path.join(examples, board)));
  assert.ok(read(path.join(source, 'out/EP01-workbench.html')).includes('EP01-001'));
  assert.ok(JSON.parse(read(path.join(source, 'plan.json'))).tasks.length > 0);
});
