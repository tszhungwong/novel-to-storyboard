// 人物、表情、聲音、角色資產圖（2026-11-28 審查的 H1、M3、M5、M7、M13、M22、M23 與幾項低優先）。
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-a2-'));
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
  return { checks: r.stdout.split('檢查：')[1] || '', file };
}
/** 分鏡表裡某一鏡、某一種提示詞（獨立成行的標題下的第一個程式碼區塊）。 */
function promptOf(md, id, head) {
  const sec = md.split(`### ${id}\n`)[1].split('\n### ')[0];
  const at = sec.split('\n').findIndex((l) => l.startsWith(head));
  if (at < 0) return null;
  return sec.split('\n').slice(at).join('\n').split('```text\n')[1].split('\n```')[0];
}
/** settings.md 裡某一張資產圖的提示詞（標題開頭是「### 編號　種類」）。 */
const assetOf = (settings, head) => settings.split(`### ${head}`)[1].split('```text\n')[1].split('\n```')[0];
const sectionOf = (md, id) => md.split(`### ${id}\n`)[1].split('\n### ')[0];
const shot = (ep, id) => ep.shots.find((s) => s.id === id);
const char = (b, id) => b.characters.find((c) => c.id === id);

// ---------- H1：頭像與表情組圖 ----------

test('H1：頭像與表情組圖保留髮型、只拿掉長度；手、腰帶、圍裙拿掉；巴掌臉、巴掌大不算手', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const s = r.file('settings.md');
  const head = assetOf(s, 'C02　頭像');
  assert.match(head, /銀白色長直髮，頭頂一對銀白色的狐耳/);
  assert.doesNotMatch(head, /垂到腰|身形修長/);
  assert.match(assetOf(s, 'C02　表情組圖'), /銀白色長直髮/);
  // outfit_top 的圍裙與手肘拿掉，上衣留著
  const c01 = assetOf(s, 'C01　頭像');
  assert.match(c01, /灰藍色立領短衫/);
  assert.doesNotMatch(c01, /圍裙|手肘|指節/);
  // 器物的狀態組圖不是半身像，描述照原樣（「巴掌大」不是手）
  assert.match(assetOf(s, 'C03　表情組圖'), /^圖1只用於辨認同一角色與造型，構圖、姿勢及分格依下文。一把巴掌大的紫砂茶壺/);

  const zh = run(t, {
    editBible: (b) => {
      Object.assign(char(b, 'C01'), { look: '二十歲出頭的女性，一張巴掌臉，黑色及腰直髮', marks: '左手掌心有一道細疤' });
      Object.assign(char(b, 'C01').variants[0], { outfit: '米白色高領毛衣，棕色皮腰帶，深灰色長裙，黑色短靴' });
    },
  }).file('settings.md');
  const h = assetOf(zh, 'C01　頭像');
  assert.match(h, /一張巴掌臉，黑色長直髮/);
  assert.match(h, /米白色高領毛衣/);
  assert.doesNotMatch(h, /及腰|腰帶|長裙|短靴|掌心/);

  const en = run(t, {
    editBible: (b) => {
      b.project.prompt_langs = ['en'];
      Object.assign(char(b, 'C01'), {
        look: 'a young woman of about twenty, sharp chin, waist-length black hair in a high ponytail, slender build, about seven heads tall',
        marks: 'a thin scar across her left palm',
        detail: 'loose strands of hair at the temples, calloused fingertips',
      });
      char(b, 'C01').variants[0].outfit_top = 'a dark blue cross-collar robe, a black leather belt';
      Object.assign(char(b, 'C02'), { look: 'a man in his twenties, silver hair falling to his waist' });
    },
  }).file('settings.md');
  const e1 = assetOf(en, 'C01　頭像');
  assert.match(e1, /long black hair in a high ponytail/);
  assert.match(e1, /a dark blue cross-collar robe, loose strands of hair at the temples/);
  assert.doesNotMatch(e1, /waist|belt|palm|fingertips|slender|heads tall/);
  assert.match(assetOf(en, 'C02　頭像'), /a man in his twenties, long silver hair,/i);
});

// ---------- M3：表情延續句不和台詞、嘴唇、眼睛打架 ----------

test('M3：原生音訊說話的人，延續句拿掉嘴唇的子句，眉眼照留', (t) => {
  const r = run(t, {
    example: 'en-action',
    editEp: (e) => {
      Object.assign(shot(e, 'EP01-005'), {
        motion: 'the tall man in the green raincoat tilts his head down a little further, rain dripping steadily from the brim of his hood',
        end: 'the tall man in the green raincoat has finished speaking, head still tilted down',
      });
      // 此案只測沒有表情動作時的延續句；原例收音時有 lips close。
      delete shot(e, 'EP01-005').line.cues;
      shot(e, 'EP01-005').cast[0].face = 'lips pressed into a thin line, brows drawn low';
    },
  });
  const p = promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '影片提示詞');
  assert.match(p, /holds the expression from the first frame: brows drawn low\./);
  assert.doesNotMatch(p, /lips pressed/);
});

test('M3：後配口型的說話者與旁白鏡頭裡的人，延續句拿掉張開的嘴；嘴角的笑和閉著的嘴照留', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-006').motion = '黑髮及肩的年輕女子看著前景的人，頭部保持穩定，停了一拍之後視線慢慢垂向桌面；前景短髮戴眼鏡的高個男子的肩膀保持不動';
      shot(e, 'EP01-006').cast[1].face = '眉頭微皺，嘴唇微張';
      shot(e, 'EP01-008').motion = '黑髮及肩的年輕女子把信封往前推了一小段，手停住；前景短髮戴眼鏡的高個男子的肩膀保持不動';
      shot(e, 'EP01-008').cast[1].face = '眼睛睜大，嘴唇微張，眉頭微皺';
    },
  });
  const md = r.file('EP01-storyboard.md');
  const dub = promptOf(md, 'EP01-006', '影片提示詞');
  assert.match(dub, /黑髮及肩的年輕女子的表情維持首幀的樣子：眉頭微皺。/);
  assert.match(dub, /嘴唇保持閉合、嘴不動（口型之後另外做）/);
  assert.doesNotMatch(dub, /嘴唇微張/);
  const narr = promptOf(md, 'EP01-008', '影片提示詞');
  assert.match(narr, /表情維持首幀的樣子：眼睛睜大，眉頭微皺。/);
  assert.match(narr, /人物嘴唇自然閉合，沒有說話/);
  // 後配口型的說話者：嘴角的淺笑與閉著的嘴和「嘴唇保持閉合」不打架，照留
  const live = promptOf(run(t, { example: 'live-action', editEp: (e) => {
    shot(e, 'EP01-008').motion = { zh: '戴細框眼鏡的灰髮中年男子站定，停一拍後鞠躬', en: 'the grey-haired man stands still, pauses, then bows' };
  } }).file('EP01-storyboard.md'), 'EP01-008', '影片提示詞（中文）');
  assert.match(live, /表情維持首幀的樣子：眼神放低，嘴角帶著客氣的淺笑，嘴唇閉著/);
});

test('M3：motion 寫了睜眼、閉眼，延續句拿掉眼睛的子句；眨眼不算', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-003').cast[0].face = '閉著眼睛，眉頭微皺';
      shot(e, 'EP01-003').motion = '黑髮及肩的年輕女子慢慢睜開眼睛，肩膀隨呼吸起伏';
      shot(e, 'EP01-007').cast[0].face = '眼睛微微睜大，嘴唇自然閉合';
      shot(e, 'EP01-007').motion = '短髮戴眼鏡的高個男子站著沒有動，眨了一次眼，胸口隨呼吸輕微起伏';
      shot(e, 'EP01-007').end = '短髮戴眼鏡的高個男子的視線垂向桌面';
    },
  });
  const md = r.file('EP01-storyboard.md');
  const open = promptOf(md, 'EP01-003', '影片提示詞');
  assert.match(open, /表情維持首幀的樣子：眉頭微皺。/);
  assert.doesNotMatch(open, /閉著眼睛/);
  assert.match(promptOf(md, 'EP01-007', '影片提示詞'), /表情維持首幀的樣子：眼睛微微睜大，嘴唇自然閉合/);
  const en = run(t, {
    example: 'en-action',
    editEp: (e) => {
      shot(e, 'EP01-010').motion = 'the girl with the short black bob slowly closes her eyes and lets out a breath';
      shot(e, 'EP01-010').cast[0].face = 'eyes wide, brows pinched';
    },
  });
  const p = promptOf(en.file('EP01-storyboard.md'), 'EP01-010', '影片提示詞');
  assert.match(p, /holds the expression from the first frame: brows pinched\./);
  assert.doesNotMatch(p, /eyes wide/);
});

// ---------- M5：半人的原形照形態的 kind ----------

const foxClose = (e) => {
  const s = shot(e, 'EP01-007');
  Object.assign(s, { size: '近景', bg: '老舊的木牆前', motion: '三尾白狐的尾巴輕輕擺動' });
  s.cast = [{ char: 'C02-b', facing: '半側朝左', pos: '蹲坐在畫面中央', gaze: '看著鏡頭', face: '瞳孔放大，耳朵往前豎' }];
};

test('M5：原形填了 kind，近景不寫「胸部以上入鏡」、不要求 hands、不加表情延續，一致性提醒寫畫面裡的東西', (t) => {
  const r = run(t, { example: 'creature-fx', editEp: foxClose });
  const md = r.file('EP01-storyboard.md');
  assert.doesNotMatch(promptOf(md, 'EP01-007', '首幀圖像提示詞'), /胸部以上入鏡/);
  const v = promptOf(md, 'EP01-007', '影片提示詞');
  assert.doesNotMatch(v, /表情維持|人物的長相/);
  assert.match(v, /畫面裡的東西與背景都和首幀一致/);
  assert.doesNotMatch(r.checks, /C02-b 沒寫 hands|EP01-007：motion 沒寫臉上的變化/);
  assert.match(r.file('settings.md'), /C02-b（原形）：類型：異獸；外貌：/);
});

test('M5、M22：原形沒填 kind 會提示，照角色的半人處理；kind 寫錯也提示', (t) => {
  const r = run(t, { example: 'creature-fx', editBible: (b) => { delete char(b, 'C02').variants[1].kind; }, editEp: foxClose });
  assert.match(r.checks, /\[提示\] C02-b：這個形態有自己的 look，look 以「一隻」開頭，看起來不是人，卻沒有填 kind，照角色的「半人」處理/);
  assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-007', '首幀圖像提示詞'), /胸部以上入鏡/);
  const bad = run(t, { example: 'creature-fx', editBible: (b) => { char(b, 'C02').variants[1].kind = '狐'; } });
  assert.match(bad.checks, /\[提示\] C02-b：kind「狐」不在分類裡（人、半人、動物、器物、異獸），這個形態照角色的「半人」處理/);
});

test('M22：look 以「一隻」「a cat」開頭、kind 沒填會提示；填了或只是提到動物不提示', (t) => {
  const zh = run(t, { editBible: (b) => { char(b, 'C02').look = '一隻成年黑貓，短毛油亮，金黃色圓眼'; } });
  assert.match(zh.checks, /\[提示\] C02：look 以「一隻」開頭，看起來不是人，卻沒有填 kind，腳本當成「人」/);
  const en = run(t, { editBible: (b) => { b.project.prompt_langs = ['en']; char(b, 'C02').look = 'a large black cat with a torn left ear'; } });
  assert.match(en.checks, /\[提示\] C02：look 以「a large black cat」開頭/);
  const ok = run(t, {
    editBible: (b) => {
      b.project.prompt_langs = ['en'];
      Object.assign(char(b, 'C02'), { look: 'a black cat', kind: '動物' });
      char(b, 'C01').look = 'a young woman with a cat tattoo on her wrist';
    },
  });
  assert.doesNotMatch(ok.checks, /看起來不是人/);
});

// ---------- M7：原生音訊寫明誰不開口 ----------

test('M7：原生音訊，畫面裡沒有人說話時寫「沒有說話」；有人說對白時只說其他人不開口', (t) => {
  const r = run(t, { example: 'en-action' });
  const md = r.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-007', '影片提示詞'), /No one in frame is speaking\./);
  assert.match(promptOf(md, 'EP01-004', '影片提示詞'), /The person in frame is not speaking\./);
  // 說話的人單獨入鏡：不加
  assert.doesNotMatch(promptOf(md, 'EP01-005', '影片提示詞'), /speaking|speaks except/);
  const two = run(t, { example: 'en-action', editEp: (e) => { shot(e, 'EP01-007').line = { type: '對白', who: 'C02', text: '別動。', tone: 'quietly' }; } });
  assert.match(promptOf(two.file('EP01-storyboard.md'), 'EP01-007', '影片提示詞'), /No one in frame speaks except the tall man in the green raincoat\./);

  const zh = run(t, {
    editBible: (b) => { b.project.audio_plan = '原生音訊'; },
    editEp: (e) => { Object.assign(shot(e, 'EP01-006').cast[0], { partial: false, facing: '半側朝左', face: '嘴唇自然閉合' }); },
  });
  const zmd = zh.file('EP01-storyboard.md');
  assert.match(promptOf(zmd, 'EP01-007', '影片提示詞'), /畫面裡的人沒有說話/); // 沒有台詞
  assert.match(promptOf(zmd, 'EP01-005', '影片提示詞'), /畫面裡的人沒有說話/); // 畫外音
  assert.match(promptOf(zmd, 'EP01-006', '影片提示詞'), /除了黑髮及肩的年輕女子，畫面裡的其他人沒有說話/);
  assert.doesNotMatch(promptOf(zmd, 'EP01-006', '影片提示詞'), /嘴唇保持閉合|嘴唇自然閉合，沒有/);
});

// ---------- 低：聲線與語氣分開標 ----------

test('原生音訊的語氣跟著台詞，聲線集中在段末', (t) => {
  const en = promptOf(run(t, { example: 'en-action' }).file('EP01-storyboard.md'), 'EP01-005', '影片提示詞');
  assert.match(en, /says in Mandarin Chinese, flatly, barely above the rain: "東西給我。?"[\s\S]*\n\n.*speaks in a low, gravelly male voice/);
  assert.equal(en.match(/東西給我/g)?.length, 1);
  assert.doesNotMatch(en, /looks down and speaks/i);
  assert.match(en, /東西給我[\s\S]*lips close[\s\S]*hood[\s\S]*taut/i);
  const zh = promptOf(run(t, { editBible: (b) => { b.project.audio_plan = '原生音訊'; } }).file('EP01-storyboard.md'), 'EP01-006', '影片提示詞');
  assert.match(zh, /黑髮及肩的年輕女子開口，很輕，句尾幾乎聽不見：“我怕裡面寫的是真的。?”[\s\S]*\n\n黑髮及肩的年輕女子的聲線是二十多歲的女聲，音色偏低，說話輕而慢/);
  const toneOnly = promptOf(run(t, { editBible: (b) => { b.project.audio_plan = '原生音訊'; delete char(b, 'C01').voice; } }).file('EP01-storyboard.md'), 'EP01-006', '影片提示詞');
  assert.match(toneOnly, /黑髮及肩的年輕女子開口，很輕，句尾幾乎聽不見：“我怕裡面寫的是真的。?”/);
  assert.doesNotMatch(toneOnly, /聲線是/);
});

// ---------- M13：看不到的那一側的記號 ----------

test('M13：臉朝畫面右時不寫左側的記號，整集提示一次；朝左或正面照寫；背面不寫臉上的記號', (t) => {
  const r = run(t);
  assert.match(r.checks, /\[提示\] C01：記號「左耳下方有一顆小痣」在 EP01-002、EP01-003、EP01-005、EP01-006、EP01-008 看不到（臉朝畫面右，看到的是右側）/);
  assert.doesNotMatch(promptOf(r.file('EP01-storyboard.md'), 'EP01-003', '首幀圖像提示詞'), /小痣/);

  const left = run(t, { editEp: (e) => { shot(e, 'EP01-003').cast[0].facing = '半側朝左'; } });
  assert.match(promptOf(left.file('EP01-storyboard.md'), 'EP01-003', '首幀圖像提示詞'), /左耳下方有一顆小痣/);
  assert.doesNotMatch(left.checks, /EP01-002、EP01-003/);

  const back = run(t, {
    editBible: (b) => { char(b, 'C02').marks = '右臉頰有一道淡疤，戴著一只銀色手錶'; },
    editEp: (e) => { shot(e, 'EP01-007').cast[0].facing = '背面'; },
  });
  const p = promptOf(back.file('EP01-storyboard.md'), 'EP01-007', '首幀圖像提示詞');
  assert.match(p, /戴著一只銀色手錶/);
  assert.doesNotMatch(p, /淡疤/);
  assert.match(back.checks, /C02：記號「右臉頰有一道淡疤」在 EP01-004、EP01-007 看不到（臉朝畫面左，看到的是左側；背對鏡頭）/);

  // 參考圖模式的提示詞本來就不寫記號，不提示
  assert.doesNotMatch(run(t, { editBible: (b) => { b.project.ref_mode = '參考圖'; } }).checks, /記號「/);
  // 英文
  const en = run(t, { example: 'en-action', editBible: (b) => { b.project.ref_mode = '混合'; } });
  const md = en.file('EP01-storyboard.md');
  assert.doesNotMatch(promptOf(md, 'EP01-004', '首幀圖像提示詞'), /bandage/);
  assert.match(promptOf(md, 'EP01-010', '首幀圖像提示詞'), /a small adhesive bandage on her left cheek/);
});

// ---------- M23：背對鏡頭的人，motion 寫到看不到的地方 ----------

test('M23：背影或只露後腦的人，motion 或 end 寫到他的臉、眼、前襟會提示', (t) => {
  // 範例的 004 改過了（她的反應留到 006）；這裡換回改之前的 motion
  const r = run(t, {
    example: 'live-action',
    editEp: (e) => {
      shot(e, 'EP01-004').motion = {
        zh: '栗色大波浪長髮的年輕女子手腕一甩，杯中的香檳整片潑向黑色及肩直髮的高瘦女子，酒液在白色西裝前襟上濺開；黑色及肩直髮的高瘦女子閉了一下眼，身體沒有後退',
        en: 'the young woman with long chestnut waves flicks her wrist and throws the champagne at the tall slim woman with straight shoulder-length black hair; it splashes across the front of the white jacket; the tall slim woman shuts her eyes for a moment and does not step back',
      };
    },
  });
  assert.match(r.checks, /\[提示\] EP01-004：C01-a 背對鏡頭（只露背影或後腦），motion 或 end 卻寫到「前襟」/);
  assert.doesNotMatch(run(t, { example: 'live-action' }).checks, /背對鏡頭（只露背影或後腦）/);
  const m = run(t, { editEp: (e) => { shot(e, 'EP01-008').motion = '黑髮及肩的年輕女子把信封推過去；前景短髮戴眼鏡的高個男子的肩膀保持不動，嘴角動了一下'; } });
  assert.match(m.checks, /EP01-008：C02-a 背對鏡頭（只露背影或後腦），motion 或 end 卻寫到「嘴」/);
  // 只寫肩膀、短稱裡的「眼鏡」不算
  assert.doesNotMatch(run(t).checks, /背對鏡頭（只露背影或後腦）/);
});

// ---------- 低：一致性提醒照入鏡的東西寫 ----------

test('一致性提醒：只有手寫手與衣袖，只有身體局部寫局部與衣著，只有影子寫畫面裡的東西', (t) => {
  const cfx = run(t, { example: 'creature-fx' }).file('EP01-storyboard.md');
  assert.match(promptOf(cfx, 'EP01-008', '影片提示詞'), /除了上面寫到的變化，手的形狀、衣袖與畫面裡的其他東西都和首幀一致/);
  assert.match(promptOf(cfx, 'EP01-007', '影片提示詞'), /除了上面寫到的變化，畫面裡的東西與背景都和首幀一致/);
  assert.match(promptOf(cfx, 'EP01-005', '影片提示詞'), /人物的長相、服裝與背景都和首幀一致/);
  const live = run(t, { example: 'live-action' }).file('EP01-storyboard.md');
  assert.match(promptOf(live, 'EP01-005', '影片提示詞（中文）'), /入鏡的身體局部、衣著與畫面裡的其他東西都和首幀一致/);
  assert.match(promptOf(live, 'EP01-005', '影片提示詞（English）'), /the visible body parts, clothing and everything else in frame stay as in the first frame/);
});

// ---------- 低：表情組圖的格數與排法 ----------

test('表情組圖寫明幾格、怎麼排：四格兩排、三格一排、五格上三下二，英文也一樣', (t) => {
  const four = run(t).file('settings.md');
  assert.match(assetOf(four, 'C01　表情組圖'), /同一角色的半身表情組圖，共四格，排成兩排、每排兩格，相同角度，表情由左到右、由上到下依序是：/);
  const three = run(t, { editBible: (b) => { char(b, 'C01').expressions = '平靜、嘴唇抿緊、眼眶泛紅'; char(b, 'C02').expressions = '平靜、皺眉、苦笑、放心、錯愕'; } }).file('settings.md');
  assert.match(assetOf(three, 'C01　表情組圖'), /共三格，橫向排成一排，相同角度，表情由左到右依序是：平靜、嘴唇抿緊、眼眶泛紅/);
  assert.match(assetOf(three, 'C02　表情組圖'), /共五格，上排三格、下排兩格/);
  const en = run(t, { example: 'en-action' }).file('settings.md');
  assert.match(assetOf(en, 'C01　表情組圖'), /bust view, 4 panels in 2 rows of 2, same angle, expressions in order from left to right and top to bottom: calm/);
  // 英文的表情裡有逗號時用分號分
  const semi = run(t, { example: 'en-action', editBible: (b) => { char(b, 'C01').expressions = 'eyes half-closed, drowsy; eyes wide, lips parted'; } }).file('settings.md');
  assert.match(assetOf(semi, 'C01　表情組圖'), /2 panels in a single row, same angle, expressions in order from left to right: eyes half-closed/);
  // 器物的狀態組圖也寫
  assert.match(assetOf(run(t, { example: 'creature-fx' }).file('settings.md'), 'C03　表情組圖'), /同一角色的狀態組圖，共四格，排成兩排、每排兩格/);
});

// ---------- 整合型角色設定圖 ----------

test('整合型設定圖在同一張圖保留四個同比例視角、頭像、表情、局部與無字色票', (t) => {
  const main = run(t);
  const s = main.file('settings.md');
  const sheet = assetOf(s, 'C01-a　設定圖');
  assert.match(sheet, /一張橫幅整合型角色設定圖，所有視圖與細節用同一形態、同一套造型/);
  assert.match(sheet, /四格全身圖.*正面、正側面、背面、四分之三側面.*共用比例.*頭頂.*腳底.*正交視角不帶透視/);
  assert.match(sheet, /下排左側放一張大幅正面中性頭像/);
  assert.match(sheet, /下排中段的表情組.*共四格/);
  assert.match(sheet, /材質、圖案與配件.*隨身道具.*無字色票.*單獨裁切/);
  assert.match(s, /## 色票[\s\S]*\| C01-a（居家） \| 黑色及肩直髮帶齊瀏海 \| — \| 米白色高領毛衣、深灰色長裙 \|/);
  assert.match(main.file('assets.csv'), /C01-a.*整合型角色設定圖.*無字色票/);
  const live = run(t, { example: 'live-action' }).file('settings.md');
  assert.match(assetOf(live, 'C01-a　設定圖'), /寫實定妝與細節照片.*共用比例.*長焦鏡頭平視拍攝、沒有透視變形/);
  assert.match(live, /\| C02-a（晚禮服） \| 栗色大波浪長髮披在背後<br>long chestnut waves falling down her back \|/);
  const en = run(t, { example: 'en-action' }).file('settings.md');
  const enSheet = assetOf(en, 'C01-a　設定圖');
  assert.match(enSheet, /separate personal-prop close-up showing a battered square pale-blue biscuit tin/);
  assert.match(enSheet, /integrated character reference sheet.*exactly four.*front, strict side profile, rear and three-quarter front.*neutral front-facing portrait.*calm, frightened, out of breath, relieved.*unlabelled colour swatches/);
  const derived = assetOf(en, 'C01-b　設定圖');
  assert.match(derived, /Edit.*C01-a.*right sleeve torn.*integrated character reference sheet.*expression panels.*colour swatches/);
  assert.match(assetOf(en, 'C02-a　設定圖'), /expression panels/);
  assert.doesNotMatch(en, /### C02　表情組圖/);
});

test('指定的上排姿勢沿用完整整合版面，非人形用狀態或局部，完整 sheet 可覆寫版面', (t) => {
  const creature = run(t, { example: 'creature-fx' }).file('settings.md');
  const fox = assetOf(creature, 'C02-b　設定圖');
  assert.match(fox, /整合型角色設定圖.*四格均為蹲坐姿.*灰色的成年人剪影.*局部對應上排的位置與造型/);
  assert.doesNotMatch(fox, /中性頭像|似笑非笑/);
  const pot = assetOf(creature, 'C03-a　設定圖');
  assert.match(pot, /壺蓋均貼合壺口.*同一角色的狀態組圖.*壺蓋輕輕跳動/);
  assert.doesNotMatch(pot, /中性頭像|自然站姿/);
  const manual = run(t, { editBible: (b) => Object.assign(char(b, 'C01').variants[0], {
    sheet: '靠坐在床上的正面與側面半身圖', sheet_views: '以蹲坐姿呈現',
  }) }).file('settings.md');
  const manualSheet = assetOf(manual, 'C01-a　設定圖');
  assert.match(manualSheet, /靠坐在床上的正面與側面半身圖/);
  assert.doesNotMatch(manualSheet, /整合型角色設定圖|蹲坐姿/);
});

// ---------- 舊清單 #54：驗收重點的手 ----------

test('#54：手上拿著東西才驗收道具有沒有變形，空手只看手指數量', (t) => {
  const md = run(t).file('EP01-storyboard.md');
  assert.match(sectionOf(md, 'EP01-002'), /- 驗收重點：手指數量正確；/); // 雙手交疊放在腿上
  assert.doesNotMatch(sectionOf(md, 'EP01-002'), /手上拿的東西/);
  const live = run(t, { example: 'live-action' }).file('EP01-storyboard.md');
  assert.match(sectionOf(live, 'EP01-004'), /手指數量，手上拿的東西沒有變形/); // 右手握著 {P01}
  const hold = run(t, { editEp: (e) => { shot(e, 'EP01-002').cast[0].hands = '右手拿著{P01}，左手放在腿上'; } }).file('EP01-storyboard.md');
  assert.match(sectionOf(hold, 'EP01-002'), /手指數量，手上拿的東西沒有變形/);
});

// ---------- 造型變體改了頭髮 ----------

test('造型變體改了頭髮時，底圖不寫「髮型保持不變」', (t) => {
  // 狀態寫在這裡，不依賴範例現在的文字：濕了一縷頭髮，底圖的髮型就不能「保持不變」
  const s = run(t, {
    example: 'live-action',
    editBible: (b) => { char(b, 'C01').variants[1].state = { zh: '白色西裝的前襟被香檳潑濕，一縷濕髮貼在臉頰上', en: 'the front of the white jacket soaked with champagne, a damp strand of hair stuck to her cheek' }; },
  }).file('settings.md');
  const zh = s.split('### C01-b　設定圖')[1].split('```text\n')[1].split('\n```')[0];
  assert.match(zh, /以 圖1（C01-a 的定妝照）為底圖做圖像編輯，臉與體型保持不變，造型改成：/);
  assert.match(s.split('### C01-b　設定圖')[1].split('```text\n')[2].split('\n```')[0], /keep the face and build unchanged/);
  const dry = run(t, {
    example: 'live-action',
    editBible: (b) => { char(b, 'C01').variants[1].state = { zh: '白色西裝的前襟被香檳潑濕', en: 'the front of the white jacket soaked with champagne' }; },
  }).file('settings.md');
  assert.match(dry, /以 圖1（C01-a 的定妝照）為底圖做圖像編輯，臉、髮型與體型保持不變/);
});
