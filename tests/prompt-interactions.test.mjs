// 2026-11-28 合併後審查（f-review）找到的問題：表情子句、眼睛按人判斷、背景圖的景深字眼、原生音訊誰不開口、
// 身高、結束時的發光、表情組圖格數、非人外貌的誤報、背面的記號、工具限制、環境動態、擴圖的人、驗收重點、
// 頭身比、影片的參考圖寫法、道具收走、色票，以及幾段文件。
// 寫法同 people-prompts.test.mjs：拿一個範例，改掉某些欄位（要用到的欄位都在這裡寫明，不依賴範例的內容），跑腳本，看產出。
// 執行：node --test（需要 Node 18 以上）
import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyExampleProductionDocuments } from './helpers/example-production-documents.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.join(ROOT, 'plugin', 'shared');
const SCRIPT = path.join(SHARED, 'scripts', 'build_storyboard.mjs');
const EXAMPLES = exampleRoot;
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const doc = (name) => fs.readFileSync(path.join(SHARED, name), 'utf8').replace(/\r\n/g, '\n');

/** 複製範例（'' 是主範例）到暫存資料夾，改完再跑。 */
function run(t, { example = '', editBible, editEp } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-r1128f-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = readJson(path.join(EXAMPLES, example, 'bible.json'));
  const ep = readJson(path.join(EXAMPLES, example, 'EP01.json'));
  copyExampleProductionDocuments(path.join(EXAMPLES, example), dir, bible.project);
  if (editBible) editBible(bible);
  if (editEp) editEp(ep);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
  const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const file = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8').replace(/\r\n/g, '\n');
  return { checks: r.stdout.split('檢查：')[1] || '', md: file('EP01-storyboard.md'), settings: file('settings.md') };
}
/** 分鏡表裡某一鏡、某一種提示詞（獨立成行的標題下的第一個程式碼區塊）。 */
function promptOf(md, id, head) {
  const sec = md.split(`### ${id}\n`)[1].split('\n### ')[0];
  const at = sec.split('\n').findIndex((l) => l.startsWith(head));
  if (at < 0) return null;
  return sec.split('\n').slice(at).join('\n').split('```text\n')[1].split('\n```')[0];
}
const sectionOf = (md, id) => md.split(`### ${id}\n`)[1].split('\n### ')[0];
/** settings.md 裡某一張資產圖的提示詞（標題開頭是「### 編號　種類」）。 */
const assetOf = (settings, head) => settings.split(`### ${head}`)[1].split('```text\n')[1].split('\n```')[0];
// Legacy cameras retain their background descriptions in the corresponding grid cell.
const firstGridCell = md => md.match(/^1\. (.+)$/m)[1];
const shot = (ep, id) => ep.shots.find((s) => s.id === id);
const char = (b, id) => b.characters.find((c) => c.id === id);

// ---------- 1：文字生影片的影片提示詞也拿掉打架的嘴唇子句 ----------

test('1：t2v 的影片提示詞拿掉和嘴唇那一句打架的子句，首幀照舊寫完整的 face', (t) => {
  const quiet = (s) => { s.motion = '黑髮及肩的年輕女子看著前景的人，頭部保持穩定'; s.end = '黑髮及肩的年輕女子視線垂下'; };
  const dub = run(t, {
    editBible: (b) => { Object.assign(b.project, { video_mode: 't2v', audio_plan: '後配口型' }); },
    editEp: (e) => {
      const s = shot(e, 'EP01-006'); quiet(s); s.cast[1].face = '眼眶微紅，嘴唇微張';
      shot(e, 'EP01-008').refs.push(s.id + ' 的首幀圖');
    },
  });
  const v = promptOf(dub.md, 'EP01-006', '影片提示詞');
  assert.match(v, /半側面朝畫面右，眼眶微紅，坐在/);
  assert.doesNotMatch(v, /嘴唇微張/);
  assert.match(v, /嘴唇保持閉合/);
  assert.match(promptOf(dub.md, 'EP01-006', '首幀圖像提示詞'), /眼眶微紅，嘴唇微張/);

  const native = run(t, {
    editBible: (b) => { Object.assign(b.project, { video_mode: 't2v', audio_plan: '原生音訊' }); },
    editEp: (e) => { const s = shot(e, 'EP01-006'); quiet(s); s.cast[1].face = '眼眶微紅，嘴唇自然閉合'; },
  });
  const nv = promptOf(native.md, 'EP01-006', '影片提示詞');
  assert.match(nv, /眼眶微紅/);
  assert.doesNotMatch(nv, /嘴唇自然閉合/);
  assert.match(nv, /黑髮及肩的年輕女子開口，很輕，句尾幾乎聽不見：“我怕裡面寫的是真的”/);
});

// ---------- 2：眼睛有沒有變化按人判斷；門「關閉」不是閉眼 ----------

test('2：motion 寫背對鏡頭的人閉眼，另一個人的表情延續照樣帶眼睛（中英都是）', (t) => {
  const r = run(t, {
    example: 'live-action',
    editEp: (e) => {
      const s = shot(e, 'EP01-004');
      s.size = '中景';
      s.cast[1].face = { zh: '咬著下唇，眼神發狠', en: 'biting her lower lip, eyes hard' };
      // end 不寫表情變化，表情延續句才會出現（不依賴範例的 end）
      s.end = { zh: '栗色大波浪長髮的年輕女子手中的杯子空了，手腕停在往前甩出去的位置', en: "the glass in the young woman's hand is empty, her wrist stopped at the end of the flick" };
      s.motion = {
        zh: '栗色大波浪長髮的年輕女子手腕一甩，杯中的香檳整片潑向黑色及肩直髮的高瘦女子，酒液在白色西裝前襟上濺開；黑色及肩直髮的高瘦女子閉了一下眼，身體沒有後退',
        en: 'the young woman with long chestnut waves flicks her wrist and throws the champagne at the tall slim woman with straight shoulder-length black hair; it splashes across the front of the white jacket; the tall slim woman shuts her eyes for a moment and does not step back',
      };
    },
  });
  assert.match(promptOf(r.md, 'EP01-004', '影片提示詞（中文）'), /栗色大波浪長髮的年輕女子的表情維持首幀的樣子：咬著下唇，眼神發狠/);
  assert.match(promptOf(r.md, 'EP01-004', '影片提示詞（English）'), /holds the expression from the first frame: biting her lower lip, eyes hard/);
});

test('2：「身後的門慢慢關閉」不算閉眼；寫明這個人閉上眼睛才拿掉他的眼睛', (t) => {
  const edit = (motion, end) => (e) => {
    const s = shot(e, 'EP01-007');
    Object.assign(s, { size: '中景', motion, end });
    s.cast[0].face = '眼睛半睜，眉頭仍微微皺著，嘴唇自然閉合';
  };
  const door = run(t, { editEp: edit('身後的門慢慢關閉，短髮戴眼鏡的高個男子站著沒有動', '門關閉了') });
  assert.match(promptOf(door.md, 'EP01-007', '影片提示詞'), /表情維持首幀的樣子：眼睛半睜，眉頭仍微微皺著，嘴唇自然閉合/);
  const shut = run(t, { editEp: edit('短髮戴眼鏡的高個男子站著沒有動，慢慢閉上眼睛', '短髮戴眼鏡的高個男子閉著眼睛') });
  const p = promptOf(shut.md, 'EP01-007', '影片提示詞');
  assert.match(p, /表情維持首幀的樣子：眉頭仍微微皺著，嘴唇自然閉合/);
  assert.doesNotMatch(p, /眼睛半睜/);
});

// ---------- 3：機位背景圖不把霧、朦朧當景深 ----------

test('3：機位背景圖留著「朦朧」「hazy」；「模糊」拿掉後不留殘缺的詞', (t) => {
  const zh = run(t, { editEp: (e) => { e.setups[0].bg = '窗外是霧氣朦朧的河岸，遠處的山影模糊，輪廓模糊的老樹，山的輪廓有點模糊，略為模糊的窗框'; } });
  const p = firstGridCell(zh.md);
  assert.match(p, /窗外是霧氣朦朧的河岸，遠處的山影，輪廓模糊的老樹，山，窗框/);
  const en = run(t, { example: 'en-action', editEp: (e) => { e.setups[0].bg = 'a hazy riverbank, distant hills slightly out of focus, softly blurred bulbs'; } });
  assert.match(firstGridCell(en.md), /a hazy riverbank, distant hills, bulbs/i);
});

// ---------- 4：原生音訊、背景有臨時演員時點名入鏡的人 ----------

test('4：原生音訊的鏡頭有 extras 時，不說「畫面裡的人沒有說話」，改成點名入鏡的角色', (t) => {
  const r = run(t, {
    editBible: (b) => { b.project.audio_plan = '原生音訊'; },
    editEp: (e) => {
      const s7 = shot(e, 'EP01-007');
      Object.assign(s7, { line: null, extras: '門外樓梯間有兩個鄰居經過' });
      const s5 = shot(e, 'EP01-005');
      s5.extras = '窗外的巷子裡有路人走過';
      Object.assign(s5.cast[0], { partial: false, facing: '半側朝左', face: '嘴唇自然閉合' });
    },
  });
  const p7 = promptOf(r.md, 'EP01-007', '影片提示詞');
  assert.match(p7, /短髮戴眼鏡的高個男子沒有說話/);
  assert.doesNotMatch(p7, /畫面裡的人/);
  assert.match(promptOf(r.md, 'EP01-005', '影片提示詞'), /短髮戴眼鏡的高個男子和黑髮及肩的年輕女子都沒有說話/);

  const en = run(t, { example: 'en-action', editEp: (e) => { Object.assign(shot(e, 'EP01-007'), { line: null, extras: 'a few shoppers pass behind the carts' }); } });
  const ep = promptOf(en.md, 'EP01-007', '影片提示詞');
  assert.match(ep, /The tall man in the green raincoat and the girl with the short black bob are not speaking\./);
  assert.doesNotMatch(ep, /No one in frame/);
});

// ---------- 5：說話的人不在畫面裡的「對白」不寫進原生音訊 ----------

test('5：原生音訊，說「對白」的人不在 cast 裡或只有背影：不寫 says，畫面裡的人沒有說話', (t) => {
  const r = run(t, {
    editBible: (b) => { b.project.audio_plan = '原生音訊'; },
    editEp: (e) => {
      Object.assign(shot(e, 'EP01-007'), { duration: 3, extras: false, line: { type: '對白', who: 'C01', text: '你說話啊。', tone: '很輕' } });
      Object.assign(shot(e, 'EP01-005'), { line: { type: '對白', who: 'C02', text: '你還沒拆？', tone: '低聲' } });
    },
  });
  const p7 = promptOf(r.md, 'EP01-007', '影片提示詞');
  assert.doesNotMatch(p7, /說：/);
  assert.match(p7, /畫面裡的人沒有說話/);
  assert.match(r.checks, /EP01-007：這句是「對白」，但說話的 C01 沒有正面入鏡/);
  const p5 = promptOf(r.md, 'EP01-005', '影片提示詞');
  assert.doesNotMatch(p5, /說：|其他人沒有說話/);
  assert.match(p5, /畫面裡的人沒有說話/);
  // 台詞照樣進表格
  assert.match(r.md, /^\| EP01-007 \|.*對白 林晚：「你說話啊。」/m);
});

// ---------- 6：不是人的形態不帶角色的身高 ----------

test('6：異獸形態（有自己 look）的鏡頭與設定圖不帶角色的人形身高；形態可以寫自己的 stature', (t) => {
  const edit = (own) => ({
    example: 'creature-fx',
    editBible: (b) => {
      char(b, 'C02').stature = '身高約一百七十公分';
      char(b, 'C01').stature = '身高約一百七十五公分';
      if (own) char(b, 'C02').variants.find((v) => v.id === 'C02-b').stature = '肩高約一百二十公分';
    },
    editEp: (e) => { const s = shot(e, 'EP01-002'); s.size = '全景'; s.cast = [s.cast.find((x) => x.char === 'C01-a'), { char: 'C02-b', facing: '半側朝左', pos: '站在畫面右側的門口', gaze: '看著青年' }]; },
  });
  const r = run(t, edit(false));
  const p = promptOf(r.md, 'EP01-002', '首幀圖像提示詞');
  assert.match(p, /身高約一百七十五公分/);
  assert.doesNotMatch(p, /身高約一百七十公分/);
  assert.doesNotMatch(assetOf(r.settings, 'C02-b　設定圖'), /身高約一百七十公分/);
  assert.match(assetOf(r.settings, 'C02-a　設定圖'), /身高約一百七十公分/);
  const own = run(t, edit(true));
  assert.match(promptOf(own.md, 'EP01-002', '首幀圖像提示詞'), /肩高約一百二十公分/);
  assert.match(assetOf(own.settings, 'C02-b　設定圖'), /肩高約一百二十公分/);
});

// ---------- 7：沒有尾幀時「結束時」也接上結束狀態的發光 ----------

test('7：t2v 的「結束時」接上 end 換到的特效狀態的發光', (t) => {
  const r = run(t, {
    example: 'creature-fx',
    editBible: (b) => {
      b.project.video_mode = 't2v';
      const f = b.effects.find((x) => x.id === 'F02');
      Object.assign(f, { light: '印記在掌心周圍映出一圈淡金色的光', light_states: { 花苞: '印記在掌心映出一點微弱的淡金色光' } });
    },
    editEp: (e) => {
      const s = shot(e, 'EP01-008');
      s.end = '掌心的印記變成{F02:半開}';
      s.fx = [{ id: 'F02', state: '花苞', pos: '印在左手掌心正中' }];
    },
  });
  assert.match(promptOf(r.md, 'EP01-008', '影片提示詞'), /結束時：掌心的印記變成[^。]*半開[^。]*（圖\d），印記在掌心周圍映出一圈淡金色的光。/);
});

// ---------- 8：表情組圖的格數 ----------

test('8：expressions 有「；」就用「；」分格，一個表情裡的「、」不算；沒有「；」才用頓號', (t) => {
  const r = run(t, {
    editBible: (b) => {
      char(b, 'C02').expressions = '平靜；眉頭微皺、嘴唇抿緊的擔心；嘴角微微上揚的安撫';
      char(b, 'C01').expressions = '平靜、微笑、難過、生氣';
    },
  });
  assert.match(assetOf(r.settings, 'C02　表情組圖'), /共三格/);
  assert.match(assetOf(r.settings, 'C01　表情組圖'), /共四格/);
});

// ---------- 9：「一頭短髮」「一把年紀」不是動物 ----------

test('9：look 以「一頭…髮」「一隻眼」「一把年紀」開頭不提示不是人；「一頭灰狼」照樣提示', (t) => {
  const r = run(t, {
    editBible: (b) => {
      char(b, 'C02').look = '一頭蓬亂黑色短髮的男性，二十五歲左右，細框圓眼鏡';
      char(b, 'C01').look = '一把年紀的女性，鵝蛋臉';
    },
  });
  assert.doesNotMatch(r.checks, /看起來不是人/);
  const eye = run(t, { editBible: (b) => { char(b, 'C01').look = '一隻眼睛蒙著黑色眼罩的女性，鵝蛋臉'; } });
  assert.doesNotMatch(eye.checks, /看起來不是人/);
  const wolf = run(t, { editBible: (b) => { char(b, 'C01').look = '一頭灰狼，毛色偏深'; } });
  assert.match(wolf.checks, /C01：look 以「一頭」開頭，看起來不是人/);
});

// ---------- 10：背面看得到後頸的記號 ----------

test('10：背對鏡頭只拿掉臉上的記號，後頸的記號照寫', (t) => {
  const r = run(t, {
    editBible: (b) => { char(b, 'C02').marks = '後頸有一道淺疤，左眉尾有一顆小痣'; },
    editEp: (e) => { Object.assign(shot(e, 'EP01-005').cast[0], { partial: false, facing: '背面' }); },
  });
  const p = promptOf(r.md, 'EP01-005', '首幀圖像提示詞');
  assert.match(p, /後頸有一道淺疤/);
  assert.doesNotMatch(p, /左眉尾/);
  assert.match(r.checks, /記號「左眉尾有一顆小痣」在 [^\n]*EP01-005/);
  assert.doesNotMatch(r.checks, /記號「後頸有一道淺疤」/);
});

// ---------- 11：首幀的組合順序寫齊 ----------

test('11：prompt-writing.md「腳本怎麼組合」的首幀順序寫到過肩鏡頭、前一鏡的畫面參照與 refs 的其他圖', () => {
  const line = doc('production/prompt-writing.md').split('\n').find((l) => l.startsWith('- **首幀圖像**'));
  assert.match(line, /構圖與光線參照圖N/);
  assert.match(line, /背景與光線參照圖N/);
  assert.match(line, /另外參照圖N/);
  assert.match(line, /過肩鏡頭的「怎麼拍」改排在最前面/);
  // 寫的順序和腳本一致：過肩鏡頭景別在最前面，參照在光線後面、景別前面
  assert.ok(line.indexOf('`palette`') < line.indexOf('構圖與光線參照圖N') && line.indexOf('構圖與光線參照圖N') < line.indexOf('怎麼拍（') && line.indexOf('怎麼拍（') < line.indexOf('另外參照圖N'));
});

// ---------- 12：設定表的工具限制逐項列出 ----------

test('12：設定表的「工具限制」列出做不好、做得到與還沒填的項目', (t) => {
  const r = run(t, { editBible: (b) => { Object.assign(b.project, { image_tool: '即夢圖像', video_tool: '可靈', tool_limits: { text: true, fast_motion: false } }); } });
  assert.match(r.settings, /工具做不好：快速動作；做得到：畫面文字；還沒填：複雜運鏡、負面詞欄位（不限制）/);
  const all = run(t, { editBible: (b) => { Object.assign(b.project, { image_tool: '即夢圖像', video_tool: '可靈', tool_limits: { text: true, fast_motion: true, complex_camera: true, negative: true } }); } });
  assert.match(all.settings, /做得到：畫面文字、快速動作、複雜運鏡、負面詞欄位/);
  assert.doesNotMatch(all.settings, /還沒填：/);
});

// ---------- 13：bg 看不到 ambient 寫的東西 ----------

test('13：自己寫了 bg 的鏡頭沿用場景的 ambient，bg 卻看不到它寫的窗、燈：提示', (t) => {
  const edit = (bg, ambient) => ({
    editBible: (b) => { b.scenes[0].ambient = '窗外的雨絲斜斜落下，竹燈罩輕輕晃動'; },
    editEp: (e) => { const s = shot(e, 'EP01-003'); s.bg = bg; delete s.ambient; if (ambient !== undefined) s.ambient = ambient; },
  });
  const r = run(t, edit('背景是虛化的白牆'));
  assert.match(r.checks, /\[提示\] EP01-003：這一鏡的 bg 看不到「窗、燈」，沿用的卻是場景的 ambient/);
  assert.doesNotMatch(run(t, edit('背景是虛化的窗框與窗邊的檯燈')).checks, /EP01-003：這一鏡的 bg 看不到「[^」]*」，沿用的卻是/);
  assert.doesNotMatch(run(t, edit('背景是虛化的白牆', false)).checks, /EP01-003：這一鏡的 bg 看不到「[^」]*」，沿用的卻是/);
  // 只寫燈的光，不寫燈在動：光可以從畫面外來
  const light = run(t, { editBible: (b) => { b.scenes[0].ambient = '吊燈的光在牆上微微晃動'; }, editEp: (e) => { shot(e, 'EP01-003').bg = '背景是虛化的白牆'; } });
  assert.doesNotMatch(light.checks, /EP01-003：這一鏡的 bg 看不到「[^」]*」，沿用的卻是/);
});

// ---------- 14：拉遠的 end 寫到 cast 以外的人 ----------

test('14：拉遠露出 cast 裡沒有的人：他的設定圖列在尾幀參考圖，end 裡標上編號（t2v 列在清單最後）', (t) => {
  const edit = (mode, withC01) => ({
    editBible: (b) => { if (mode) b.project.video_mode = mode; },
    editEp: (e) => {
      const s = shot(e, 'EP01-004');
      Object.assign(s, { camera: '緩慢拉遠', end: '取景拉寬到全景，黑髮及肩的年輕女子的背影出現在畫面左側前景' });
      s.last_frame = undefined;
      if (withC01) s.cast.push({ char: 'C01-a', facing: '背面', partial: true, pos: '畫面左側前景' });
    },
  });
  // 圖生影片：尾幀先擴圖，露出來的人照她的設定圖畫（這一集前面她是 C01-a）
  const i2v = run(t, edit('', false));
  const sec = sectionOf(i2v.md, 'EP01-004');
  assert.match(sec, /尾幀參考圖[^\n]*1\. 這一鏡的首幀圖；2\. C01-a 設定圖/);
  assert.match(promptOf(i2v.md, 'EP01-004', '尾幀提示詞'), /黑髮及肩的年輕女子（參照圖2）的背影/);
  // 文字生影片：沒有尾幀，設定圖排在參考圖清單最後，「結束時」指向它
  const t2v = run(t, edit('t2v', false));
  const v = promptOf(t2v.md, 'EP01-004', '影片提示詞');
  const n = sectionOf(t2v.md, 'EP01-004').match(/(\d+)\. C01-a 設定圖/)?.[1];
  assert.ok(n, '參考圖清單要有 C01-a 設定圖');
  assert.match(v, new RegExp(`結束時：[^。]*黑髮及肩的年輕女子（參照圖${n}）`));
  // 已經在 cast 裡（局部入鏡）就照 cast 的參考圖，不再另外列
  assert.doesNotMatch(sectionOf(run(t, edit('', true)).md, 'EP01-004'), /尾幀參考圖[^\n]*C01-a 設定圖/);
});

// ---------- 15、16：文件 ----------

test('15：fields-shots.md 的 partial 說明只露肩背時填片段', () => {
  const row = doc('specifications/fields-shots.md').split('\n').find((l) => l.startsWith('| `partial` |'));
  assert.match(row, /只露肩背時改填片段（「只露出肩背的…」）/);
});

test('16：prompt-writing.md 的 palette 範例不重複 light 已經寫的顏色', () => {
  const rows = doc('production/prompt-writing.md').split('\n').filter((l) => /^\| (陰天的當鋪|雨夜的夜市) \|/.test(l));
  assert.equal(rows.length, 2);
  for (const r of rows) {
    const [, , light, palette] = r.split('|').map((x) => x.trim());
    for (const w of ['灰白', '紅藍', '霓虹']) assert.ok(!(light.includes(w) && palette.includes(w)), `${r} 的 palette 重複了「${w}」`);
  }
});

// ---------- 17：驗收重點不在改了光的鏡頭說光線一致 ----------

test('17：同機位的前一鏡和這一鏡的光不一樣時，驗收重點只說背景一致', (t) => {
  const edit = (light) => ({ editEp: (e) => { const s = shot(e, 'EP01-007'); s.link = '切'; delete s.light; delete s.palette; if (light) s.light = light; const p = shot(e, 'EP01-004'); delete p.light; delete p.palette; } });
  const off = run(t, edit('燈關了，只剩門外樓梯間的微光'));
  assert.match(sectionOf(off.md, 'EP01-007'), /背景和 EP01-004 一致/);
  assert.doesNotMatch(sectionOf(off.md, 'EP01-007'), /背景與光線和 EP01-004/);
  assert.match(sectionOf(run(t, edit('')).md, 'EP01-007'), /背景與光線和 EP01-004 一致/);
});

// ---------- 18：頭像與表情組圖不寫頭身比 ----------

test('18：頭身比只留在全身設定圖，頭像與表情組圖拿掉', (t) => {
  const r = run(t, { editBible: (b) => { char(b, 'C01').look = '二十歲出頭的女性，約七頭身，鵝蛋臉，黑色及肩直髮帶齊瀏海'; } });
  assert.match(assetOf(r.settings, 'C01-a　設定圖'), /約七頭身/);
  assert.doesNotMatch(assetOf(r.settings, 'C01　頭像'), /頭身/);
  assert.doesNotMatch(assetOf(r.settings, 'C01　表情組圖'), /頭身/);
  const en = run(t, { example: 'en-action', editBible: (b) => { char(b, 'C01').look = 'a girl of about sixteen, a head-to-body ratio of about 1:6, round face, chin-length black bob'; } });
  assert.doesNotMatch(assetOf(en.settings, 'C01　頭像'), /head-to-body/);
});

// ---------- 19：t2v 的影片提示詞用影片工具的參考圖寫法 ----------

test('19：video_ref_syntax、video_ref_mode 用於影片參考圖，首幀製圖照 ref_mode、ref_syntax', (t) => {
  const r = run(t, { editBible: (b) => { Object.assign(b.project, { video_mode: 't2v', ref_mode: '參考圖', ref_syntax: '圖{n}', video_ref_syntax: '@图片{n}' }); } });
  assert.match(promptOf(r.md, 'EP01-004', '首幀圖像提示詞'), /圖1中的短髮戴眼鏡的高個男子/);
  const v = promptOf(r.md, 'EP01-004', '影片提示詞');
  assert.match(v, /@图片1中的短髮戴眼鏡的高個男子/);
  assert.doesNotMatch(v, /(^|[^@图片])圖1/);
  assert.match(sectionOf(r.md, 'EP01-004'), /首幀製作用參考圖：1\.[^\n]+\n- 影片製作用參考圖：1\./);
  assert.match(r.settings, /影片提示詞的參考圖模式[^\n]*@图片1/);

  // 首幀用文字模式（Midjourney），影片用參考圖模式：首幀沒有編號，影片有，清單照編號列
  const mix = run(t, { editBible: (b) => { Object.assign(b.project, { video_mode: 't2v', ref_mode: '文字', video_ref_mode: '參考圖', video_ref_syntax: '@图片{n}' }); } });
  assert.doesNotMatch(promptOf(mix.md, 'EP01-004', '首幀圖像提示詞'), /图片|參照圖/);
  assert.match(promptOf(mix.md, 'EP01-004', '影片提示詞'), /@图片1中的/);
  assert.match(sectionOf(mix.md, 'EP01-004'), /- 首幀製作用參考圖：C02-a 設定圖[^\n]+\n- 影片製作用參考圖：1\. /);

  const i2v = run(t, { editBible: (b) => { Object.assign(b.project, { video_ref_mode: '參考圖' }); } });
  assert.match(i2v.checks, /video_ref_mode、video_ref_syntax 只給會指稱參考圖的影片提示詞用/);
  const bad = run(t, { editBible: (b) => { Object.assign(b.project, { video_mode: 't2v', video_ref_mode: '圖片' }); } });
  assert.match(bad.checks, /video_ref_mode 請填「混合」「參考圖」或「文字」/);
});

// ---------- 20：道具收走要和道具在同一個子句 ----------

test('20：continuity 的「收起」寫的是別的東西時，不提示道具被收走', (t) => {
  const edit = (continuity) => ({
    editEp: (e) => {
      for (const id of ['EP01-006', 'EP01-007']) Object.assign(shot(e, id), { motion: '短髮戴眼鏡的高個男子站著沒有動', end: '短髮戴眼鏡的高個男子的眉頭鬆開' });
      shot(e, 'EP01-007').continuity = continuity;
    },
  });
  assert.doesNotMatch(run(t, edit('門已經關上，P01 還在桌上；他把鑰匙收起')).checks, /EP01-007：continuity 寫到 P01/);
  assert.match(run(t, edit('門已經關上，P01 被收進抽屜')).checks, /EP01-007：continuity 寫到 P01（信）被收走或拿出來/);
});

// ---------- 21：色票認得常見的顏色名 ----------

test('21：色票認得燕麥色、焦糖色、oatmeal、taupe 這類顏色', (t) => {
  const r = run(t, { editBible: (b) => { char(b, 'C01').variants[0].outfit = '燕麥色高領毛衣，焦糖色長裙'; } });
  const row = r.settings.split('\n').find((l) => l.startsWith('| C01-a'));
  assert.match(row, /燕麥色高領毛衣、焦糖色長裙/);
  const en = run(t, { example: 'en-action', editBible: (b) => { char(b, 'C01').variants[0].outfit = 'an oatmeal cardigan, taupe trousers'; } });
  assert.match(en.settings.split('\n').find((l) => l.startsWith('| C01-a')), /an oatmeal cardigan; taupe trousers/);
});
