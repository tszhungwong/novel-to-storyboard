// Codex marketplace and plugin entries resolve the distributed skills and hook.
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const frontmatter = (p) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(p, 'utf8'));
  assert.ok(m, `${p} 沒有 frontmatter`);
  return Object.fromEntries(m[1].split(/\r?\n/).map((l) => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2]]));
};

test('Codex 市場版號及插件入口對應本機檔案', () => {
  const plugin = readJson('plugin/.codex-plugin/plugin.json');
  const market = readJson('.agents/plugins/marketplace.json').plugins.find(p => p.name === plugin.name);
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(market?.version, plugin.version);
  assert.equal(market.source.source, 'local');
  assert.equal(path.resolve(ROOT, market.source.path), path.join(ROOT, 'plugin'));
  assert.ok(fs.statSync(path.resolve(ROOT, 'plugin', plugin.skills)).isDirectory());
  const { hooks } = readJson(path.join('plugin', plugin.hooks));
  const [handler] = hooks.PostToolUse;
  assert.ok(new RegExp(handler.matcher).test('apply_patch'));
  assert.equal(handler.hooks[0].type, 'command');
});

test('每個技能的 name 和資料夾同名，description 不超過 1024 字', () => {
  const dir = path.join(ROOT, 'plugin', 'skills');
  const skills = fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory());
  assert.deepEqual(skills.sort(), ['develop-story','story-to-script','direct-scenes','novel-to-storyboard','produce-shots','edit-and-deliver'].sort());
  for (const s of skills) {
    const fm = frontmatter(path.join(dir, s, 'SKILL.md'));
    assert.equal(fm.name, s);
    assert.ok(fm.description && [...fm.description].length <= 1024, `${s} 的 description 有 ${[...(fm.description || '')].length} 字`);
  }
});
