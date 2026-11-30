// 流程相關的檢查：分集表記錄原文的種類（source_type）、一場一場寫的途中不叫模型補鏡頭、用法說明列齊產出。
// 寫法同 check-messages.test.mjs：拿一個範例，改掉某些欄位，跑腳本，看預期的那幾句有沒有出現。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs');
const EXAMPLES = path.join(ROOT, 'skills', 'novel-to-storyboard', 'examples');
const OUTLINE = path.join(ROOT, 'skills', 'outline-to-episodes', 'examples');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** 跑一次腳本：有 series 就用 outline-to-episodes 的範例跑分集表，否則用主範例跑分鏡。 */
function run(t, { bible, ep, series }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-r1128d-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fromOutline = series !== undefined;
  const b = readJson(path.join(fromOutline ? OUTLINE : EXAMPLES, 'bible.json'));
  if (bible) bible(b);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(b));
  let second;
  if (fromOutline) {
    const s = readJson(path.join(OUTLINE, 'series.json'));
    if (series) series(s);
    second = path.join(dir, 'series.json');
    fs.writeFileSync(second, JSON.stringify(s));
  } else {
    const e = readJson(path.join(EXAMPLES, 'EP01.json'));
    if (ep) ep(e);
    second = path.join(dir, 'EP01.json');
    fs.writeFileSync(second, JSON.stringify(e));
  }
  const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), second, '--out', path.join(dir, 'out')], { encoding: 'utf8' });
  const checks = r.stdout.split('\n檢查：')[1] || '';
  const file = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  return { checks, out: r.stdout + r.stderr, file };
}

const CASES = [
  // ---------- 分集表：原文的種類 ----------
  {
    name: '分集表沒有 source_type：提示補上',
    series: (s) => { delete s.source_type; },
    expect: [/\[提示\] source_type：分集表沒有寫 source_type（原文是小說、劇本還是大綱）/],
  },
  {
    name: '分集表的 source_type 寫成不認得的值：提示',
    series: (s) => { s.source_type = '小说'; },
    expect: [/\[提示\] source_type：「小说」不認得，請填小說、劇本或大綱/],
  },
  {
    name: '分集表的 source_type 寫對了：不提示，series.md 標出原文的種類',
    series: (s) => { s.source_type = '小說'; },
    expect: [],
    absent: [/source_type/],
    files: { 'series.md': [/^原文（小說）：/m] },
  },

  // ---------- 一場一場寫的途中 ----------
  {
    name: '後面的場次還沒寫：沒有鏡頭的場次與長度不足都只提示',
    bible: (b) => { b.project.episode_length = [60, 90]; },
    ep: (e) => { e.plan.push({ id: '2', scene: 'S01', purpose: '陳嶼拆信', pov: 'C02', beats: ['陳嶼拿起信', '他拆開信'], peak: 2 }); },
    expect: [
      /\[提示\] plan 第 2 場：沒有任何鏡頭的 beat 指向這一場；一場一場寫的途中，還沒寫完的場次可以先不管/,
      /\[提示\] 整體：整集目前約 \d+ 秒，不到單集長度下限 60 秒；plan 還有 1 場沒有鏡頭/,
    ],
    absent: [/\[警告\] plan 第 2 場/, /\[警告\] 整體：整集約 \d+ 秒，不到單集長度下限/],
  },
  {
    name: '中間的場次沒有鏡頭、後面的有：照舊是警告',
    bible: (b) => { b.project.episode_length = [60, 90]; },
    ep: (e) => { e.plan.unshift({ id: '0', scene: 'S01', purpose: '林晚收到信', pov: 'C01', beats: ['郵差把信塞進門縫'], peak: 1 }); },
    expect: [
      /\[警告\] plan 第 0 場：沒有任何鏡頭的 beat 指向這一場/,
      /\[警告\] 整體：整集約 \d+ 秒，不到單集長度下限 60 秒/,
    ],
    absent: [/還沒寫完的場次可以先不管/],
  },
];

for (const c of CASES) {
  test(c.name, (t) => {
    const r = run(t, c);
    assert.match(r.out, /檢查：/, r.out);
    for (const re of c.expect) assert.match(r.checks, re, `${c.name}\n沒有出現：${re}\n${r.out}`);
    for (const re of c.absent || []) assert.doesNotMatch(r.checks, re, `${c.name}\n不該出現：${re}`);
    for (const [name, res] of Object.entries(c.files || {})) for (const re of res) assert.match(r.file(name), re);
  });
}

test('分批恢復保留同場缺口；正式驗收也檢查尚未完成的後半場', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-beats-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const episode = readJson(path.join(EXAMPLES, 'EP01.json'));
  episode.shots = episode.shots.filter((s) => ['1.1', '1.3'].includes(s.beat));
  const file = path.join(dir, 'EP01.json');
  fs.writeFileSync(file, JSON.stringify(episode));
  const bible = readJson(path.join(EXAMPLES, 'bible.json'));
  bible.project.episode_length = [60, 90];
  const bibleFile = path.join(dir, 'bible.json');
  fs.writeFileSync(bibleFile, JSON.stringify(bible));
  const args = [SCRIPT, bibleFile, file, '--out', dir];
  const check = (...options) => spawnSync(process.execPath, [...args, ...options], { encoding: 'utf8' });
  const draft = check('--partial');
  assert.equal(draft.status, 0, draft.stdout + draft.stderr);
  assert.match(draft.stdout, /分批草稿目前/);
  assert.match(draft.stdout, /節拍 2「.*沒有任何鏡頭/);
  assert.doesNotMatch(draft.stdout, /節拍 4「.*沒有任何鏡頭/);
  assert.match(check().stdout, /節拍 4「.*沒有任何鏡頭/);
  assert.equal(check('--partial', '--production-plan', path.join(dir, 'plan.json')).status, 2);
});

test('跨集重建沿用各集工具，更新共用角色且保留另一集的輸出', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-profiles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(EXAMPLES, 'multi-scene');
  const bible = readJson(path.join(source, 'bible.json'));
  const bibleFile = path.join(dir, 'bible.json');
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const build = (name) => {
    const r = spawnSync(process.execPath, [SCRIPT, bibleFile, path.join(source, name + '.json'), '--out', dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  fs.writeFileSync(bibleFile, JSON.stringify(bible));
  build('EP01');
  const oldSettings = read('settings.md');
  build('EP02');
  assert.equal(read('settings.md'), oldSettings);
  assert.match(read('EP02-storyboard.md'), /EP02-settings\.md/);
  assert.match(read('EP02-settings.md'), /可靈 4\.0/);
  assert.match(read('EP02-shots.csv'), /@Image1/);
  assert.doesNotMatch(read('EP01-shots.csv'), /@Image1/);
  const priorCast = bible.characters[0].look;
  bible.characters[0].look = (priorCast.zh || priorCast) + '，深棕色眼睛';
  fs.writeFileSync(bibleFile, JSON.stringify(bible));
  build('EP02');
  const episodeAssets = read('EP02-tool-assets.csv');
  assert.match(episodeAssets, /深棕色眼睛/);
  build('EP01');
  assert.equal(read('EP02-tool-assets.csv'), episodeAssets);
  assert.match(read('assets.csv'), /深棕色眼睛/);
  assert.match(read('settings.md'), /即夢 Seedance/);
});

test('用法說明列出 animatic.csv 與 .srt', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /<集數>-animatic\.csv/);
  assert.match(r.stdout, /<集數>\.srt/);
});
