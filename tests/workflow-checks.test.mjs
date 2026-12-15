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
const SCRIPT = path.join(ROOT, 'plugin', 'shared', 'scripts', 'build_storyboard.mjs');
const EXAMPLES = path.join(ROOT, 'examples', 'novel-to-storyboard');
const OUTLINE = path.join(ROOT, 'examples', 'story-to-script');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** 跑一次腳本：有 series 就用 story-to-script 的範例跑分集表，否則用主範例跑分鏡。 */
function run(t, { bible, ep, series, partial }) {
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
  const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), second, '--out', path.join(dir, 'out'),
    ...(partial ? ['--partial'] : [])], { encoding: 'utf8' });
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
    partial: true,
    bible: (b) => { b.project.episode_length = [60, 90]; },
    ep: (e) => { e.plan.push({ id: '2', scene: 'S01', purpose: '陳嶼拆信', pov: 'C02', beats: ['陳嶼拿起信', '他拆開信'], peak: 2 }); },
    expect: [
      /\[提示\] plan 第 2 場：沒有任何鏡頭的 beat 指向這一場；一場一場寫的途中，還沒寫完的場次可以先不管/,
      /\[提示\] 整體：分批草稿目前 \d+ 秒/,
    ],
    absent: [/\[警告\] plan 第 2 場/, /\[警告\] 整體：整集約 \d+ 秒，不到單集長度下限/],
  },
  {
    name: '中間的場次沒有鏡頭、後面的有：照舊是警告',
    partial: true,
    bible: (b) => { b.project.episode_length = [60, 90]; },
    ep: (e) => { e.plan.unshift({ id: '0', scene: 'S01', purpose: '林晚收到信', pov: 'C01', beats: ['郵差把信塞進門縫'], peak: 1 }); },
    expect: [
      /\[警告\] plan 第 0 場：沒有任何鏡頭的 beat 指向這一場/,
      /\[提示\] 整體：分批草稿目前 \d+ 秒/,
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

test('草稿保留全套正式輸出並獨立寫到 drafts，完整建置攔下尾場漏拍', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-draft-output-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(EXAMPLES, file), path.join(dir, file));
  const out = path.join(dir, 'out');
  const build = (...flags) => spawnSync(process.execPath, [SCRIPT, 'bible.json', 'EP01.json', ...flags], { cwd: dir, encoding: 'utf8' });
  let result = build('--workbench', '--production-plan', 'out/production.json');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const previous = new Map(fs.readdirSync(out).map(name => [name, fs.readFileSync(path.join(out, name))]));
  const epFile = path.join(dir, 'EP01.json');
  const ep = readJson(epFile);
  ep.plan.push({ id: '2', scene: ep.plan[0].scene, purpose: '回到櫃台', beats: ['店門合上'], peak: 1 });
  ep.shots = ep.shots.slice(0, 2);
  fs.writeFileSync(epFile, JSON.stringify(ep));
  result = build('--partial', '--out', 'out');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const draft = fs.readFileSync(path.join(out, 'drafts', 'EP01', 'EP01-shots.csv'), 'utf8');
  assert.equal(draft.match(/^"EP01-/gm)?.length, 2);
  result = build('--workbench', '--production-plan', 'out/production.json');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /第 2 場：正式分鏡沒有任何鏡頭覆蓋這一場/);
  for (const [name, contents] of previous) assert.deepEqual(fs.readFileSync(path.join(out, name)), contents, name);
});

test('來源劇本新場次須列入 plan，略過理由可交付且不能同時有鏡頭', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-source-coverage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(EXAMPLES, file), path.join(dir, file));
  fs.writeFileSync(path.join(dir, 'EP01-script.md'), [
    '# EP01 測試', '## 第 1 場 客廳', '△ 林晚看著桌上的信。',
    '旁白：那封信，在桌上放了三天。她不敢拆。',
    '[OS] 陳嶼：你還沒拆？', '林晚：我怕裡面寫的是真的。',
    '旁白：過了很久，她把信推了過去。',
    '## 第 2 場 客廳', '△ 關門', '林晚：晚安。', '',
  ].join('\n'));
  const epFile = path.join(dir, 'EP01.json');
  const ep = readJson(epFile);
  const build = (...flags) => spawnSync(process.execPath, [SCRIPT, 'bible.json', 'EP01.json', ...flags], { cwd: dir, encoding: 'utf8' });
  let result = build('--check-only');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /劇本第 2 場：正式分鏡的 plan 缺少這一場/);
  const second = { id: 'outro', source_scene: '2', omit_reason: '故事在前一場收束' };
  ep.plan.push(second);
  fs.writeFileSync(epFile, JSON.stringify(ep));
  result = build();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'out/EP01-storyboard.md'), 'utf8'), /略過：故事在前一場收束/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'out/EP01.srt'), 'utf8'), /晚安/);
  second.omit_reason = '';
  fs.writeFileSync(epFile, JSON.stringify(ep));
  result = build('--check-only');
  assert.match(result.stdout, /omit_reason 需填略過整場的具體理由/);
  second.omit_reason = '故事在前一場收束';
  second.beats = ['關門'];
  const last = ep.shots.at(-1);
  const previousBeat = last.beat;
  last.beat = 'outro.1';
  fs.writeFileSync(epFile, JSON.stringify(ep));
  result = build('--check-only');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /已標記 omit_reason，卻仍有鏡頭/);
  last.beat = previousBeat;
  const silent = ep.shots.find(s => !s.line?.text);
  delete ep.plan[0].scene;
  delete silent.beat;
  second.scene = silent.scene;
  fs.writeFileSync(epFile, JSON.stringify(ep));
  result = build('--check-only');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /plan 第 outro 場：已標記 omit_reason，卻仍有鏡頭/);
});

test('電影分幕檔按全片場號交接到分鏡與字幕，不按單集目標估時或補鉤子', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-script-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ep = readJson(path.join(EXAMPLES, 'EP01.json'));
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, 'bible.json', ...args], { cwd: dir, encoding: 'utf8' });
  const source = '02_act.md';
  fs.copyFileSync(path.join(EXAMPLES, 'bible.json'), path.join(dir, 'bible.json'));
  fs.writeFileSync(path.join(dir, source), [
    '# 第二幕', '第 12 場　夜．內．客廳', '△ 林晚看著桌上的信。',
    '旁白：那封信，在桌上放了三天。她不敢拆。', '[OS] 陳嶼：你還沒拆？',
    '林晚：我怕裡面寫的是真的。', '旁白：過了很久，她把信推了過去。',
  ].join('\n'));
  const estimate = run(source);
  assert.equal(estimate.status, 0, estimate.stdout + estimate.stderr);
  assert.match(estimate.stdout, /電影劇本　1 場，台詞 4 句/);
  assert.doesNotMatch(estimate.stdout, /單集目標|單集長度|開頭沒有寫鉤子/);
  fs.writeFileSync(path.join(dir, 'EP01-workbench.json'), JSON.stringify({ documents: { script: { file: source } } }));
  const board = scene => {
    ep.plan[0].source_scene = scene;
    fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
    return run('EP01.json');
  };
  const valid = board('12');
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'out/EP01.srt'), 'utf8'), /我怕裡面寫的是真的。/);
  const wrong = board('1');
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.match(wrong.stdout, /劇本第 12 場：正式分鏡的 plan 缺少這一場/);
});

test('正式台詞核對允許拆句入鏡，攔下改字、換人、錯場、換序及漏句', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-source-dialogue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(EXAMPLES, name), path.join(dir, name));
  const epFile = path.join(dir, 'EP01.json');
  const lines = [
    '# EP001 信', '## EP001-SC001 內 · 客廳 · 夜', '人物：林晚、陳嶼',
    '林晚看著桌上的信。', '[VO] 旁白：那封信，在桌上放了三天。她不敢拆。',
    '[OS] 陳嶼：你還沒拆？', '林晚：我怕（攥住信封）裡面寫的是真的。',
    '[VO] 旁白：過了很久，她把信推了過去。', '',
  ];
  const sourceFile = path.join(dir, '原稿.md');
  fs.writeFileSync(sourceFile, lines.join('\n'));
  fs.writeFileSync(path.join(dir, 'EP01-workbench.json'), JSON.stringify({ documents: { script: '原稿.md' } }));
  const build = (...flags) => spawnSync(process.execPath, [SCRIPT, 'bible.json', 'EP01.json', ...flags], { cwd: dir, encoding: 'utf8' });
  const read = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  const good = build('--production-plan', 'out/plan.json');
  assert.equal(good.status, 0, good.stdout + good.stderr);
  const srt = read('EP01.srt');
  const subtitles = srt.trim().split(/\r?\n\r?\n/).map(block => block.split(/\r?\n/).slice(2).join('\n'));
  assert.deepEqual(subtitles, ['那封信，在桌上放了三天。', '她不敢拆。', '你還沒拆？', '我怕裡面寫的是真的。', '過了很久，她把信推了過去。']);
  assert.match(read('EP01-storyboard.md'), /對白 林晚：「我怕裡面寫的是真的。」/);
  const previousPlan = read('plan.json');
  const previousDirector = read('EP01-storyboard.md');
  for (const broken of [Buffer.from('\uFEFF' + lines.join('\n'), 'utf16le'), '只有無法辨識的標題']) {
    fs.writeFileSync(sourceFile, broken);
    for (const flags of [['--check-only'], ['--check-only', '--workbench'], ['--production-plan', 'out/plan.json']]) {
      const result = build(...flags);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /原稿\.md：無法核對正式台詞/);
      assert.match(result.stdout, Buffer.isBuffer(broken) ? /UTF-16/ : /找不到唯一且有場次/);
      assert.equal(read('plan.json'), previousPlan);
    }
  }
  fs.writeFileSync(sourceFile, lines.join('\n'));
  for (const [edit, expected] of [
    [(e) => { e.shots.find(s => s.id.endsWith('-006')).line.text = '我怕裡面寫的是假的。'; }, /EP01-006：原文對不上劇本/],
    [(e) => { e.shots.find(s => s.id.endsWith('-005')).line.who = 'C01'; }, /EP01-005：說話者不符/],
    [(e) => { e.shots.find(s => s.id.endsWith('-005')).line.type = '內心獨白'; }, /EP01-005：聲道不符/],
    [(e) => { e.plan[0].source_scene = 'EP001-SC002'; }, /台詞找不到對應的來源場次/],
    [(e) => { [e.shots[0].line, e.shots[1].line] = [e.shots[1].line, e.shots[0].line]; }, /EP01-001：原文對不上劇本/],
    [(e) => { e.shots.find(s => s.id.endsWith('-008')).line = null; }, /台詞交接不完整/],
  ]) {
    const episode = readJson(path.join(EXAMPLES, 'EP01.json'));
    edit(episode);
    fs.writeFileSync(epFile, JSON.stringify(episode));
    const bad = build('--production-plan', 'out/plan.json');
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, expected);
    assert.equal(read('EP01.srt'), srt);
    assert.equal(read('EP01-storyboard.md'), previousDirector);
    assert.equal(read('plan.json'), previousPlan);
  }
  const split = readJson(path.join(EXAMPLES, 'EP01.json'));
  const lastLine = split.shots.find(s => s.id.endsWith('-008'));
  split.plan.push({ id: '2', scene: lastLine.scene, beats: ['她把信推過去'], peak: 1 });
  lastLine.beat = '2.1';
  const scriptWithTwoScenes = [...lines];
  scriptWithTwoScenes.splice(lines.length - 2, 0, '## EP001-SC002 內 · 客廳 · 夜');
  fs.writeFileSync(sourceFile, scriptWithTwoScenes.join('\n'));
  fs.writeFileSync(epFile, JSON.stringify(split));
  const chronological = build('--check-only');
  assert.equal(chronological.status, 0, chronological.stdout + chronological.stderr);
  split.shots = [lastLine, ...split.shots.filter(s => s !== lastLine)];
  fs.writeFileSync(epFile, JSON.stringify(split));
  const reversedScenes = build('--check-only');
  assert.equal(reversedScenes.status, 1, reversedScenes.stdout + reversedScenes.stderr);
  assert.match(reversedScenes.stdout, /台詞場次順序與劇本不符/);
  assert.equal(read('EP01.srt'), srt);

  const seasonFile = path.join(dir, 'EP101.json');
  const seasonal = JSON.parse(JSON.stringify(readJson(path.join(EXAMPLES, 'EP01.json'))).replace(/EP01-/g, 'S1E01-'));
  seasonal.episode = 'S1E01';
  fs.writeFileSync(sourceFile, lines.join('\n').replace(/EP001/g, 'EP101'));
  fs.writeFileSync(path.join(dir, 'S1E01-workbench.json'), JSON.stringify({ documents: { script: { file: '原稿.md', heading: '# EP101 信' } } }));
  fs.writeFileSync(seasonFile, JSON.stringify(seasonal));
  const seasonBuild = () => spawnSync(process.execPath, [SCRIPT, 'bible.json', seasonFile, '--check-only'], { cwd: dir, encoding: 'utf8' });
  const seasonGood = seasonBuild();
  assert.equal(seasonGood.status, 0, seasonGood.stdout + seasonGood.stderr);
  seasonal.shots.find(s => s.id.endsWith('-006')).line.text = '假的。';
  fs.writeFileSync(seasonFile, JSON.stringify(seasonal));
  const seasonBad = seasonBuild();
  assert.equal(seasonBad.status, 1, seasonBad.stdout + seasonBad.stderr);
  assert.match(seasonBad.stdout, /S1E01-006：原文對不上劇本/);
});
