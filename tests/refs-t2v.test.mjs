// 參考圖的指稱、文字生影片（t2v）、尾幀的參考圖：2026-11-28 審查的 H7、M8、M10、M11、M12、M23 與 refs 的低項目。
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
const SCRIPT = path.join(ROOT, 'plugin', 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs');
const EXAMPLES = path.join(ROOT, 'examples', 'novel-to-storyboard');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** 複製主範例（或指定的範例）到暫存資料夾，改完再跑。 */
function run(t, { example = '', editBible, editEp, inspectOutputs = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-r1128a4-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = readJson(path.join(EXAMPLES, example, 'bible.json'));
  const ep = readJson(path.join(EXAMPLES, example, 'EP01.json'));
  copyExampleProductionDocuments(path.join(EXAMPLES, example), dir, bible.project);
  if (editBible) editBible(bible);
  if (editEp) editEp(ep);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
  const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'),
    ...(inspectOutputs ? ['--workbench', '--production-plan', path.join(dir, 'out', 'plan.json')] : [])], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const file = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  return { checks: r.stdout.split('檢查：')[1] || '', file, md: file('EP01-storyboard.md') };
}
const sectionOf = (md, id) => md.split(`### ${id}\n`)[1].split('\n### ')[0].split('\n## ')[0];
/** 分鏡表裡某一鏡、某一種提示詞的內容（第一個程式碼區塊）；沒有這一種回傳 null。 */
function promptOf(md, id, head) {
  const lines = sectionOf(md, id).split('\n');
  const at = lines.findIndex((l) => l.startsWith(head));
  if (at < 0) return null;
  return lines.slice(at).join('\n').split('```text\n')[1].split('\n```')[0];
}
/** 「- 參考圖（依這個順序上傳…）：1. …；2. …」的圖名清單。 */
const refList = (md, id, head = '- 參考圖（') => {
  const line = sectionOf(md, id).split('\n').find((l) => l.startsWith(head));
  return line ? line.split('：').slice(1).join('：').split('；').map((x) => x.replace(/^\d+\. /, '')) : [];
};
/** 清單上每一張圖都在提示詞裡被指到（「圖3」後面不能再接數字）。 */
function allMentioned(p, n, token = (k) => `圖${k}`) {
  for (let k = 1; k <= n; k++) assert.ok(new RegExp(`${token(k)}(?!\\d)`).test(p), `第 ${k} 張參考圖沒有被指到\n${p}`);
}
const shot = (ep, id) => ep.shots.find((s) => s.id === id);
const csvRow = (csv, id) => csv.match(/(?:^|\n)("EP\d+-\d+[a-z]?"(?:[^"\r\n]|"(?:[^"]|"")*")*)/g)
  ?.map(row => row.trimStart()).find(row => row.startsWith(`"${id}"`));

// ---------- H7：文字生影片 ----------

test('H7：t2v 不出尾幀，end 寫進影片提示詞，不寫「只裁開頭」，也沒有尾幀欄', (t) => {
  const r = run(t, { editBible: (b) => { b.project.video_mode = 't2v'; } });
  for (const id of ['EP01-002', 'EP01-004', 'EP01-008']) assert.equal(promptOf(r.md, id, '尾幀提示詞'), null, id);
  // 推近的鏡頭：原本有尾幀，end 不進影片；t2v 時要寫「結束時」
  assert.match(promptOf(r.md, 'EP01-008', '影片提示詞'), /結束時：一個沒有拆開的白色信封（圖\d+）被推到靠近桌子前緣的位置。[^。]*右手指尖[^。]*桌緣/);
  assert.doesNotMatch(r.md, /只裁開頭|不出尾幀：/);
  assert.match(sectionOf(r.md, 'EP01-005'), /建議生成 \d+ 秒段；保留設計的收尾落點/);
  assert.doesNotMatch(sectionOf(r.md, 'EP01-005'), /交給下一鏡的實際末幀/);
  assert.doesNotMatch(sectionOf(r.md, 'EP01-006'), /保留上一鏡實際末幀/);
  assert.doesNotMatch(r.file('EP01-shots.csv').split('\n')[0], /尾幀提示詞/);
  assert.doesNotMatch(r.file('settings.md'), /^\| 首尾幀 \|/m);
  // use_last_frame 是 true，t2v 時也不要求 end（缺 end 的警告是給尾幀用的）
  const noEnd = run(t, { editBible: (b) => { b.project.video_mode = 't2v'; }, editEp: (e) => { delete shot(e, 'EP01-007').end; } });
  assert.doesNotMatch(noEnd.checks, /EP01-007：缺少 end/);
});

test('H7：參考模式的接續鏡只列影片素材與其上限，粗剪採用既有參考', (t) => {
  const r = run(t, { editBible: (b) => { b.project.video_mode = 't2v'; b.project.ref_max = 5; } });
  const first = promptOf(r.md, 'EP01-006', '首幀圖像提示詞');
  assert.equal(first, null);
  const refs = refList(r.md, 'EP01-006', '- 影片製作用參考圖：');
  assert.deepEqual(refs.slice(0, 4), ['C02-a 設定圖', 'C01-a 設定圖', 'C01 頭像', 'S01-C 機位背景圖']);
  // refs 的「EP01-005 的最後一幀」：同機位、同景別同人數，寫成構圖參照，也進影片提示詞
  const video = promptOf(r.md, 'EP01-006', '影片提示詞');
  assert.match(video, /構圖與光線參照圖6/);
  allMentioned(video, refs.length);
  assert.match(r.checks, /\[警告\] EP01-006：自動影片參考圖 6 張超過影片 ref_max 5/);
  assert.doesNotMatch(r.checks, /EP01-006：參考圖模式下這一鏡要掛/);
  assert.match(r.file('EP01-animatic.csv'), /"EP01-006"[^\n]*"C02-a 設定圖（暫代）"/);
  // 圖生影片的接續鏡照舊：沿用上一鏡，不列參考圖，也不查張數
  const i2v = run(t, { editBible: (b) => { b.project.ref_max = 5; } });
  assert.equal(promptOf(i2v.md, 'EP01-006', '首幀圖像提示詞'), null);
  assert.match(sectionOf(i2v.md, 'EP01-006'), /沿用 EP01-005 的最後一幀當首幀/);
  assert.equal(refList(i2v.md, 'EP01-006').length, 0);
  assert.doesNotMatch(i2v.checks, /EP01-006：參考圖模式下/);
});

test('H7：t2v 的影片提示詞也寫 refs 額外的圖', (t) => {
  const r = run(t, {
    editBible: (b) => { b.project.video_mode = 't2v'; },
    editEp: (e) => { shot(e, 'EP01-007').refs = ['EP01-004 的首幀圖', '窗外的雨景照片']; },
  });
  const video = promptOf(r.md, 'EP01-007', '影片提示詞');
  assert.match(video, /背景與光線參照圖3，人物的位置與動作照文字/);
  assert.match(video, /另外參照圖4（窗外的雨景照片）/);
});

test('refs 指向不出尾幀的那一鏡的尾幀圖，會提示', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-007').refs = ['EP01-003 的尾幀圖']; } });
  assert.match(r.checks, /EP01-007：refs 的「EP01-003 的尾幀圖」不存在：EP01-003 不出尾幀圖（這一鏡沒有尾幀）/);
  const t2v = run(t, { editBible: (b) => { b.project.video_mode = 't2v'; }, editEp: (e) => { shot(e, 'EP01-007').refs = ['EP01-004 的尾幀圖']; } });
  assert.ok(promptOf(t2v.md, 'EP01-004', '尾幀提示詞'));
  assert.match(promptOf(t2v.md, 'EP01-007', '影片提示詞'), /EP01-004 的尾幀圖/);
  // 有尾幀的那一鏡不提示
  const ok = run(t, { editEp: (e) => { shot(e, 'EP01-007').refs = ['EP01-004 的尾幀圖']; } });
  assert.doesNotMatch(ok.checks, /refs 的「EP01-004 的尾幀圖」/);
});

// ---------- M8：沒有機位的背景只借色調與材質 ----------

test('M8：沒有機位、自己寫了 bg 的鏡頭，場景定稿圖只當色調與材質參照；有機位照舊', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const p = promptOf(r.md, 'EP01-004', '首幀圖像提示詞');
  assert.match(p, /門外是下著雨的昏暗老街（色調與材質參照圖2）/);
  assert.doesNotMatch(p, /背景參照/);
  // 參考圖模式也一樣
  const en = run(t, { example: 'en-action' });
  assert.match(promptOf(en.md, 'EP01-009', '首幀圖像提示詞'), /a canvas awning above \(colour palette and materials as in image 2\)/);
  // 有機位：機位背景圖就是這個取景
  assert.match(promptOf(run(t).md, 'EP01-004', '首幀圖像提示詞'), /（背景參照圖2）/);
});

// ---------- M10：前一鏡的畫面 ----------

test('M10：refs 的前一鏡取景不同時只借背景與光線，機位提示也不叫人拿它的首幀圖改', (t) => {
  const r = run(t);
  const sec = sectionOf(r.md, 'EP01-007');
  assert.match(promptOf(r.md, 'EP01-007', '首幀圖像提示詞'), /背景與光線參照圖3，人物的位置與動作照文字/);
  assert.doesNotMatch(sec, /構圖與光線參照|用過這個機位/);
  // 景別與人數都一樣：照舊借構圖，也提示可以拿它的首幀圖改
  const same = run(t, { editEp: (e) => { shot(e, 'EP01-007').size = '中全景'; } });
  assert.match(promptOf(same.md, 'EP01-007', '首幀圖像提示詞'), /構圖與光線參照圖3/);
  assert.match(sectionOf(same.md, 'EP01-007'), /EP01-004 用過這個機位，取景也一樣，這一鏡的首幀可以拿它的首幀圖做圖像編輯/);
  // 找不到是哪一鏡：當成取景不同
  const unknown = run(t, { editEp: (e) => { shot(e, 'EP01-007').refs = ['上一集最後一鏡的首幀圖']; } });
  assert.match(promptOf(unknown.md, 'EP01-007', '首幀圖像提示詞'), /背景與光線參照圖3，人物的位置與動作照文字/);
  // 沒有人入鏡的鏡頭不寫「人物照文字」
  const empty = run(t, { editEp: (e) => { shot(e, 'EP01-001').refs = ['EP01-002 的首幀圖']; } });
  assert.match(promptOf(empty.md, 'EP01-001', '首幀圖像提示詞'), /背景與光線參照圖\d。/);
});

test('多人驗收計入局部角色，機位相近不能推定畫面相同或自行更換引用', t => {
  const {md, file} = run(t, {example:'live-action', inspectOutputs:true});
  const data = JSON.parse(file('EP01-workbench.html').split('id="data">')[1].split('</script>')[0]);
  const byId = ep => ep.shots.find(s => s.id === 'EP01-007').acceptance;
  const shown = byId(data.episodes?.[0] ?? data);
  const signed = byId(JSON.parse(file('plan.json')));
  assert.match(shown[0], /核對 3 名指定角色（含局部入鏡）/);
  assert.ok(file('EP01-shots.csv').includes(shown[0]));
  assert.equal(signed[0], '人數正確，兩人的髮色與服裝沒有互串');
  assert.deepEqual(shown.slice(1), signed.slice(1));
  const group = sectionOf(md, 'EP01-007');
  assert.match(group, /核對 3 名指定角色（含局部入鏡）/);
  assert.doesNotMatch(group, /人數正確，兩人的髮色/);
  const candidate = sectionOf(md, 'EP01-009');
  assert.match(candidate, /先核對人物落位、遮擋、留白和光線。若確認 EP01-006 用過這個機位/);
  assert.match(candidate, /取景不符時只借相符的背景細節。不得自行更換掛圖或編號/);
  assert.doesNotMatch(promptOf(md,'EP01-009','首幀圖像提示詞'),/若確認|不得自行更換/);
});

// ---------- M11：結束狀態的參考圖 ----------

test('M11：end 的狀態圖列在尾幀底下、尾幀提示詞標編號，不放進首幀', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const first = promptOf(r.md, 'EP01-008', '首幀圖像提示詞');
  assert.doesNotMatch(first, /半開|另外參照/);
  assert.deepEqual(refList(r.md, 'EP01-008'), ['C01-a 設定圖', 'S01 場景定稿圖', 'F02 特效參考圖・花苞']);
  assert.deepEqual(refList(r.md, 'EP01-008', '- 尾幀參考圖'), ['這一鏡的首幀圖', 'F02 特效參考圖・半開']);
  const last = promptOf(r.md, 'EP01-008', '尾幀提示詞');
  assert.match(last, /^以圖1（這一鏡的首幀圖）為底圖做圖像編輯/);
  assert.match(last, /比花苞時亮（圖2）/);
  assert.match(csvRow(r.file('EP01-shots.csv'), 'EP01-008'), /3\. F02 特效參考圖・花苞｜尾幀：1\. 這一鏡的首幀圖；2\. F02 特效參考圖・半開/);
  // refs 沒寫也一樣：腳本從 end 找出來
  const auto = run(t, { example: 'creature-fx', editEp: (e) => { delete shot(e, 'EP01-008').refs; } });
  assert.equal(promptOf(auto.md, 'EP01-008', '尾幀提示詞'), last);
  // 沒有狀態圖的尾幀，底圖也標成圖1
  assert.match(promptOf(r.md, 'EP01-006', '尾幀提示詞'), /^以圖1（這一鏡的首幀圖）為底圖/);
});

test('M11：沒有尾幀圖時，狀態圖寫進影片提示詞的「結束時」（t2v 標編號，圖生影片只列出來）', (t) => {
  const t2v = run(t, { example: 'creature-fx', editBible: (b) => { b.project.video_mode = 't2v'; } });
  assert.deepEqual(refList(t2v.md, 'EP01-008', '- 影片製作用參考圖：'), ['C01-a 設定圖', 'S01 場景定稿圖', 'F02 特效參考圖・花苞', 'F02 特效參考圖・半開（結束時的樣子）']);
  assert.match(promptOf(t2v.md, 'EP01-008', '影片提示詞'), /結束時：掌心的印記變成一枚淡金色的半開蓮花形印記，三片花瓣張開，線條細，比花苞時亮（圖4）/);
  assert.equal(promptOf(t2v.md, 'EP01-008', '首幀圖像提示詞'), null);
  const off = run(t, { example: 'creature-fx', editBible: (b) => { b.project.use_last_frame = false; } });
  assert.match(sectionOf(off.md, 'EP01-008'), /- 結束時的樣子另外參考：F02 特效參考圖・半開（這一鏡沒有尾幀圖/);
  // 結束狀態的發光也接上（合併後審查第 7 項：沒有尾幀圖時和尾幀一樣）
  assert.match(promptOf(off.md, 'EP01-008', '影片提示詞'), /結束時：掌心的印記變成一枚淡金色的半開蓮花形印記，三片花瓣張開，線條細，比花苞時亮，印記在掌心周圍映出一圈淡金色的光。/);
  assert.match(csvRow(off.file('EP01-shots.csv'), 'EP01-008'), /｜結束時另外參考：F02 特效參考圖・半開/);
  // 文字模式：尾幀清單照列，不標編號
  const text = run(t, { example: 'creature-fx', editBible: (b) => { b.project.ref_mode = '文字'; } });
  assert.match(sectionOf(text.md, 'EP01-008'), /- 尾幀參考圖：這一鏡的首幀圖＋F02 特效參考圖・半開/);
  assert.doesNotMatch(promptOf(text.md, 'EP01-008', '尾幀提示詞'), /圖\d/);
});

// ---------- M12、混合模式的插入位置、#52 ----------

test('M12：局部入鏡的編號標在第一個子句後面，不黏在片段最後的道具上', (t) => {
  // 片段寫在這裡，不依賴範例現在的文字：前面是位置，第一個說出是誰的子句之後才標編號，片段以道具結尾
  const r = run(t, {
    example: 'live-action',
    editEp: (e) => {
      shot(e, 'EP01-008').cast.find((c) => c.char === 'C02-a').partial = {
        zh: '畫面右側中景、在中年男子右後方半步的栗色大波浪長髮女子，虛焦，右手還舉著{P01:空}停在胸前',
        en: 'the young woman with long chestnut waves in the right midground, half a step behind the man and to his right, out of focus, still holding {P01:空} up at her chest in her right hand',
      };
    },
  });
  assert.match(promptOf(r.md, 'EP01-008', '首幀圖像提示詞（中文）'), /在中年男子右後方半步的栗色大波浪長髮女子（顏色與質感參照圖3），虛焦，右手還舉著一只空了的細長高腳杯（圖5）停在胸前。/);
  assert.match(promptOf(r.md, 'EP01-008', '首幀圖像提示詞（English）'), /The young woman \(colours and textures as in image 3\) with long chestnut waves/);
  const fx = run(t, { example: 'creature-fx' });
  assert.match(promptOf(fx.md, 'EP01-008', '首幀圖像提示詞'), /^一隻攤開的左手（顏色與質感參照圖1），掌心朝上/);
  const en = run(t, { example: 'en-action' });
  assert.match(promptOf(en.md, 'EP01-004', '首幀圖像提示詞'), /A large hand \(colours and textures as in image 2\) in a dark green rubber raincoat sleeve/);
});

test('混合模式：編號標在說出是誰的那一段後面，不切在「二十五歲左右，」或「a tall,」的中間', (t) => {
  const zh = run(t, { editBible: (b) => { b.characters[1].look = '二十五歲左右，戴著細框眼鏡的男性，臉型偏長，黑色短髮，身形高瘦'; } });
  assert.match(promptOf(zh.md, 'EP01-004', '首幀圖像提示詞'), /^二十五歲左右，戴著細框眼鏡的男性（參照圖1），臉型偏長/);
  // 一般的寫法照舊標在第一段後面
  assert.match(promptOf(run(t).md, 'EP01-004', '首幀圖像提示詞'), /^二十五歲左右的男性（參照圖1），臉型偏長/);
  const en = run(t, {
    example: 'live-action',
    editBible: (b) => {
      b.characters[2].look.en = 'a tall, thin man of about fifty, square face, neatly combed short grey hair';
      b.characters[0].look.en = 'a woman in her late twenties, oval face, straight shoulder-length black hair';
    },
  });
  const p = promptOf(en.md, 'EP01-008', '首幀圖像提示詞（English）');
  assert.match(p, /A tall, thin man of about fifty \(as in image 2\), square face/);
  assert.match(promptOf(en.md, 'EP01-006', '首幀圖像提示詞（English）'), /a woman \(as in image 1\) \(face as in image 2\) in her late twenties, oval face/i);
});

test('#52：局部入鏡的是影子或剪影，只借設定圖的輪廓', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const p = promptOf(r.md, 'EP01-007', '首幀圖像提示詞');
  assert.match(p, /^木牆上投著一個巨大的狐狸影子（輪廓參照圖1），蹲坐的身形/);
  assert.doesNotMatch(p, /顏色與質感/);
  // 手的後面才寫到影子：還是借顏色與質感
  const hand = run(t, { example: 'creature-fx', editEp: (e) => { shot(e, 'EP01-008').cast[0].partial = '一隻攤開的左手，手的影子落在櫃台上'; } });
  assert.match(promptOf(hand.md, 'EP01-008', '首幀圖像提示詞'), /^一隻攤開的左手（顏色與質感參照圖1）/);
});

// ---------- M23：上一鏡換了特效狀態，這一鏡的特效不見了 ----------

test('M23：上一鏡的 end 換了特效狀態，這一鏡同一個人入鏡、寫到它，fx 卻沒有時提示', (t) => {
  // 範例的 009 已經放了 F02；這裡拿掉，看提示
  const noFx = (e) => { delete shot(e, 'EP01-009').fx; };
  const r = run(t, { example: 'creature-fx', editEp: noFx });
  assert.match(r.checks, /\[提示\] EP01-009：上一鏡 EP01-008 的 end 把 F02（契約印）換成「半開」，這一鏡也寫到了「半開」，fx 卻沒有 F02/);
  // fx 放了就不提示；文字沒寫到特效、或換了場景也不提示
  const fixed = run(t, { example: 'creature-fx', editEp: (e) => { shot(e, 'EP01-009').fx = [{ id: 'F02', state: '半開', pos: '左手掌心正中' }]; } });
  assert.doesNotMatch(run(t, { example: 'creature-fx' }).checks, /EP01-009：上一鏡/); // 範例本身
  assert.doesNotMatch(fixed.checks, /EP01-009：上一鏡/);
  const quiet = run(t, { example: 'creature-fx', editEp: (e) => { noFx(e); shot(e, 'EP01-009').continuity = '卡點：抬眼的那一幀定格'; } });
  assert.doesNotMatch(quiet.checks, /EP01-009：上一鏡/);
});

// ---------- refs 的低項目 ----------

test('refs：同一張圖寫兩次只掛一次；指不到的頭像、表情組圖、第二張畫面照「另外參照」寫，每一張都被指到', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-003').refs = ['C01 表情組圖', 'C01-a 頭像'];
      // C02 在這一鏡是背對鏡頭的前景：頭像與表情組圖接不到臉上
      shot(e, 'EP01-005').refs = ['C02 頭像', 'C02 表情組圖', 'EP01-004 的首幀圖', 'EP01-002 的首幀圖'];
      shot(e, 'EP01-004').frame = '門框裡看得到桌上的{P01}';
    },
  });
  const three = refList(r.md, 'EP01-003');
  assert.equal(three.filter((x) => /頭像/.test(x)).length, 1, three.join('；'));
  allMentioned(promptOf(r.md, 'EP01-003', '首幀圖像提示詞'), three.length);
  const five = refList(r.md, 'EP01-005');
  const p5 = promptOf(r.md, 'EP01-005', '首幀圖像提示詞');
  allMentioned(p5, five.length);
  assert.match(p5, /另外參照圖\d（C02 頭像），另外參照圖\d（C02 表情組圖），另外參照圖\d（EP01-002 的首幀圖）/);
  // 只在 frame 出現的道具：構圖說明不代入編號，照「另外參照」寫
  const four = refList(r.md, 'EP01-004');
  assert.ok(four.includes('P01 道具圖'), four.join('；'));
  allMentioned(promptOf(r.md, 'EP01-004', '首幀圖像提示詞'), four.length);
});

test('refs 寫成字串當成一筆並提示；讀不懂的寫法略過並提示', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-003').refs = 'C01 表情組圖'; shot(e, 'EP01-007').refs = { a: 'EP01-004 的首幀圖' }; } });
  assert.match(r.checks, /EP01-003：refs 要寫成清單，例如 \["C01 表情組圖"\]；這次當成一筆/);
  assert.match(promptOf(r.md, 'EP01-003', '首幀圖像提示詞'), /（表情參照圖\d）/);
  assert.match(r.checks, /EP01-007：refs 要寫成清單，例如 \["C01 表情組圖"\]；目前的寫法腳本讀不懂，這次略過/);
});
