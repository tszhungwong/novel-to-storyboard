import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const builder = path.join(skill, 'scripts', 'build_storyboard.mjs');
const load = (file) => JSON.parse(fs.readFileSync(path.join(exampleRoot, file), 'utf8'));
const guide = (asset) => ({ asset, use: '造型' });

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-limits-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = load('bible.json'), ep = load('EP01.json'), p = bible.project;
  const a = ep.shots[1], b = ep.shots[2];
  delete p.clip_range;
  Object.assign(p, { ref_max: 10, video_ref_max: 2, clip_lengths: [4, 6, 8] });
  p.tool_limits.multi_shot_reference = true;
  const merge = { id: 'G01', from: a.id, to: b.id, why: '沿著視線切鏡', references: [
    guide('C01-a 設定圖'), guide('S01-A 機位背景圖'),
  ] };
  const run = (plan = false) => {
    const local = (name) => path.join(dir, name);
    fs.writeFileSync(local('bible.json'), JSON.stringify(bible));
    fs.writeFileSync(local('EP01.json'), JSON.stringify(ep));
    const proc = spawnSync(process.execPath, [builder, local('bible.json'), local('EP01.json'),
      ...(plan ? ['--production-plan', local('plan.json')] : ['--check-only'])], { encoding: 'utf8' });
    return { status: proc.status, text: proc.stdout + proc.stderr,
      plan: () => JSON.parse(fs.readFileSync(local('plan.json'), 'utf8')),
      settings: () => fs.readFileSync(local(ep.tool_profile ? 'out/EP01-settings.md' : 'out/settings.md'), 'utf8') };
  };
  return { bible, p, ep, merge, a, b, run };
}

test('圖像定稿與影片加掛分開計數，合併段的首尾幀參考圖受影片上限約束', (t) => {
  const { bible, p, ep, merge, a, run } = setup(t);
  ep.merges = [merge];
  p.ref_max = 1;
  bible.props[0].states = { 缺角: '缺角的白色信封' };
  a.end = '手停在{P01:缺角}右側';
  const ok = run(true);
  assert.equal(ok.status, 0, ok.text);
  assert.match(ok.text, /這一鏡要掛 \d+ 張參考圖，超過工具上限 1 張/);
  assert.match(ok.text, /尾幀圖像編輯.*超過圖像 ref_max 1/);
  assert.match(ok.settings(), /圖像參考圖最多 1 張.*影片加掛參考圖最多 2 張/);
  assert.equal(ok.plan().tasks.find((v) => v.mergeId === 'G01').inputs.length, 2);
  p.ref_max = 10; p.video_ref_max = 1;
  merge.references = [guide(a.id + ' 的首幀圖'), guide(a.id + ' 的尾幀圖')];
  const bad = run();
  assert.notEqual(bad.status, 0);
  assert.match(bad.text, /整組參考圖 2 張超過 video_ref_max 1/);
  assert.doesNotMatch(bad.text, /超過工具上限 1 張/);
});

test('明填影片參考清單超量會拒絕；專用首尾幀不占參考名額，0 與省略有不同語義', (t) => {
  const { p, ep, a, merge, run } = setup(t);
  a.video_inputs = { mode: 'first_last', first: { use: '起點' }, last: { file: 'tail.png', use: '落點' },
    references: [guide('C01-a 設定圖')] };
  p.video_ref_max = 1;
  assert.equal(run().status, 0);
  a.video_inputs.references.push(guide('C02-a 設定圖'));
  assert.match(run().text, /video_inputs.references 要掛 2 張，超過影片 video_ref_max 1/);
  p.video_ref_max = 0;
  a.video_inputs.references = [];
  assert.equal(run().status, 0);
  ep.merges = [merge];
  assert.match(run().text, /正整數 video_ref_max/);
  delete ep.merges;
  a.video_inputs = { mode: 'reference', references: [guide('C01-a 設定圖')] };
  assert.match(run().text, /超過影片 video_ref_max 0/);
  p.ref_max = 1; delete p.video_ref_max;
  a.video_inputs.references.push(guide('S01-A 機位背景圖'));
  assert.match(run().text, /超過影片 ref_max 1/);
  p.ref_max = 0; p.video_ref_max = null;
  const old = run();
  assert.equal(old.status, 0, old.text);
  assert.match(old.text, /ref_max 要是大於 0/);
  delete p.ref_max;
  assert.equal(run().status, 0);
  for (const invalid of [-1, 1.5, false, 'none']) {
    p.video_ref_max = invalid;
    assert.match(run().text, /video_ref_max 請填非負整數/);
  }
});

test('自動參考模式依影片上限提示，即使工具使用文字名稱；本集快照不沿用別集的上限', (t) => {
  const { p, ep, a, run } = setup(t);
  p.video_mode = 't2v'; p.ref_mode = '文字'; p.video_ref_mode = '文字';
  p.video_ref_max = 1;
  const auto = run();
  assert.equal(auto.status, 0, auto.text);
  assert.match(auto.text, /自動影片參考圖 \d+ 張超過影片 video_ref_max 1/);
  assert.doesNotMatch(auto.text, /超過工具上限 1 張/);
  ep.tool_profile = { video_tool: p.video_tool, ref_max: 3, clip_lengths: [4, 6, 8], video_mode: 'i2v' };
  a.video_inputs = { mode: 'reference', references: [guide('C01-a 設定圖'), guide('S01-A 機位背景圖')] };
  assert.equal(run().status, 0);
  ep.tool_profile.video_ref_max = 1;
  assert.match(run().text, /超過影片 video_ref_max 1/);
  delete ep.tool_profile;
  const published = load('en-action/bible.json').project;
  assert.equal(published.ref_max, 10); assert.equal(published.video_ref_max, 6);
});

test('合併模式檔位、連續區間與本集工具快照獨立於逐鏡秒數', (t) => {
  const { p, ep, merge, a, run } = setup(t);
  ep.merges = [merge];
  function durations(result) {
    assert.equal(result.status, 0, result.text);
    const plan = result.plan();
    return [plan.tasks.find((v) => v.id === a.id + ':video').duration, plan.merges[0].generatedDuration];
  }
  assert.deepEqual(durations(run(true)), [4, 6]);
  p.merge_clip_lengths = [10, 8];
  const fixed = run(true);
  assert.deepEqual(durations(fixed), [4, 8]);
  assert.match(fixed.settings(), /合併生成秒數 8 \/ 10/);
  p.merge_clip_lengths = null; p.merge_clip_range = [7, 12];
  assert.deepEqual(durations(run(true)), [4, 7]);
  a.duration = 6;
  ep.shots[2].duration = 4;
  assert.deepEqual(durations(run(true)), [6, 10]);
  ep.tool_profile = { video_tool: p.video_tool, video_mode: 'i2v', ref_max: 10, clip_lengths: [4, 6, 8],
    tool_limits: { multi_shot_reference: true } };
  assert.match(run().text, /沒有可容納的 clip_range／clip_lengths/);
  ep.tool_profile.merge_clip_lengths = [12];
  assert.deepEqual(durations(run(true)), [6, 12]);
  ep.tool_profile.merge_clip_lengths = [8];
  assert.match(run().text, /沒有可容納的 merge_clip_range／merge_clip_lengths/);
});

test('合併秒數設定拒絕衝突、不完整或非正值，省略時沿用單鏡檔位', (t) => {
  const { p, ep, merge, run } = setup(t);
  ep.merges = [merge];
  for (const [range, lengths] of [[[5, 9], [8]], [[3], null], [[9, 2], null], [[0, 8], null],
    [[1, '8'], null], [null, []], [null, [0]], [null, [null]], [null, 8]]) {
    p.merge_clip_range = range; p.merge_clip_lengths = lengths;
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.text, /合併秒數只能選一種/);
  }
  p.merge_clip_range = null; p.merge_clip_lengths = null;
  const fallback = run(true);
  assert.equal(fallback.status, 0, fallback.text);
  assert.equal(fallback.plan().merges[0].generatedDuration, 6);
});
