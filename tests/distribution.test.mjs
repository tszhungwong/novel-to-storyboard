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

test('市場發佈目錄自足，五個入口均能離線找到創作片段，不帶整案或預期輸出', () => {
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
    assert.doesNotMatch(rel, /(^|\/)(examples|tests|fixtures|out|backups|node_modules|\.git)(\/|$)|(^|\/)(bible|series|EP\d+)\.json$|\.(csv|srt)$/i);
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
  const index = path.join(plugin, 'patterns/README.md');
  const patterns = links.get(index).filter(p => path.dirname(p) === path.dirname(index));
  assert.deepEqual(patterns.map(f => path.basename(f)).sort(),
    ['acting.md', 'delivery.md', 'effects.md', 'master-example.md', 'motion.md', 'space.md', 'story.md']);
  for (const name of ['story-to-script','script-to-treatment','script-to-performance','novel-to-storyboard','storyboard-fix']) {
    const file = path.join(plugin, 'skills', name, 'SKILL.md');
    assert.ok(links.get(file).some(f => f === index || patterns.includes(f)), name);
  }
  for (const file of patterns) {
    for (const [, json] of read(file).matchAll(/\x60{3}json\r?\n([\s\S]+?)\x60{3}/g)) JSON.parse(json);
  }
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
