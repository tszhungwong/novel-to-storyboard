// 空間、背景資產、臨時演員與光線：審查清單 2026-11-28 的 H5、H6、M9、M14、M20、M21，
// 機位背景圖的景深字眼，以及舊清單第 52 項的道具圖。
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
const SCRIPT = path.join(ROOT, 'plugin', 'shared', 'scripts', 'build_storyboard.mjs');
const EXAMPLES = path.join(ROOT, 'examples', 'novel-to-storyboard');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** 複製範例（'' 是主範例）到暫存資料夾，改完再跑。 */
function run(t, { example = '', editBible, editEp } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-a3-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = readJson(path.join(EXAMPLES, example, 'bible.json'));
  const ep = readJson(path.join(EXAMPLES, example, 'EP01.json'));
  copyExampleProductionDocuments(path.join(EXAMPLES, example), dir, bible.project);
  if (editBible) editBible(bible);
  if (editEp) editEp(ep);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
  const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'), '--out', path.join(dir, 'out')], { encoding: 'utf8' });
  const file = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  return { out: r.stdout + r.stderr, checks: r.stdout.split('\n檢查：')[1] || '', file };
}
/** 分鏡表或設定表裡某個標題底下、某一種提示詞的內容（標題後第一個程式碼區塊，或 head 那一行後面的）。 */
function block(md, heading, head = '') {
  const sec = md.split(`### ${heading}`)[1].split('\n### ')[0].split('\n## ')[0];
  const from = head ? sec.split('\n').findIndex((l) => l.startsWith(head)) : 0;
  if (from < 0) return null;
  return sec.split('\n').slice(from).join('\n').split('```text\n')[1].split('\n```')[0];
}
const shot = (e, id) => e.shots.find((s) => s.id === id);
const setup = (e, id) => e.setups.find((u) => u.id === id);

// ---------- H5：同一個空間的背景資產 ----------

/** 主範例加一個同一個空間的深夜場景 S02，並讓最後兩鏡移到 S02。 */
const nightScene = (b) => {
  b.scenes.push({ ...b.scenes[0], id: 'S02', name: '老公寓客廳（深夜）', light: '桌上一盞檯燈的暖黃光，其餘地方很暗', time: '深夜', palette: '暗部偏深藍', detail: undefined });
};

test('H5：space 一字不差的後一個場景，場景定稿圖改成拿前一張定稿圖改光線與時間', (t) => {
  const r = run(t, { editBible: nightScene });
  const md = r.file('settings.md');
  const p = block(md, 'S02　場景定稿圖（由 S01 改）');
  assert.match(p, /^以 圖1（S01 的場景定稿圖）為底圖做圖像編輯，空間格局、門窗、家具、陳設與取景都保持不變，只把光線與時間改成：桌上一盞檯燈的暖黃光/);
  assert.doesNotMatch(p, /老舊公寓的小客廳/); // 不從文字重新生成
  assert.doesNotMatch(p, /陳設的變化/); // 沒有自己的 detail：沿用 S01 的
  assert.match(p, /S01 的場景定稿圖/);
  // S01 排在 S02 前面，先做
  assert.ok(md.indexOf('### S01　場景定稿圖') < md.indexOf('### S02　場景定稿圖'));
  // 第一個場景照舊從文字生成
  assert.match(block(md, 'S01　場景定稿圖'), /^老舊公寓的小客廳/);
  assert.match(r.file('assets.csv'), /"S02","場景定稿圖（由 S01 改）"/);
});

test('H5：同一個空間的場景寫了不一樣的 detail，算陳設的變化；沿用前一個場景的 detail 時不提示缺 detail', (t) => {
  const a = run(t, { editBible: (b) => { nightScene(b); b.scenes[1].detail = '桌上散著幾個外賣盒'; } });
  assert.match(block(a.file('settings.md'), 'S02　場景定稿圖（由 S01 改）'), /。陳設的變化：桌上散著幾個外賣盒。$/);
  const b = run(t, { editBible: nightScene, editEp: (e) => { e.shots.slice(-2).forEach((s) => { s.scene = 'S02'; delete s.setup; s.bg = '窗邊的木桌'; }); } });
  assert.doesNotMatch(b.checks, /detail：這一集用到的 .*S02/);
});

test('H5：space 開頭一樣、後面不一樣時提示（同一個地方要一字不差）', (t) => {
  const r = run(t, { editBible: (b) => { nightScene(b); b.scenes[1].space += '，牆角多了一盞落地燈'; } });
  assert.match(r.checks, /\[提示\] S02\.space：space 的開頭和 S01 一樣（「老舊公寓的小客廳」），後面卻不一樣/);
  assert.match(block(r.file('settings.md'), 'S02　場景定稿圖'), /^老舊公寓的小客廳/); // 認不出來：照舊從文字生成
});

test('H5：機位背景圖寫明和場景定稿圖是同一個空間，並列出那張定稿圖當參考', (t) => {
  const r = run(t);
  const md = r.file('EP01-storyboard.md');
  const grid = block(md, 'S01　EP01 場景九宮格');
  assert.match(grid, /^以已定稿的圖1（S01 場景定稿圖）/);
  assert.equal((grid.match(/^\d\. /gm) || []).length, 9);
  for (const [i, id] of ['S01-A', 'S01-B', 'S01-C'].entries()) {
    const row = md.split('\n').find(line => line.startsWith('| ' + id + ' |'));
    assert.ok(row.includes('S01 EP01 場景九宮格 第 ' + (i + 1) + ' 格'));
  }
  assert.match(r.file('EP01-assets.csv'), /以已定稿的圖1（S01 場景定稿圖）/);
  // 鏡頭的參考圖清單不變：有機位就只掛機位背景圖
  assert.match(md, /參考圖（依這個順序上傳[^\n]*：1\. C01-a 設定圖；2\. S01-A 機位背景圖；3\. P01 道具圖\n/);
  const en = run(t, { example: 'en-action' });
  assert.match(block(en.file('EP01-storyboard.md'), 'S01　EP01 場景九宮格'), /^Use the approved image 1 \(S01 scene master\)/);
});

// ---------- H6：背景的臨時演員 ----------

const guests = { zh: '背景裡三三兩兩站著穿禮服的賓客', en: 'guests in evening wear standing in small groups in the background' };
// live-action 範例已經填了 extras（S01-A，以及潑酒之後覆寫的 007、008、010）；要看「沒有 extras」的情況時拿掉
const noExtras = (e) => {
  delete setup(e, 'S01-A').extras;
  for (const id of ['EP01-007', 'EP01-008', 'EP01-010']) delete shot(e, id).extras;
};

test('H6：機位的 extras 進這個機位每一鏡的首幀，不進機位背景圖、場景定稿圖與圖生影片的提示詞；鏡頭可以填 false 拿掉', (t) => {
  const r = run(t, {
    example: 'live-action',
    editEp: (e) => {
      setup(e, 'S01-A').extras = guests;
      shot(e, 'EP01-004').extras = false;
    },
  });
  const md = r.file('EP01-storyboard.md');
  const first = block(md, 'EP01-001', '首幀圖像提示詞（中文）');
  assert.match(first, /（背景參照圖\d）。背景裡三三兩兩站著穿禮服的賓客。水晶吊燈/);
  assert.match(block(md, 'EP01-001', '首幀圖像提示詞（English）'), /Guests in evening wear standing in small groups in the background\./);
  assert.match(md.split('### EP01-001')[1].split('首幀圖像提示詞')[0], /- 背景的臨時演員（來自機位）：背景裡三三兩兩站著穿禮服的賓客/);
  assert.match(md.split('### EP01-001')[1].split('首幀圖像提示詞')[0], /背景的臨時演員和同一場的前後鏡一致/);
  assert.doesNotMatch(block(md, 'EP01-001', '影片提示詞（中文）'), /三三兩兩/);
  assert.doesNotMatch(block(md, 'EP01-004', '首幀圖像提示詞（中文）'), /三三兩兩/);
  const settings = r.file('settings.md');
  assert.doesNotMatch(block(settings, 'S01　場景九宮格'), /賓客|guests/);
  assert.doesNotMatch(settings, /三三兩兩/);
  assert.doesNotMatch(r.file('EP01-assets.csv'), /三三兩兩/);
});

test('H6：文字生影片時 extras 進影片提示詞；拉遠的尾幀要擴圖，extras 也寫上', (t) => {
  const a = run(t, { example: 'live-action', editBible: (b) => { b.project.video_mode = 't2v'; }, editEp: (e) => { setup(e, 'S01-A').extras = guests; } });
  assert.match(block(a.file('EP01-storyboard.md'), 'EP01-001', '影片提示詞（中文）'), /背景裡三三兩兩站著穿禮服的賓客/);
  const b = run(t, { example: 'live-action', editEp: (e) => { noExtras(e); setup(e, 'S01-A').extras = guests; shot(e, 'EP01-007').camera = '緩慢拉遠'; } });
  assert.match(block(b.file('EP01-storyboard.md'), 'EP01-007', '尾幀提示詞'), /先向四周擴圖[^\n]*背景裡三三兩兩站著穿禮服的賓客。$/);
  // 直接改首幀的尾幀不再寫一次（首幀裡已經有，寫了工具可能多加人）
  assert.doesNotMatch(block(b.file('EP01-storyboard.md'), 'EP01-008', '尾幀提示詞') || '', /三三兩兩/);
});

test('H6：ambient 寫到人、首幀卻沒有 extras 時，照 ambient 寫在哪一層合併成一筆提示', (t) => {
  const r = run(t, { example: 'live-action', editEp: (e) => { noExtras(e); shot(e, 'EP01-008').ambient = false; } });
  assert.match(r.checks, /\[提示\] S01\.ambient：ambient 寫到了人（「賓客」），會進 EP01-001、EP01-002、EP01-004、EP01-007、EP01-010 的影片提示詞，這幾鏡卻沒有填 extras/);
  // 填了 extras 的鏡頭不算；特寫、插入不套用場景的 ambient，也不算
  const b = run(t, { example: 'live-action', editEp: (e) => { setup(e, 'S01-A').extras = guests; shot(e, 'EP01-002').extras = guests; } });
  assert.doesNotMatch(b.checks, /ambient 寫到了人/);
  // 鏡頭自己的 ambient 寫到人：記在那一鏡
  const c = run(t, { editEp: (e) => { shot(e, 'EP01-004').ambient = '門外樓梯間偶爾有人走過'; } });
  assert.match(c.checks, /\[提示\] EP01-004\.ambient：ambient 寫到了人（「有人」），會進 EP01-004 的影片提示詞/);
  // 「沒有人」不算寫到人
  const d = run(t, { editEp: (e) => { shot(e, 'EP01-004').ambient = '門外的樓梯間沒有人，燈光微微閃動'; } });
  assert.doesNotMatch(d.checks, /ambient 寫到了人/);
});

test('H6：群體角色已經在 cast 裡時，ambient 寫的人就是他們，不提示', (t) => {
  const r = run(t, {
    editBible: (b) => {
      b.characters.push({ id: 'C03', name: '鄰居們', tag: '三個穿睡衣的鄰居', group: 3, minor: true, look: '三個四十多歲的男女', variants: [{ id: 'C03-a', outfit: '睡衣' }] });
    },
    editEp: (e) => {
      setup(e, 'S01-B').ambient = '門外的鄰居探頭張望';
      for (const id of ['EP01-004', 'EP01-007']) shot(e, id).cast.push({ char: 'C03-a', partial: true, pos: '門外的樓梯間，後景' });
    },
  });
  assert.doesNotMatch(r.checks, /ambient 寫到了人/);
});

test('H6：負面詞擋了「多餘的人」，又有鏡頭要臨時演員，會提示（通用、影片、這一鏡的負面詞）', (t) => {
  const r = run(t, {
    example: 'live-action',
    editBible: (b) => { b.project.negative_global = { zh: '浮水印，多餘的人', en: 'watermark, extra people' }; b.project.negative_video = { zh: '閃爍，路人', en: 'flicker, passers-by' }; },
    editEp: (e) => { setup(e, 'S01-A').extras = guests; shot(e, 'EP01-001').negative = { zh: '人群', en: 'crowds' }; },
  });
  assert.match(r.checks, /\[提示\] project\.negative_global：負面詞寫了「多餘的人」，EP01-001、EP01-002、EP01-004、EP01-007、EP01-008、EP01-010 卻有背景的臨時演員/);
  assert.match(r.checks, /\[提示\] project\.negative_video：負面詞寫了「路人」/);
  assert.match(r.checks, /\[提示\] EP01-001\.negative：負面詞寫了「人群」，EP01-001 卻有/);
  // 「多餘的手指」不算；影片負面詞有「多出來的人」，一加 extras 就會提示
  const crowdNeg = (bb) => { bb.project.negative_video = { zh: '閃爍，多出來的人', en: 'flicker, extra people' }; };
  const b = run(t, { example: 'live-action', editBible: crowdNeg, editEp: (e) => { setup(e, 'S01-A').extras = guests; } });
  assert.doesNotMatch(b.checks, /negative_global：負面詞寫了/);
  assert.match(b.checks, /\[提示\] project\.negative_video：負面詞寫了「多出來的人」/);
  assert.doesNotMatch(run(t, { example: 'live-action', editBible: crowdNeg, editEp: noExtras }).checks, /負面詞寫了/); // 沒有 extras 就不提示
  assert.doesNotMatch(run(t, { example: 'live-action' }).checks, /負面詞寫了/); // 範例改寫成「人物憑空出現或消失」，有 extras 也不提示
});

test('H6：extras 是認得的欄位，片段照樣檢查', (t) => {
  const r = run(t, { example: 'live-action', editEp: (e) => { setup(e, 'S01-A').extras = '背景裡站著賓客'; shot(e, 'EP01-002').extras = { zh: '幾個賓客' }; } });
  assert.doesNotMatch(r.checks, /不認得「extras」/);
  assert.match(r.checks, /S01-A\.extras：提示詞語言包含 en，但這一段只有中文/);
  assert.match(r.checks, /EP01-002\.extras：提示詞語言包含 en，但這一段沒有 en 的寫法/);
});

// ---------- M9：看不到的光源 ----------

test('M9：沒有機位、自己寫了 bg 的鏡頭，場景的光提到的光源不在 bg 裡，會提示', (t) => {
  // 範例的 004 寫了自己的 light；這裡拿掉，看場景的光
  const r = run(t, { example: 'creature-fx', editEp: (e) => { delete shot(e, 'EP01-004').light; } });
  assert.match(r.checks, /\[提示\] EP01-004：這一鏡的 bg 看不到「窗、吊燈」，用的卻是場景的光/);
  // 自己寫了 light、或 bg 看得到那個光源，就不提示
  const b = run(t, { example: 'creature-fx', editEp: (e) => { shot(e, 'EP01-004').light = '櫃台那邊的暖光從畫面外照在門框上'; } });
  assert.doesNotMatch(b.checks, /EP01-004：這一鏡的 bg 看不到/);
  const m = run(t);
  assert.doesNotMatch(m.checks, /EP01-003：這一鏡的 bg 看不到/); // 主範例 003 的 bg 有窗框
});

test('M9：插入、特寫、大特寫只帶場景 light 的第一句；遠處的描述不帶', (t) => {
  // 範例的 005 寫了自己的 light、002 改用機位的光；這裡拿掉，看場景的光
  const r = run(t, { example: 'live-action', editEp: (e) => { delete shot(e, 'EP01-005').light; delete shot(e, 'EP01-002').setup; } });
  const md = r.file('EP01-storyboard.md');
  const p = block(md, 'EP01-005', '首幀圖像提示詞（中文）');
  assert.match(p, /水晶吊燈的暖黃光從上方柔和地灑下，晚上/);
  assert.doesNotMatch(p, /門外的走廊較暗/);
  assert.doesNotMatch(block(md, 'EP01-005', '首幀圖像提示詞（English）'), /corridor/);
  // 中景以外照樣帶整句
  assert.match(block(md, 'EP01-002', '首幀圖像提示詞（中文）'), /門外的走廊較暗/);
  // 特寫只查第一句：第一句的光源不在 bg 裡才提示
  assert.match(r.checks, /\[提示\] EP01-005：這一鏡的 bg 看不到「吊燈」，用的卻是場景的光（「水晶吊燈的暖黃光從上方柔和地灑下」）/);
});

// ---------- M14：光的方向只寫在 desc ----------

test('M14：機位 desc 寫了光從畫面哪一邊來、light 卻沒寫方向，會提示；light 寫了就不提示', (t) => {
  const r = run(t, { editEp: (e) => { setup(e, 'S01-A').desc += '，光從畫面右邊的窗戶照進來'; } });
  assert.match(r.checks, /\[提示\] S01-A：desc 寫了光從畫面哪一邊來（「光從畫面右邊的窗戶照進來」），light 卻沒有寫方向/);
  const b = run(t, { editEp: (e) => { const u = setup(e, 'S01-A'); u.desc += '，光從畫面右邊的窗戶照進來'; u.light = '暖橘色的光從畫面右側的窗戶斜照進來，室內其餘地方偏暗'; } });
  assert.doesNotMatch(b.checks, /desc 寫了光從畫面哪一邊來/);
  // 人物的左右不是光的方向
  const c = run(t);
  assert.doesNotMatch(c.checks, /desc 寫了光從畫面哪一邊來/);
});

// ---------- M20：「人的正面」 ----------

test('M20：機位的 light 寫「人的正面」會警告；「驚人的」「無人的」「人行道」不算', (t) => {
  const r = run(t, { editEp: (e) => { setup(e, 'S01-B').light = '暖橘色的斜光從鏡頭這一側照過來，打亮門框與人的正面'; } });
  assert.match(r.checks, /\[警告\] S01-B\.light：機位的 light 寫到了人（「人的」）/);
  const b = run(t, { editEp: (e) => { setup(e, 'S01-B').light = '驚人的亮光從無人的樓梯間照進來，照在人行道般窄的玄關'; } });
  assert.doesNotMatch(b.checks, /寫到了人/);
  // 範例改過了：主範例沒有這個警告
  assert.doesNotMatch(run(t).checks, /寫到了人/);
});

// ---------- M21：9:16 的全景並排雙人 ----------

test('M21：9:16 的全景、中全景並排兩個人也提示；有縱深、三個人以上（不是雙人鏡頭）、器物不算', (t) => {
  // 範例的 002 已經改成越過沈知意肩膀的縱深；這裡還原成改之前並排的雙人全景
  const sideBySide = (e) => {
    const s = shot(e, 'EP01-002');
    s.type = '雙人';
    s.cast = [
      { char: 'C01-a', facing: '側面朝右', pos: { zh: '站在畫面左側，剛走進敞開的木門', en: 'standing on the left of the frame, just inside the open wooden doors' }, gaze: { zh: '平視對面的女子', en: 'looking levelly at the woman opposite' }, hands: { zh: '雙手自然垂在身側', en: 'both hands relaxed at her sides' }, face: { zh: '眼神平穩，下顎放鬆，嘴唇閉著', en: 'steady gaze, relaxed jaw, lips closed' } },
      { char: 'C02-a', facing: '側面朝左', pos: { zh: '站在畫面右側，攔在她面前一步遠', en: 'standing on the right of the frame, blocking her way a step away' }, gaze: { zh: '盯著對面的女子', en: 'staring at the woman opposite' }, hands: { zh: '右手端著{P01}，左手扠在腰上', en: 'right hand holding {P01}, left hand on her hip' }, face: { zh: '一邊嘴角上揚，眼睛微微瞇起', en: 'one corner of her mouth lifted, eyes slightly narrowed' } },
    ];
  };
  const r = run(t, { example: 'live-action', editEp: sideBySide });
  assert.match(r.checks, /\[提示\] EP01-002：9:16 的全景裡並排兩個人/);
  assert.doesNotMatch(run(t, { example: 'live-action' }).checks, /EP01-002：9:16/); // 範例本身：過肩的縱深
  const depth = run(t, { example: 'live-action', editEp: (e) => { sideBySide(e); shot(e, 'EP01-002').cast[1].pos = { zh: '站在畫面右側後景，攔在門口', en: 'in the right background, blocking the doorway' }; } });
  assert.doesNotMatch(depth.checks, /EP01-002：9:16/);
  // 茶壺（器物）不算一個人
  const fx = run(t, { example: 'creature-fx' });
  assert.doesNotMatch(fx.checks, /EP01-002：9:16/);
  // 三個人的全景不是雙人鏡頭就不提示；寫成雙人鏡頭才算
  const three = (type) => (e) => {
    sideBySide(e);
    const s = shot(e, 'EP01-002');
    s.type = type;
    s.cast.push({ char: 'C03-a', facing: { zh: '正面', en: 'front' }, pos: { zh: '站在畫面中間', en: 'in the middle of the frame' }, gaze: { zh: '看著兩人', en: 'watching them' }, hands: { zh: '雙手垂在身側', en: 'hands at his sides' }, face: { zh: '眉頭微皺', en: 'brows drawn' } });
  };
  assert.doesNotMatch(run(t, { example: 'live-action', editEp: three('群像') }).checks, /EP01-002：9:16/);
  assert.match(run(t, { example: 'live-action', editEp: three('雙人') }).checks, /EP01-002：9:16 的全景裡並排兩個人/);
});

// ---------- 機位背景圖的景深字眼 ----------

test('機位背景圖：中文的「；、」也切開，「略為虛化」「模糊成一片光斑」「虛焦」都拿掉，其他標點不變', (t) => {
  const r = run(t, { editEp: (e) => { setup(e, 'S01-A').bg = '背景是窗邊的木桌與窗戶；窗外略為虛化、遠處的路燈模糊成一片光斑、木地板，背景虛焦的走廊，淺景深'; } });
  const p = block(r.file('EP01-storyboard.md'), 'S01　EP01 場景九宮格').match(/^1\. (.+)$/m)[1];
  assert.match(p, /^窗邊的木桌與窗戶；遠處的路燈、木地板，走廊，窗台上/);
  assert.doesNotMatch(p, /虛化|虛焦|模糊|光斑|淺景深|背景是/);
});

test('機位背景圖：英文連同副詞拿掉（softly blurred），也認得 background out of focus、blurred background、bokeh', (t) => {
  const r = run(t, {
    example: 'en-action',
    editEp: (e) => { setup(e, 'S01-A').bg = 'a narrow lane, softly blurred warm bulbs overhead, background out of focus, blurred background, the far end slightly out of focus, softly out of focus, warm bokeh lights, bokeh, shallow depth of field'; },
  });
  const p = block(r.file('EP01-storyboard.md'), 'S01　EP01 場景九宮格').match(/^1\. (.+)$/m)[1]; // bg 與 detail 那一句
  assert.match(p, /^a narrow lane, warm bulbs overhead, the far end, warm lights, /i);
  assert.doesNotMatch(p, /blur|focus|bokeh|softly|depth of field/i);
});

// ---------- 舊清單第 52 項：道具圖 ----------

test('#52：道具圖的 detail 第一句和 desc 同一個名詞時只留多出來的修飾，不重複', (t) => {
  const r = run(t);
  const p = block(r.file('settings.md'), 'P01　道具圖');
  assert.match(p, /^一個沒有拆開的白色信封，長方形，紙面有一道對摺過的摺痕/);
  assert.doesNotMatch(p, /白色信封[^。]*白色信封/);
  // 英文一樣
  const en = run(t, {
    example: 'en-action',
    editBible: (b) => { b.props[0].desc = 'a battered pale-blue biscuit tin'; b.props[0].detail = 'a square pale-blue biscuit tin, about twenty centimetres across'; },
  });
  assert.match(block(en.file('settings.md'), 'P01　道具圖'), /^A battered pale-blue biscuit tin, square, about twenty centimetres across\./);
  // 第一句是另一樣東西時照樣保留
  const keep = run(t, { editBible: (b) => { b.props[0].detail = '裡面裝著另一個信封，紙面有摺痕'; } });
  assert.match(block(keep.file('settings.md'), 'P01　道具圖'), /^一個沒有拆開的白色信封，裡面裝著另一個信封，紙面有摺痕/);
});

test('#52：道具狀態圖寫明只改狀態寫到的部位；和 desc 只差中間一段時，寫出改哪一段', (t) => {
  const r = run(t, { editBible: (b) => { b.props[0].states = { 拆開: '一個封口翻起的白色信封', 皺: '一團揉皺的紙' }; } });
  const md = r.file('settings.md');
  assert.match(block(md, 'P01　道具圖・拆開'), /^以 圖1（P01 的道具圖）為底圖做圖像編輯，只把「沒有拆開」改成「封口翻起」，其他部分（大小、形狀、材質、顏色與角度）保持不變。改完是：一個封口翻起的白色信封。$/);
  assert.match(block(md, 'P01　道具圖・皺'), /^以 圖1（P01 的道具圖）為底圖做圖像編輯，只改下面這句寫到的部位，其他部分（大小、形狀、材質、顏色與角度）保持不變。改完是：一團揉皺的紙。$/);
  const en = run(t, { example: 'en-action' });
  assert.match(block(en.file('settings.md'), 'P01　道具圖・凹痕'), /^Edit image 1 \(the P01 prop image\): change only the parts this description mentions and keep everything else \(size, shape, materials, colours and angle\) unchanged\. Result: /);
  const en2 = run(t, { example: 'en-action', editBible: (b) => { b.props[0].states = { 凹痕: 'a dented pale-blue biscuit tin' }; b.props[0].desc = 'a battered pale-blue biscuit tin'; } });
  assert.match(block(en2.file('settings.md'), 'P01　道具圖・凹痕'), /change only "battered" to "dented"/);
});

test('改陳設的場景編輯不可同時鎖死陳設，兩種語言和編號引用一致', t=>{
  const editBible=b=>{
    const base=b.scenes[0];
    b.scenes.push({...base,id:'S02',name:'散場之後',detail:{zh:'桌上只留一把舊扇',en:'A single worn fan lies on the table'}});
  };
  const r=run(t,{example:'live-action',editBible});
  for(const output of ['settings.md','assets.csv']){
    const values=r.file(output).split('\n').filter(l=>/桌上只留一把舊扇|A single worn fan/.test(l));
    assert.ok(values.some(x=>x.includes('S01')&&x.includes('桌上只留一把舊扇')));
    assert.ok(values.some(x=>x.includes('S01')&&x.includes('A single worn fan')));
    for(const line of values){
      assert.doesNotMatch(line,/只把光線|陳設與取景都保持不變|change only the light|fittings and framing unchanged/);
    }
  }
});
