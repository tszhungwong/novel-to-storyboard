// 輸入與穩定性（review-2026-11-28：H2、M1、M2、M4、M6，以及低優先的編碼、分集表字串、Midjourney 畫幅）。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyExampleProductionDocuments } from './helpers/example-production-documents.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs');
const EXAMPLES = path.join(ROOT, 'skills', 'novel-to-storyboard', 'examples');
const OUTLINE = path.join(ROOT, 'skills', 'story-to-script', 'examples');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const OUTPUTS = ['settings.md', 'assets.csv', 'EP01-storyboard.md', 'EP01-shots.csv', 'EP01-animatic.csv', 'EP01.srt'];

/**
 * 複製範例到暫存資料夾，改完再跑。
 * - bible、ep：改設定檔與分鏡檔的函式；series：改 outline 範例的 series.json（第二個檔案換成分集表）
 * - raw：{ 檔名: Buffer }，直接寫進資料夾的原始位元組（編碼測試用），會蓋掉同名的檔案
 */
function run(t, { example = '', bible, ep, series, raw = {}, second } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-a1-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fromOutline = series !== undefined;
  const b = readJson(path.join(fromOutline ? OUTLINE : path.join(EXAMPLES, example), 'bible.json'));
  if (bible) bible(b);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(b));
  let file;
  if (fromOutline) {
    const s = readJson(path.join(OUTLINE, 'series.json'));
    if (series) series(s);
    file = path.join(dir, 'series.json');
    fs.writeFileSync(file, JSON.stringify(s));
  } else {
    const e = readJson(path.join(EXAMPLES, example, 'EP01.json'));
    copyExampleProductionDocuments(path.join(EXAMPLES, example), dir, b.project);
    if (ep) ep(e);
    file = path.join(dir, 'EP01.json');
    fs.writeFileSync(file, JSON.stringify(e));
  }
  for (const [name, buf] of Object.entries(raw)) fs.writeFileSync(path.join(dir, name), buf);
  const args = [SCRIPT, path.join(dir, 'bible.json')];
  if (second !== null) args.push(second ? path.join(dir, second) : file);
  const r = spawnSync(process.execPath, [...args, '--out', path.join(dir, 'out')], { encoding: 'utf8' });
  const has = (name) => fs.existsSync(path.join(dir, 'out', name));
  const read = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, checks: r.stdout.split('\n檢查：')[1] || '', has, read };
}
/** 分鏡表裡某一鏡、某一種提示詞的內容（第一個程式碼區塊）。 */
function promptOf(md, id, head) {
  const sec = md.split(`### ${id}`)[1].split('\n### ')[0];
  const at = sec.split('\n').findIndex((l) => l.startsWith(head));
  if (at < 0) return null;
  return sec.split('\n').slice(at).join('\n').split('```text\n')[1].split('\n```')[0];
}
const shot = (e, n) => e.shots.find((s) => s.id.endsWith(`-${n}`));
/** 腳本沒有當掉：stderr 沒有 TypeError 這類訊息，也有印出檢查結果。 */
function assertNoCrash(r) {
  assert.doesNotMatch(r.stderr, /\w*Error\b|at file:/, r.stderr);
  assert.ok(r.checks, `沒有印出檢查結果：\n${r.stdout}\n${r.stderr}`);
}

// ---------- H2：編號打錯時不當掉 ----------
test('H2：cast 的角色編號打錯（C01-b），報「不在設定檔裡」，有錯誤時什麼都不寫', (t) => {
  const r = run(t, { ep: (e) => { shot(e, '003').cast[0].char = 'C01-b'; } });
  assertNoCrash(r);
  assert.equal(r.code, 1);
  assert.match(r.checks, /\[錯誤\] EP01-003：角色編號 C01-b 不在設定檔裡/);
  assert.match(r.stdout, /有 \d+ 個錯誤，這次沒有寫出任何檔案/);
  for (const f of OUTPUTS) assert.ok(!r.has(f), `有錯誤時不該寫出 ${f}`);
  assert.ok(!r.has(''), '有錯誤時連 out/ 都不該建');
});

const BAD_IDS = (e) => {
  for (const s of e.shots) {
    for (const c of s.cast || []) c.char = `${c.char}-b`;
    if (s.line) s.line.who = 'C09';
    s.scene = 'S09';
    s.setup = 'S01-Z';
    s.props = '{P09}，{P01:不存在}';
    s.fx = [{ id: 'F09', state: '亮', pos: '掌心' }];
    s.end = `${typeof s.end === 'string' ? s.end : ''}{P01:不存在}{F09:亮}{P09}`;
    s.refs = ['C09 頭像', 'C01-b 設定圖'];
  }
  for (const p of e.plan || []) { p.scene = 'S09'; p.pov = 'C09'; }
  for (const u of e.setups || []) u.scene = 'S09';
};
for (const example of ['', 'creature-fx', 'en-action', 'live-action']) {
  test(`H2：每個欄位都填錯編號也不當掉（${example || '主範例'}）`, (t) => {
    const r = run(t, { example, ep: BAD_IDS });
    assertNoCrash(r);
    assert.equal(r.code, 1);
    assert.match(r.checks, /角色編號 C\d+(-[a-z])?-b 不在設定檔裡/);
    assert.match(r.checks, /場景編號 S09 不在設定檔裡/);
    assert.match(r.checks, /機位編號 S01-Z 不在這一集的 setups 裡/);
    assert.match(r.checks, /特效編號 F09 不在設定檔的 effects 裡/);
    assert.match(r.checks, /用了設定檔裡沒有的道具或特效編號.*\{P09\}/);
    assert.match(r.checks, /end：用了設定檔裡沒有的道具或特效編號/);
    for (const f of OUTPUTS) assert.ok(!r.has(f), `有錯誤時不該寫出 ${f}`);
  });
}
for (const project of [{ video_mode: 't2v' }, { ref_mode: '參考圖' }, { ref_mode: '文字' }, { audio_plan: '原生音訊' }, { audio_plan: '原生音效' }, { use_last_frame: false }]) {
  test(`H2：打錯的角色編號在不同設定下也不當掉（${JSON.stringify(project)}）`, (t) => {
    const r = run(t, {
      bible: (b) => Object.assign(b.project, project),
      ep: (e) => {
        for (const s of e.shots) for (const c of s.cast || []) c.char = `${c.char}-b`;
        shot(e, '006').line.who = 'C09';
      },
    });
    assertNoCrash(r);
    assert.match(r.checks, /角色編號 C01-a-b 不在設定檔裡/);
    assert.ok(!r.has('EP01-storyboard.md'));
  });
}

// ---------- M1：工具名的簡體與常見拼法 ----------
test('M1：「可灵」（簡體）也預設使用一鏡到底，固定與移動的鏡頭各有正確措辭', (t) => {
  const r = run(t, { bible: (b) => { b.project.video_tool = '可灵 4.0'; } });
  const md = r.read('EP01-storyboard.md');
  const fixed = promptOf(md, 'EP01-002', '影片提示詞');
  assert.match(fixed, /固定鏡頭，一鏡到底/);
  assert.doesNotMatch(fixed, /中間不切換鏡頭|鏡頭固定/);
  assert.match(promptOf(md, 'EP01-008', '影片提示詞'), /緩慢變焦推近.*單一連續鏡頭，中間不切換鏡頭。$/s);
});
test('固定鏡頭合併固定後綴仍保留工具參數，自訂內容也完整保留', t => {
  const r = run(t, { bible: b => { b.project.video_suffix = '一鏡到底 --ar {ar} --duration {dur}'; } });
  const fixed = promptOf(r.read('EP01-storyboard.md'), 'EP01-002', '影片提示詞');
  assert.equal(fixed.match(/一鏡到底/g)?.length, 1);
  assert.match(fixed, /固定鏡頭，一鏡到底.*--ar \d+:\d+ --duration [\d.]+$/s);
  const custom = run(t, { bible: b => { b.project.video_suffix = '一鏡到底，柔焦 --ar {ar}'; } });
  assert.match(promptOf(custom.read('EP01-storyboard.md'), 'EP01-002', '影片提示詞'), /鏡頭固定.*一鏡到底，柔焦。 --ar \d+:\d+$/s);
});
test('M1：Midjourney 的寫法（MidJourney、Mid-journey、MJ）都認得，沒填 image_suffix 會提示', (t) => {
  for (const tool of ['Mid-journey V8', 'MJ']) {
    const r = run(t, { bible: (b) => { b.project.image_tool = tool; delete b.project.image_suffix; } });
    assert.match(r.checks, /project\.image_suffix：Midjourney 的畫幅與參數寫在提示詞最後/, tool);
  }
});

// ---------- M2：填 false 等於關掉 ----------
test('M2：audio_suffix、video_suffix、negative_video、image_suffix、asset_suffix 填 false，「false」不進任何產出', (t) => {
  const r = run(t, {
    example: 'live-action',
    bible: (b) => {
      Object.assign(b.project, { video_tool: '可靈 4.0', audio_plan: '原生音效', audio_suffix: false, video_suffix: false, negative_video: false, image_suffix: false, asset_suffix: false });
    },
  });
  // 檢查結果的說明文字裡可能有「填 "last_frame": false」這類寫法，只看提示詞與表格
  for (const f of OUTPUTS) assert.doesNotMatch(r.read(f).split('## 檢查結果')[0], /\bfalse\b/, f);
  const p = promptOf(r.read('EP01-storyboard.md'), 'EP01-002', '影片提示詞（中文）');
  assert.doesNotMatch(p, /不要背景音樂|單一連續鏡頭/);
  // 刻意不要影片負面詞：不再提示「還沒有影片專用的」
  assert.doesNotMatch(r.checks, /還沒有影片專用的/);
  assert.doesNotMatch(r.read('settings.md'), /## 影片負面詞/);
});
test('M2：場景的 ambient、ambient_sound 填 false 不提示沒寫，設定表寫「關掉」', (t) => {
  const r = run(t, { example: 'creature-fx', bible: (b) => { b.scenes[0].ambient = false; b.scenes[0].ambient_sound = false; } });
  assert.doesNotMatch(r.checks, /卻沒有 ambient|卻沒寫 ambient_sound/);
  assert.match(r.read('settings.md'), /\| 環境的動態 \| 環境聲 \|[\s\S]*\| S01 \|[^\n]*\| 關掉 \| 關掉 \|/);
  assert.doesNotMatch(r.read('settings.md'), /\bfalse\b/);
  // 沒寫（不是 false）照樣提示
  const none = run(t, { example: 'creature-fx', bible: (b) => { delete b.scenes[0].ambient; delete b.scenes[0].ambient_sound; } });
  assert.match(none.checks, /S01\.ambient：場景寫了「.+」，卻沒有 ambient/);
  assert.match(none.checks, /S01\.ambient_sound：影片工具會生成聲音，場景卻沒寫 ambient_sound/);
});

// ---------- M4：line.who 要是角色編號 ----------
test('M4：who 寫成角色名字時報錯並說出正確編號；這次照那個角色檢查（聲線、背對鏡頭）', (t) => {
  const r = run(t, {
    ep: (e) => {
      const s = shot(e, '006');
      s.line.who = '林晚';
      s.cast.find((c) => c.char.startsWith('C01')).facing = '側面朝右';
    },
    bible: (b) => { delete b.characters[0].voice; for (const v of b.characters[0].variants || []) delete v.voice; },
  });
  assert.match(r.checks, /\[錯誤\] EP01-006：line\.who「林晚」不是角色編號；林晚 的編號是 C01，改成 "who": "C01"/);
  // 原本對不到人而跳過的檢查會跑
  assert.match(r.checks, /\[警告\] EP01-006：這句台詞之後另外配音、對口型（後配口型），說話的 C01-a 卻側著/);
  assert.match(r.checks, /C01：林晚 有台詞，沒有寫 voice/);
  assert.ok(!r.has('EP01-storyboard.md'), 'who 寫錯是錯誤，這次不寫檔');
});
test('M4：原生音訊時 who 寫成名字，也照那個角色檢查（en-action）', (t) => {
  const r = run(t, { example: 'en-action', ep: (e) => { shot(e, '005').line.who = '雨衣男'; } });
  assert.match(r.checks, /line\.who「雨衣男」不是角色編號；雨衣男 的編號是 C02/);
  assert.doesNotMatch(r.checks, /line\.who「雨衣男」不是設定檔裡的角色編號/);
  assert.ok(!r.has('EP01-storyboard.md'));
});
test('M4：who 是短稱、小寫編號或不存在的造型編號，也說出正確編號', (t) => {
  const r = run(t, {
    example: 'en-action',
    ep: (e) => {
      shot(e, '005').line.who = 'the tall man in the green raincoat';
      e.shots[0].line = { type: '畫外音', who: 'c01', text: '等一下' };
      e.shots[1].line = { type: '內心獨白', who: 'C02-z', text: '來了' };
    },
  });
  assert.match(r.checks, /EP01-005：line\.who「the tall man in the green raincoat」不是角色編號；雨衣男 的編號是 C02/);
  assert.match(r.checks, /EP01-001：line\.who「c01」不是角色編號；小滿 的編號是 C01/);
  assert.match(r.checks, /EP01-002：line\.who「C02-z」不是角色編號；雨衣男 的編號是 C02/);
});
test('M4：who 不是角色、是空的、或旁白配錯 type 時報錯；旁白不檢查', (t) => {
  const r = run(t, {
    ep: (e) => {
      shot(e, '005').line.who = '路人';
      shot(e, '001').line.type = '對白';
      shot(e, '003').line = { type: '對白', text: '嗯' };
    },
  });
  assert.match(r.checks, /\[錯誤\] EP01-005：line\.who「路人」不是設定檔裡的角色編號；「畫外音」的 who 要填角色編號/);
  assert.match(r.checks, /\[錯誤\] EP01-001：line\.who 是「旁白」，type 卻是「對白」/);
  assert.match(r.checks, /\[錯誤\] EP01-003：line 沒有 who；「對白」要填說話角色的編號/);
  // 主範例 002、008 是 who「旁白」的旁白，不報錯
  assert.doesNotMatch(r.checks, /EP01-00[28]：line/);
});

// ---------- M6：video_suffix 的工具參數 ----------
test('M6：video_suffix 的「--」參數接在聲音後面，不補句號、不改大寫；前面的文字照樣是一句', (t) => {
  const en = run(t, { example: 'en-action', bible: (b) => { b.project.video_suffix = 'a single continuous shot --ar {ar} --duration {dur}'; } });
  const p = promptOf(en.read('EP01-storyboard.md'), 'EP01-005', '影片提示詞');
  assert.match(p, /Locked camera, single continuous shot\.\n\n[\s\S]*\n\n[^\n]*Audio: .*No subtitles, no background music\. --ar 16:9 --duration \d+$/);
  assert.doesNotMatch(p, /--ar 16:9 --duration \d+\./);
  assert.doesNotMatch(p, /--Ar/);
  // 工具參數不算進影片提示詞的長度
  const words = p.replace(/ --ar.*$/, '').match(/\S+/g).length;
  const lim = run(t, { example: 'en-action', bible: (b) => { b.project.video_suffix = '--ar {ar} --duration {dur} --seed 1 --quality high --motion low'; b.project.prompt_limits = { video: { en: words + 1 } }; } });
  assert.doesNotMatch(lim.checks, /EP01-005：影片提示詞（en）/);
});

// ---------- 低：檔案不是 UTF-8 ----------
const mainBible = () => readJson(path.join(EXAMPLES, 'bible.json'));
/** 把設定檔的 title 換成一段原始位元組（其他部分是 ASCII 與 UTF-8）。 */
function bibleWithBytes(bytes) {
  const b = mainBible();
  b.project.title = '@@';
  const [a, z] = JSON.stringify(b, null, 1).split('"@@"');
  return Buffer.concat([Buffer.from(`${a}"`), Buffer.from(bytes), Buffer.from(`"${z}`)]);
}
const BIG5 = [0xaa, 0xba, 0xa1, 0x41, 0xa7, 0xda, 0xaa, 0xba, 0xa1, 0x43]; // 的，我的。
const GBK = [0xb5, 0xc4, 0xa3, 0xac, 0xce, 0xd2, 0xb5, 0xc4, 0xa1, 0xa3]; // 的，我的。
test('編碼：bible.json 是 Big5 或 GBK 時報錯停下，說出是哪一種', (t) => {
  assert.equal(new TextDecoder('big5').decode(Buffer.from(BIG5)), '的，我的。');
  assert.equal(new TextDecoder('gbk').decode(Buffer.from(GBK)), '的，我的。');
  const big5 = run(t, { raw: { 'bible.json': bibleWithBytes(BIG5) } });
  assert.equal(big5.code, 2);
  assert.match(big5.stderr, /^編碼不對：.*bible\.json\n不是 UTF-8 編碼（第 3 行讀出來是亂碼），看起來是 Big5（繁體中文 Windows 的預設）；用記事本或 VS Code 另存成「UTF-8」/);
  assert.ok(!big5.has('settings.md'), '亂碼不能寫進產出');
  const gbk = run(t, { raw: { 'bible.json': bibleWithBytes(GBK) } });
  assert.match(gbk.stderr, /看起來是 GBK（簡體中文 Windows 的預設）/);
});
test('編碼：UTF-16 與已經存成 UTF-8 的亂碼字元（U+FFFD）也報錯', (t) => {
  const u16 = run(t, { raw: { 'bible.json': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(JSON.stringify(mainBible()), 'utf16le')]) } });
  assert.equal(u16.code, 2);
  assert.match(u16.stderr, /這個檔案是 UTF-16（記事本的「Unicode」），不是 UTF-8/);
  const fffd = run(t, { bible: (b) => { b.characters[0].look = '黃昏\uFFFD\uFFFD的女子'; } });
  assert.equal(fffd.code, 2);
  assert.match(fffd.stderr, /第 1 行有亂碼字元「\uFFFD」：檔案曾經用錯的編碼打開又存檔/);
});
test('編碼：分鏡檔、分集表、分集劇本不是 UTF-8 也報錯', (t) => {
  const ep = run(t, { raw: { 'EP01.json': Buffer.concat([Buffer.from('{"episode": "EP01", "source_title": "'), Buffer.from(BIG5), Buffer.from('", "shots": []}')]) } });
  assert.equal(ep.code, 2);
  assert.match(ep.stderr, /編碼不對：.*EP01\.json\n不是 UTF-8 編碼/);
  const series = run(t, { series: null, raw: { 'series.json': Buffer.concat([Buffer.from('{"episodes": [{"episode": "EP01", "hook": "'), Buffer.from(BIG5), Buffer.from('"}]}')]) } });
  assert.equal(series.code, 2);
  assert.match(series.stderr, /編碼不對：.*series\.json\n不是 UTF-8 編碼.*看起來是 Big5/);
  const script = run(t, { second: 'EP01-script.md', raw: { 'EP01-script.md': Buffer.concat([Buffer.from('## 第 1 場\n'), Buffer.from(GBK)]) } });
  assert.equal(script.code, 2);
  assert.match(script.stderr, /編碼不對：.*EP01-script\.md\n不是 UTF-8 編碼（第 2 行讀出來是亂碼），看起來是 GBK/);
});
test('編碼：拆分鏡時旁邊的 series.json 不是 UTF-8，提示並略過，分鏡照常產出', (t) => {
  const r = run(t, { raw: { 'series.json': Buffer.concat([Buffer.from('{"episodes": [{"episode": "EP01", "hook": "'), Buffer.from(BIG5), Buffer.from('"}]}')]) } });
  assert.match(r.checks, /\[提示\] series\.json：bible\.json 旁邊的 series\.json 不是 UTF-8 編碼.*看起來是 Big5.*這次分鏡表不會列出這一集的鉤子與卡點/);
  assert.doesNotMatch(r.read('EP01-storyboard.md'), /這一集要做到的事/);
});

// ---------- 低：分集表的清單寫成字串 ----------
test('分集表：cast、scenes 寫成字串時切開，new_assets、added 寫成字串時當成一筆，並提示寫成清單', (t) => {
  const r = run(t, {
    series: (s) => {
      const e = s.episodes[0];
      e.cast = e.cast.join('、');
      e.scenes = e.scenes.join(', ');
      e.new_assets = '新增角色：老闆娘，四十歲';
      e.added = '加一段回憶';
    },
  });
  assert.match(r.checks, /\[提示\] EP01：cast 要寫成清單，例如 \["C01", "C02"\]；這次當成 C01、C02、C03/);
  assert.match(r.checks, /\[提示\] EP01：scenes 要寫成清單，例如 \["S01", "S02"\]；這次當成 S0\d、S0\d、S0\d/);
  assert.match(r.checks, /\[提示\] EP01：new_assets 要寫成清單.*這次當成一筆/);
  assert.match(r.checks, /\[提示\] EP01：added 要寫成清單.*這次當成一筆/);
  assert.doesNotMatch(r.checks, /EP01：缺少 (cast|scenes)/);
  const md = r.read('series.md');
  assert.match(md, /- 出場角色：沈小禾、/);
  assert.match(md, /- 新增資產：新增角色：老闆娘，四十歲/);
  assert.match(md, /- 新增或調動：加一段回憶/);
  assert.match(md, /\| EP01 \| 新增角色：老闆娘，四十歲 \|/);
});
test('分集表：episodes、acts 裡混了空值或文字時略過並報錯，不當掉', (t) => {
  const r = run(t, { series: (s) => { s.episodes.push(null); s.acts.push('第四幕'); } });
  assertNoCrash(r);
  assert.match(r.checks, /\[錯誤\] 分集表：episodes 裡有 1 筆不是 \{ … \} 的資料/);
  assert.match(r.checks, /\[錯誤\] 分集表：acts 裡有 1 筆不是 \{ … \} 的資料/);
  assert.ok(!r.has('series.md'), '有錯誤時不寫 series.md');
});
test('分集表：episodes 寫成以集數當鍵的物件，照分集表讀（報錯），不會被當成分鏡檔寫出 EP- 開頭的檔案', (t) => {
  const r = run(t, { series: (s) => { s.episodes = Object.fromEntries(s.episodes.map((e) => [e.episode, e])); } });
  assertNoCrash(r);
  assert.match(r.checks, /\[錯誤\] 分集表：episodes 要寫成清單 \[ \{ … \}, \{ … \} \]，目前是以編號當鍵的物件/);
  assert.doesNotMatch(r.checks, /分鏡檔裡沒有任何鏡頭/);
  assert.ok(!r.has(''), '有錯誤時不建 out/');
});

// ---------- M7：角色的 name 寫成清單或物件 ----------
for (const [label, name] of [['[]', []], ['[""]', ['']], ['{zh, en}', { zh: '林晚', en: 'Lin Wan' }]]) {
  test(`M7：角色 name 寫成 ${label} 時報錯，不會卡住`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-name-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const b = readJson(path.join(EXAMPLES, 'bible.json'));
    b.characters[0].name = name;
    fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(b));
    fs.copyFileSync(path.join(EXAMPLES, 'EP01.json'), path.join(dir, 'EP01.json'));
    const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'), '--out', path.join(dir, 'out')], { encoding: 'utf8', timeout: 30000 });
    assert.equal(r.error, undefined, '腳本卡住了（被 timeout 停掉）');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /\[錯誤\] C01\.name：name 是顯示用的角色名，要寫成文字/);
    assert.doesNotMatch(r.stdout, /\[object Object\]/);
  });
}

// ---------- 低：Midjourney 的 --ar 只收整數 ----------
test('Midjourney：{ar} 遇到 2.39:1 換成 239:100；寫死的小數比例會提示，也不會誤報和畫幅不一樣', (t) => {
  const r = run(t, { bible: (b) => Object.assign(b.project, { image_tool: 'Midjourney', ref_mode: '文字', aspect: '2.39:1', image_suffix: '--ar {ar} --v 8', video_suffix: '--ar {ar}' }) });
  const md = r.read('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-002', '首幀圖像提示詞'), / --ar 239:100 --v 8$/);
  assert.match(promptOf(md, 'EP01-002', '影片提示詞'), / --ar 239:100$/);
  assert.doesNotMatch(md + r.read('settings.md'), /--ar 2\.39/);
  // 給人看的畫幅照原樣
  assert.match(r.read('settings.md'), /\| 畫幅 \| 2\.39:1/);
  const hard = run(t, { bible: (b) => Object.assign(b.project, { image_tool: 'Midjourney', aspect: '2.39:1', image_suffix: '--ar 2.39:1', asset_suffix: '--ar 1.85:1' }) });
  assert.match(hard.checks, /project\.image_suffix：--ar 2\.39:1 用了小數；Midjourney 的畫幅只收整數比例，要寫成 239:100/);
  assert.match(hard.checks, /project\.asset_suffix：--ar 1\.85:1 用了小數.*要寫成 37:20/);
  assert.match(hard.checks, /project\.asset_suffix：asset_suffix 把畫幅寫死了/);
  assert.doesNotMatch(hard.checks, /和畫幅 2\.39:1 不一樣/);
  // 真的不一樣照樣警告
  const diff = run(t, { bible: (b) => Object.assign(b.project, { aspect: '2.39:1', image_suffix: '--ar 16:9' }) });
  assert.match(diff.checks, /\[警告\] project\.image_suffix：image_suffix 的 --ar 16:9 和畫幅 2\.39:1 不一樣/);
});
