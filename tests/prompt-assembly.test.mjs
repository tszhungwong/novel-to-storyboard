// 提示詞怎麼組合，以及表演與構圖的提示：審查清單第 41–52 項。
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

/** 複製主範例（或指定的範例）到暫存資料夾，改完再跑。 */
function run(t, { example = '', editBible, editEp, plan = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-assembly-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = readJson(path.join(EXAMPLES, example, 'bible.json'));
  const ep = readJson(path.join(EXAMPLES, example, 'EP01.json'));
  copyExampleProductionDocuments(path.join(EXAMPLES, example), dir, bible.project);
  if (editBible) editBible(bible);
  if (editEp) editEp(ep);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
  const args = [SCRIPT, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json')];
  if (plan) args.push('--production-plan', path.join(dir, 'out', 'plan.json'));
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  const file = (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8');
  return { out: r.stdout + r.stderr, checks: (r.stdout.split('檢查：')[1] || ''), file };
}
/** 分鏡表裡某一鏡、某一種提示詞的內容（第一個程式碼區塊）。 */
function promptOf(md, id, head) {
  const sec = md.split(`### ${id}`)[1].split('\n### ')[0];
  // 只認獨立成行的標題（說明文字裡也可能提到「影片提示詞」）
  const at = sec.split('\n').findIndex((l) => l.startsWith(head));
  if (at < 0) return null;
  return sec.split('\n').slice(at).join('\n').split('```text\n')[1].split('\n```')[0];
}
const sectionOf = (md, id) => md.split(`### ${id}`)[1].split('\n### ')[0];
const shot = (ep, id) => ep.shots.find((s) => s.id === id);

test('#45：填了機位高度，就不再寫「平視」', (t) => {
  const r = run(t, { editEp: (e) => { Object.assign(shot(e, 'EP01-002'), { angle: '平視', height: '地面' }); } });
  const p = promptOf(r.file('EP01-storyboard.md'), 'EP01-002', '首幀圖像提示詞');
  assert.match(p, /機位貼近地面/);
  assert.doesNotMatch(p, /平視角度/);
  assert.doesNotMatch(r.file('EP01-storyboard.md'), /機位背景圖[^#]*平視角度[^#]*機位貼近地面/);
});

test('#46：機位背景圖拿掉 bg 裡的景深字眼與「背景是」', (t) => {
  const r = run(t);
  const grid = sectionOf(r.file('EP01-storyboard.md'), 'S01　EP01 場景九宮格');
  assert.match(grid, /同一實景的唯一母圖/);
  const cell = grid.match(/^3\. (.+)$/m)[1];
  assert.doesNotMatch(cell, /虛化|背景是|驗收重點/);
  assert.match(grid, /獨立裁取的滿版清晰畫面/);
  // 鏡頭本身的背景照樣可以虛化
  assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '首幀圖像提示詞'), /略為虛化/);
});

test('#47：過肩鏡頭先寫景別與鏡頭類型，正面的主體排在前景的背影前面', (t) => {
  const r = run(t);
  const p = promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '首幀圖像提示詞');
  // 主體的取景不能套到只露肩背的前景。仍鎖定景別、範圍、鏡頭類型及兩人的出場順序。
  assert.match(p, /^近景，僅主體胸部以上入鏡，過肩鏡頭/);
  assert.match(p, /前景肩背只佔右側/);
  assert.ok(p.indexOf('二十歲出頭的女性') >= 0 && p.indexOf('二十歲出頭的女性') < p.indexOf('短髮戴眼鏡的高個男子'), p);
});

test('有明寫人物取景下沿時保留景別，別再按預設身高裁第二次',t=>{
  const r=run(t,{editEp:ep=>{
    const s=shot(ep,'EP01-005');
    s.frame={zh:'主體下沿裁在腰帶，右邊露出前景的肩',en:'Lower edge at the belt, shoulder at right'};
  }});
  const p=promptOf(r.file('EP01-storyboard.md'),'EP01-005','首幀圖像提示詞');
  assert.match(p,/^近景，過肩鏡頭.*下沿裁在腰帶/);
  assert.doesNotMatch(p,/胸部以上/);
});

test('固定膝上鏡不帶孤立鞋襪，保留其他衣物、混合子句和有意亮出的鞋',t=>{
  const first=frame=>{
    const r=run(t,{editBible:b=>{
      b.characters[0].variants[0].outfit='細絨上衣，繡著鞋印的背心，灰色長裙，白袜和深色帆布鞋，右手戴銅戒';
    },editEp:ep=>Object.assign(shot(ep,'EP01-002'),{size:'中全景',frame})});
    return promptOf(r.file('EP01-storyboard.md'),'EP01-002','首幀圖像提示詞');
  };
  const p=first('下沿在膝下，左手靠著桌角');
  assert.match(p,/下沿在膝下/);
  assert.match(p,/細絨上衣，繡著鞋印的背心，灰色長裙，右手戴銅戒/);
  assert.doesNotMatch(p,/膝蓋以上|白袜|帆布鞋/);
  assert.match(first('坐在椅子上，抬腳露出鞋尖'),/白袜和深色帆布鞋/);
});

test('膝上取景中全身的反應不等於拍到全身，真正露出鞋時仍保留',t=>{
  const view=(motion,frame='人物下沿裁到膝上')=>{
    const r=run(t,{editBible:b=>{
      b.characters[0].variants[0].outfit='米白毛衣，灰長裙，黑襪，棕色短靴';
    },editEp:ep=>Object.assign(shot(ep,'EP01-002'),{size:'中全景',frame,motion})});
    return promptOf(r.file('EP01-storyboard.md'),'EP01-002','首幀圖像提示詞');
  };
  for(const text of ['她全身顫抖，目光抬起','她用全身的力氣提起箱子','她整身往前一傾']){
    const p=view(text);
    assert.match(p,/米白毛衣，灰長裙/);
    assert.doesNotMatch(p,/黑襪|棕色短靴/);
  }
  assert.match(view('她全身顫抖，抬腳露出靴尖'),/黑襪，棕色短靴/);
  assert.match(view('她退到門口，全身入畫'),/黑襪，棕色短靴/);
  assert.match(view('她轉身','人物全身，背景留白'),/黑襪，棕色短靴/);
});

test('鞋類描述後面還有獨立配件時，不能只刪掉前半個名詞',t=>{
  const r=run(t,{editBible:b=>{
    b.characters[0].variants[0].outfit='米白毛衣，黑長裙，深棕低跟短靴，左靴側面一排銀扣';
  },editEp:ep=>Object.assign(shot(ep,'EP01-002'),{size:'中全景',frame:'膝上入畫，雙手放在腿上'})});
  const p=promptOf(r.file('EP01-storyboard.md'),'EP01-002','首幀圖像提示詞');
  assert.match(p,/米白毛衣，黑長裙/);
  assert.doesNotMatch(p,/低跟短靴|左靴側面/);
});

test('#50：推近的尾幀先裁切、拉遠先擴圖、搖先往那一側擴圖', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-004').camera = '緩慢拉遠';
      shot(e, 'EP01-007').camera = '左搖';
    },
  });
  const md = r.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-008', '尾幀提示詞'), /裁切放大/);
  assert.match(promptOf(md, 'EP01-004', '尾幀提示詞'), /先向四周擴圖/);
  assert.match(promptOf(md, 'EP01-007', '尾幀提示詞'), /先向左側擴圖/);
});

test('#50：升降這類改變透視的運鏡不出尾幀，結束的樣子寫進影片提示詞；下一鏡粗剪用首幀暫代，正式接續取影片末幀', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-005').camera = '搖臂上升'; } });
  const md = r.file('EP01-storyboard.md');
  assert.equal(promptOf(md, 'EP01-005', '尾幀提示詞'), null);
  assert.match(sectionOf(md, 'EP01-005'), /- 尾幀：不出尾幀/);
  assert.match(promptOf(md, 'EP01-005', '影片提示詞'), /結束時：/);
  const animatic = r.file('EP01-animatic.csv');
  assert.match(animatic, /"EP01-006"[^\n]*"EP01-005 的首幀圖（粗剪暫代，正式首幀取前段影片末幀）"/);
});

test('#51：雙端交接按成片秒數生成，分鏡、CSV、影片參數與製作計畫一致', (t) => {
  const r = run(t, { editBible: (b) => { b.project.video_suffix = '--duration {dur}'; }, plan: true });
  const md = r.file('EP01-storyboard.md');
  const shotId = 'EP01-006';
  const notes = sectionOf(md, shotId);
  assert.match(notes, /成片 3 秒，建議生成 3 秒段；保留上一鏡實際末幀接入的首幀；保留設計的收尾落點/);
  assert.doesNotMatch(notes, /裁開頭|中段可伸縮/);
  assert.match(sectionOf(md, 'EP01-005'), /保留交給下一鏡的實際末幀；開頭確認有空拍才可裁/);
  assert.match(sectionOf(md, 'EP01-004'), /保留設計的收尾落點；開頭確認有空拍才可裁/);
  assert.match(promptOf(md, shotId, '影片提示詞'), /--duration 3$/);
  const plan = JSON.parse(r.file('plan.json'));
  const clip = plan.tasks.find((v) => v.id === shotId + ':video');
  assert.equal(clip.duration, 3);
  assert.equal(clip.inputs.find((v) => v.role === 'first_frame').taskId, 'EP01-005:last');
  assert.match(clip.prompts.zh, /--duration 3$/);
  const lines = r.file('EP01-shots.csv').split('\n');
  const cells = (s) => s.match(/"(?:""|[^"])*"/g);
  const col = cells(lines[0]).indexOf('"建議生成秒數"');
  assert.equal(cells(lines.find((s) => s.startsWith('"EP01-006"')))[col], '"3"');
});

test('固定秒數檔：雙端受保護就調整中段；有精確的半秒檔時直接選它', (t) => {
  for (const [lengths, duration, expected] of [[[4, 6, 8], 3, 4], [[2, 2.5, 5], 2.5, 2.5]]) {
    const r = run(t, {
      editBible: (b) => { delete b.project.clip_range; b.project.clip_lengths = lengths; b.project.use_last_frame = false; },
      editEp: (e) => { shot(e, 'EP01-006').duration = duration; },
      plan: true,
    });
    const notes = sectionOf(r.file('EP01-storyboard.md'), 'EP01-006');
    assert.match(notes, /保留上一鏡實際末幀接入的首幀；保留設計的收尾落點/);
    if (expected > duration) assert.match(notes, /中段可伸縮的停頓；沒有合適停頓就重排動作節拍再生成/);
    else assert.doesNotMatch(notes, /中段可伸縮/);
    assert.doesNotMatch(notes, /裁開頭|裁頭尾/);
    assert.equal(JSON.parse(r.file('plan.json')).tasks.find((v) => v.id === 'EP01-006:video').duration, expected);
  }
});

test('連續三鏡沒有設計尾幀圖，中間一鏡仍要把實際末幀交給下一鏡', (t) => {
  const r = run(t, {
    editBible: (b) => { b.project.use_last_frame = false; },
    editEp: (e) => {
      const middle = shot(e, 'EP01-006');
      delete middle.end;
      Object.assign(shot(e, 'EP01-007'), { link: '接續', setup: middle.setup, size: middle.size, type: middle.type, cast: structuredClone(middle.cast) });
    },
    plan: true,
  });
  const notes = sectionOf(r.file('EP01-storyboard.md'), 'EP01-006');
  assert.match(notes, /建議生成 3 秒段；保留上一鏡實際末幀接入的首幀；保留交給下一鏡的實際末幀/);
  const plan = JSON.parse(r.file('plan.json'));
  assert.equal(plan.shots.find((s) => s.id === 'EP01-006').tailFrame, null);
  assert.equal(plan.shots.find((s) => s.id === 'EP01-007').firstFrame, 'EP01-006:last');
});

test('只有接入首幀、工具上限剛好、未指定工具秒數，各自保留可用剪點', (t) => {
  const cap = run(t, {
    editBible: (b) => { b.project.clip_range = [2, 4]; b.project.use_last_frame = false; },
    editEp: (e) => { delete shot(e, 'EP01-006').end; },
  });
  assert.match(sectionOf(cap.file('EP01-storyboard.md'), 'EP01-006'), /建議生成 4 秒段；保留上一鏡實際末幀接入的首幀；只裁確認可省的尾段/);
  assert.match(sectionOf(cap.file('EP01-storyboard.md'), 'EP01-008'), /成片 4 秒，建議生成 4 秒段；保留設計的收尾落點/);
  assert.doesNotMatch(cap.checks, /EP01-008：成片 4 秒.*請拆鏡/);
  const noTool = run(t, { editBible: (b) => { delete b.project.clip_range; } });
  assert.match(sectionOf(noTool.file('EP01-storyboard.md'), 'EP01-006'), /工具秒數待定，優先選成片長度；保留上一鏡實際末幀接入的首幀；保留設計的收尾落點/);
  const tooLong = run(t, { editEp: (e) => { shot(e, 'EP01-006').duration = 31; }, plan: true });
  assert.match(tooLong.out, /EP01-006 成片 31 秒超過工具上限 30 秒，請先拆鏡/);
  assert.throws(() => tooLong.file('plan.json'), { code: 'ENOENT' });
});

test('末音節觸發動作只適用於本鏡實際生成的人聲，後配可用可見節拍並交給 post 對字', (t) => {
  const cue = '最後一個音節結束才低頭';
  const lineShot = (e) => shot(e, 'EP01-006');
  for (const [audio, type, unavailable] of [['後配口型', '對白', true], ['原生音效', '對白', true], ['原生音訊', '畫外音', true], ['原生音訊', '對白', false]]) {
    const r = run(t, {
      editBible: (b) => { b.project.audio_plan = audio; },
      editEp: (e) => { const s = lineShot(e); s.motion = cue; s.line.type = type; },
    });
    assert.equal(/EP01-006：motion 用台詞的末音節定動作/.test(r.checks), unavailable, audio + type);
  }
  const staged = run(t, { editEp: (e) => {
    const s = lineShot(e); s.motion = '保持直視兩秒，再低頭'; s.post = cue;
  }, plan: true });
  const plan = JSON.parse(staged.file('plan.json'));
  assert.equal(plan.shots.find((v) => v.id === 'EP01-006').post, cue);
  const prompt = plan.tasks.find((v) => v.id === 'EP01-006:video').prompts.zh;
  assert.match(prompt, /保持直視兩秒，再低頭/);
  assert.ok(!prompt.includes(cue));
  assert.doesNotMatch(staged.checks, /EP01-006：motion 用台詞的末音節定動作/);
});

test('標準範例：茶杯留在櫃台，收緊的是抹布；信封推近後仍與右手和桌緣同框', (t) => {
  const tea = JSON.parse(run(t, { example: 'creature-fx', plan: true }).file('plan.json'));
  const teaPrompt = (id) => tea.tasks.find((v) => v.id === id).prompts.zh;
  assert.match(teaPrompt('EP01-002:video'), /杯子放到[^。]*櫃台上[^。]*鬆手/);
  assert.match(teaPrompt('EP01-005:first'), /右手[^。]*布/);
  assert.match(teaPrompt('EP01-005:first'), /白瓷杯[^。]*櫃台上/);
  assert.match(teaPrompt('EP01-005:video'), /布攥成一團/);
  assert.match(teaPrompt('EP01-005:tail'), /白瓷杯直立原處/);
  const letter = JSON.parse(run(t, { plan: true }).file('plan.json'));
  for (const kind of ['first', 'video', 'tail']) {
    const prompt = letter.tasks.find((v) => v.id === 'EP01-008:' + kind).prompts.zh;
    for (const detail of [/右手/, /信封/, /桌緣/]) assert.match(prompt, detail, kind);
  }
});

test('標準範例：宴會兩種語言的底片依可見節拍鞠躬，成片用配音核對先後', (t) => {
  const plan = JSON.parse(run(t, { example: 'live-action', plan: true }).file('plan.json'));
  const clip = plan.tasks.find((v) => v.id === 'EP01-008:video').prompts;
  assert.match(clip.zh, /前兩秒站直[\s\S]*兩秒後才從腰部前傾/);
  assert.match(clip.en, /two seconds[\s\S]*(?:bow|bend|hinge)/i);
  for (const prompt of Object.values(clip)) assert.doesNotMatch(prompt, /音節|字音|syllable|greeting|沈董/iu);
  const shot = plan.shots.find((v) => v.id === 'EP01-008');
  assert.match(shot.post, /最後一個字音收完才開始鞠躬/);
  assert.match(shot.acceptance.join('；'), /對口型的時段內，嘴部清楚可見/);
});

test('last_frame: false：不出尾幀，也不要求 end', (t) => {
  const r = run(t);
  assert.equal(promptOf(r.file('EP01-storyboard.md'), 'EP01-003', '尾幀提示詞'), null);
  assert.doesNotMatch(r.checks, /EP01-003：缺少 end/);
});

test('#52：頭像與表情組圖不寫手與身形；沒寫 expressions 會提示', (t) => {
  const r = run(t, { editBible: (b) => { delete b.characters[0].expressions; } });
  const settings = r.file('settings.md');
  assert.match(sectionOf(settings, 'C01-a　設定圖'), /- 驗收重點：各視圖的外貌、辨識記號、造型與比例一致/);
  const headSection = sectionOf(settings, 'C01　頭像');
  assert.match(headSection, /- 驗收重點：[^\n]+和 C01-a 設定圖對得上/);
  const head = headSection.split('```text\n')[1].split('\n```')[0];
  assert.doesNotMatch(head, /手指|指甲|身形|身高|驗收重點/);
  assert.match(r.checks, /C01：林晚 沒有寫 expressions/);
});

test('#41：後配口型的台詞，說話的人在鞠躬或背對鏡頭要警告', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-006').cast[1].pos = '坐在畫面左側中景的桌前，低頭鞠躬'; } });
  assert.match(r.checks, /\[警告\] EP01-006：這句台詞之後另外配音、對口型（後配口型），說話的 C01-a/);
});

test('#42、#43：尾幀和首幀一樣、首幀寫了先後兩個動作，都會提示', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-004').end = '短髮戴眼鏡的高個男子仍然站在門口';
      shot(e, 'EP01-007').cast[0].gaze = '先看向桌邊，再看向窗外';
    },
  });
  assert.match(r.checks, /EP01-004：end 寫了「仍然」/);
  assert.match(r.checks, /EP01-007：C02-a 的 gaze 寫了先後兩個動作/);
});

test('#44：機位看不到場景的光源、又沒寫自己的光，會提示', (t) => {
  const r = run(t, { editEp: (e) => { delete e.setups.find((u) => u.id === 'S01-B').light; } });
  assert.match(r.checks, /S01-B：這個機位的背景看不到「窗」/);
});

test('後配口型：說話的人正面入鏡時，影片提示詞要他嘴唇閉合；其他有台詞的鏡頭，畫面裡的人不說話', (t) => {
  const r = run(t);
  const md = r.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-006', '影片提示詞'), /黑髮及肩的年輕女子的嘴唇保持閉合、嘴不動（口型之後另外做）/);
  // 005 說話的是背對鏡頭的陳嶼：畫面裡正面的林晚不說話
  assert.match(promptOf(md, 'EP01-005', '影片提示詞'), /人物嘴唇自然閉合，沒有說話/);
  // 沒有台詞的鏡頭不加
  assert.doesNotMatch(promptOf(md, 'EP01-007', '影片提示詞'), /嘴唇/);
});

test('原生音訊的鏡頭不加嘴唇閉合', (t) => {
  const r = run(t, { example: 'en-action' });
  assert.doesNotMatch(promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '影片提示詞'), /lips stay closed/);
});

test('正面朝向鏡頭卻看向畫面一側，會提示', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-004').cast[0].facing = '正面'; } });
  assert.match(r.checks, /EP01-004：C02-a 正面朝向鏡頭，視線卻看向畫面左側/);
});

test('混合模式（預設）：每個範例的每一鏡，列出的參考圖在首幀提示詞裡都有被指稱', () => {
  for (const ex of ['', 'creature-fx', 'live-action', 'en-action']) {
    // Windows 的 git 可能把 .md 取出成 CRLF；換回 \n 再切段
    const md = fs.readFileSync(path.join(EXAMPLES, ex, 'out', 'EP01-storyboard.md'), 'utf8').replace(/\r\n/g, '\n');
    const bible = readJson(path.join(EXAMPLES, ex, 'bible.json'));
    const zh = (bible.project.prompt_langs || ['zh', 'en']).includes('zh');
    for (const sec of md.split('\n### EP').slice(1)) {
      const id = `EP${sec.split(/\s/)[0]}`;
      const line = sec.split('\n').find((l) => l.startsWith('- 參考圖（依這個順序上傳'));
      if (!line) continue;
      const n = (line.match(/\d+\. /g) || []).length;
      const head = sec.split('\n').findIndex((l) => l.startsWith('首幀圖像提示詞'));
      const p = sec.split('\n').slice(head).join('\n').split('```text\n')[1].split('\n```')[0];
      for (let k = 1; k <= n; k++) {
        const token = zh ? `圖${k}` : `image ${k}`;
        assert.ok(new RegExp(`${token}(?!\\d)`).test(p), `${ex || 'main'} ${id}：第 ${k} 張參考圖沒有在首幀提示詞裡被指稱\n${line}\n${p}`);
      }
    }
  }
});

test('混合模式：外貌照寫，再標上參照第幾張；文字模式不標編號', (t) => {
  const mixed = promptOf(run(t).file('EP01-storyboard.md'), 'EP01-004', '首幀圖像提示詞');
  assert.match(mixed, /二十五歲左右的男性[^。]*（參照圖1）/);
  assert.match(mixed, /（背景參照圖2）/);
  const text = promptOf(run(t, { editBible: (b) => { b.project.ref_mode = '文字'; } }).file('EP01-storyboard.md'), 'EP01-004', '首幀圖像提示詞');
  assert.doesNotMatch(text, /參照圖|（圖\d）/);
  assert.match(text, /二十五歲左右的男性/);
});

test('refs 加的表情組圖接在那個人的表情後面，前一鏡的畫面寫成參照（取景不同時只借背景與光線）', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-005').refs = ['C01 表情組圖', 'EP01-004 的首幀圖']; } });
  const p = promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '首幀圖像提示詞');
  assert.match(p, /眼眶微紅，嘴唇自然閉合（表情參照圖\d）/);
  // 004 是單人的中全景，005 是雙人的過肩近景
  assert.match(p, /背景與光線參照圖\d，人物的位置與動作照文字/);
});

test('表情：中景以內沒寫 face 警告；寫情緒詞提示；中景以內表情排在位置前面', (t) => {
  const r = run(t, {
    editEp: (e) => {
      delete shot(e, 'EP01-007').cast[0].face;
      shot(e, 'EP01-004').cast[0].face = '神情緊張，嘴唇閉著';
    },
  });
  assert.match(r.checks, /\[警告\] EP01-007：C02-a 沒寫 face/);
  assert.match(r.checks, /EP01-004：C02-a 的 face 寫了「神情緊張」這種情緒詞/);
  const p = promptOf(run(t).file('EP01-storyboard.md'), 'EP01-005', '首幀圖像提示詞');
  assert.ok(p.indexOf('眼眶微紅') < p.indexOf('坐在畫面左側中景的桌前'), p);
});

test('看得清楚臉的鏡頭，motion 沒寫臉會提示；短稱裡的「眼鏡」不算寫到臉', (t) => {
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-007').motion = '短髮戴眼鏡的高個男子站在原地，肩膀隨呼吸起伏'; } });
  assert.match(r.checks, /EP01-007：motion 沒寫臉上的變化/);
});

test('#48：9:16 的中景並排兩個人會提示；過肩或有前後縱深就不提示', (t) => {
  const twoShot = (e) => {
    const s = shot(e, 'EP01-007');
    s.size = '中景';
    s.cast = [
      { char: 'C01-a', facing: '側面朝右', pos: '站在畫面左側', gaze: '看著對面的男子', hands: '雙手垂在身側', face: '嘴唇閉著' },
      { char: 'C02-a', facing: '側面朝左', pos: '站在畫面右側', gaze: '看著對面的女子', hands: '雙手垂在身側', face: '嘴唇閉著' },
    ];
  };
  const a = run(t, { editEp: twoShot });
  assert.match(a.checks, /EP01-007：9:16 的中景裡並排兩個人/);
  const b = run(t, { editEp: (e) => { twoShot(e); shot(e, 'EP01-007').cast[1].pos = '站在畫面右側後景'; } });
  assert.doesNotMatch(b.checks, /EP01-007：9:16/);
});

// ---------- 影片提示詞的其他要素：結束時、表情延續、環境、一致性、聲音、運鏡、負面詞 ----------

test('沒有尾幀圖時，end 寫進影片提示詞（工具不吃尾幀，或這一鏡關掉尾幀）', (t) => {
  const a = run(t, { editBible: (b) => { b.project.use_last_frame = false; } });
  assert.match(promptOf(a.file('EP01-storyboard.md'), 'EP01-002', '影片提示詞'), /結束時：頭微微低下，視線從窗外落到桌上的信封/);
  const b = run(t, { editEp: (e) => { shot(e, 'EP01-002').last_frame = false; } });
  const md = b.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-002', '影片提示詞'), /結束時：頭微微低下/);
  // 有尾幀圖的鏡頭不重複寫在影片提示詞，末段仍按尾幀驗收
  assert.doesNotMatch(promptOf(md, 'EP01-004', '影片提示詞'), /結束時/);
  assert.match(sectionOf(md, 'EP01-004'), /- 驗收重點：[^\n]*尾幀與影片收尾符合「/);
});

test('逐鏡交接可核對起點、動作與終點，後製狀態留在提示詞外', (t) => {
  const r = run(t, {
    editBible: (b) => { b.project.use_last_frame = false; },
    editEp: (e) => {
      Object.assign(shot(e, 'EP01-005'), {
        frame: '女子半身在畫面左側，桌沿斜入下方',
        end: '黑髮及肩的年輕女子已抬起頭，看向畫面前景的人',
        post: '在桌沿合成一道金色指引線',
      });
    },
  });
  const md = r.file('EP01-storyboard.md');
  const data = sectionOf(md, 'EP01-005');
  assert.match(data, /- 起點\n(?:  - [^\n]+\n)*  - 構圖：女子半身在畫面左側，桌沿斜入下方/);
  assert.match(data, /- 動作：黑髮及肩的年輕女子原本低頭看著信封[^\n]+\n- 終點：黑髮及肩的年輕女子已抬起頭，看向畫面前景的人/);
  assert.match(data, /- 後製：在桌沿合成一道金色指引線/);
  const focus = data.split('\n- 驗收重點：')[1].split('\n')[0];
  assert.match(focus, /首幀構圖符合「女子半身在畫面左側，桌沿斜入下方」/);
  assert.match(focus, /影片收尾符合「黑髮及肩的年輕女子已抬起頭，看向畫面前景的人」/);
  assert.match(focus, /後製完成後核對「在桌沿合成一道金色指引線」/);
  assert.ok(r.file('EP01-shots.csv').includes('"' + focus + '"'));
  assert.match(sectionOf(md, 'EP01-006'), /- 起點\n  - 沿用 EP01-005 的最後一幀當首幀/);
  assert.doesNotMatch(sectionOf(md, 'EP01-003'), /- 終點：/); // 只眨眼、吞嚥的普通鏡頭可省
  assert.equal(promptOf(md, 'EP01-005', '尾幀提示詞'), null);
  assert.doesNotMatch(promptOf(md, 'EP01-005', '首幀圖像提示詞'), /已抬起頭|金色指引線/);
  const video = promptOf(md, 'EP01-005', '影片提示詞');
  assert.match(video, /結束時：黑髮及肩的年輕女子已抬起頭，看向畫面前景的人/);
  assert.doesNotMatch(video, /金色指引線/);
  assert.doesNotMatch(r.checks, /EP01-005：下一鏡 .*請用 end/);
});

test('單首幀運鏡的驗收顯示取景變化與收勢', (t) => {
  const r = run(t, {
    editEp: (e) => {
      Object.assign(shot(e, 'EP01-002'), {
        camera: '順著女子的肩向右移，多露出一截窗框。\n回擺後停住',
        end: '視線落在桌上的信封，窗框露出右側邊緣。',
        last_frame: false,
      });
    },
  });
  const md = r.file('EP01-storyboard.md');
  const focus = sectionOf(md, 'EP01-002').split('\n- 驗收重點：')[1].split('\n')[0];
  assert.match(focus, /運鏡的方向、取景與主體相對位置符合「順著女子的肩向右移，多露出一截窗框。 回擺後停住」/);
  assert.match(focus, /影片收尾符合「視線落在桌上的信封，窗框露出右側邊緣」/);
  assert.equal(promptOf(md, 'EP01-002', '尾幀提示詞'), null);
});

test('後製特效設計圖與底片、合成驗收各保留自己的要求', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const asset = sectionOf(r.file('settings.md'), 'F03　特效設計圖');
  assert.match(asset, /- 驗收重點：[^\n]*供後製合成對照/);
  assert.match(asset.split('```text\n')[1].split('\n```')[0], /淡金色篆體小字/);
  const md = r.file('EP01-storyboard.md');
  const focus = sectionOf(md, 'EP01-008').split('\n- 驗收重點：')[1].split('\n')[0];
  assert.match(focus, /底片替「契約咒文，印記上方」留好位置/);
  assert.match(focus, /合成的「契約咒文」符合指定位置與狀態「[^」]+淡金色篆體小字」/);
  assert.doesNotMatch(promptOf(md, 'EP01-008', '首幀圖像提示詞'), /契約咒文|淡金色篆體小字/);
  assert.doesNotMatch(promptOf(md, 'EP01-008', '影片提示詞'), /契約咒文|淡金色篆體小字/);
});

test('後製切黑與登記的合成特效各自保留在 Markdown 和 CSV 驗收欄', (t) => {
  const r = run(t, { example: 'creature-fx', editEp: (e) => { shot(e, 'EP01-008').post = '結尾切黑'; } });
  const focus = sectionOf(r.file('EP01-storyboard.md'), 'EP01-008').split('\n- 驗收重點：')[1].split('\n')[0];
  assert.match(focus, /合成的「契約咒文」符合指定位置與狀態「[^」]+淡金色篆體小字」/);
  assert.match(focus, /後製完成後核對「結尾切黑」/);
  assert.ok(r.file('EP01-shots.csv').includes('"' + focus + '"'));
});

test('英文單首幀即使關掉中文，Markdown 與 CSV 仍能核對影片落點', (t) => {
  const r = run(t, { example: 'en-action', editEp: (e) => {
    Object.assign(shot(e, 'EP01-002'), { last_frame: false, end: { zh: false, en: 'The window has closed.' } });
  } });
  const focus = sectionOf(r.file('EP01-storyboard.md'), 'EP01-002').split('\n- 驗收重點：')[1].split('\n')[0];
  assert.match(focus, /影片收尾符合「The window has closed」/);
  assert.ok(r.file('EP01-shots.csv').includes('"' + focus + '"'));
});

test('製作清單保留圖像來源、機位、靜幀、尾幀編輯和接續鏡的實際末幀', (t) => {
  const r = run(t, { plan: true, editEp: (e) => { shot(e, 'EP01-002').refs = ['定稿的窗框照片']; } });
  const plan = JSON.parse(r.file('plan.json'));
  const tasks = new Map(plan.tasks.map((x) => [x.id, x]));
  const seen = new Set();
  for (const task of plan.tasks) {
    assert.ok(!seen.has(task.id));
    for (const i of task.inputs) assert.ok(seen.has(i.taskId), task.id + ' → ' + i.taskId);
    seen.add(task.id);
  }
  const crop = tasks.get('asset:S01-A 機位背景圖');
  assert.equal(crop.kind, 'crop_grid_cell');
  assert.equal(tasks.get(crop.inputs[0].taskId).inputs[0].taskId, 'asset:S01 場景定稿圖');
  assert.equal(tasks.get('asset:C01 頭像').inputs[0].taskId, 'asset:C01-a 設定圖');
  assert.equal(tasks.get('EP01-001:video').kind, 'still_post');
  assert.equal(tasks.get('external:定稿的窗框照片').kind, 'external');
  assert.equal(tasks.get('EP01-005:tail').kind, 'image_edit');
  assert.equal(tasks.get('EP01-005:tail').inputs[0].taskId, 'EP01-005:first');
  assert.equal(tasks.get('EP01-005:video').kind, 'video_i2v');
  assert.ok(tasks.get('EP01-005:video').inputs.some((i) => i.role === 'last_frame' && i.taskId === 'EP01-005:tail'));
  assert.equal(tasks.get('EP01-005:last').inputs[0].taskId, 'EP01-005:video');
  assert.equal(tasks.get('EP01-005:last').kind, 'extract_last_frame');
  assert.equal(plan.shots.find((x) => x.id === 'EP01-006').firstFrame, 'EP01-005:last');
  assert.equal(tasks.get('EP01-006:video').inputs[0].taskId, 'EP01-005:last');
  assert.equal(tasks.get('EP01-002:video').prompts.zh, promptOf(r.file('EP01-storyboard.md'), 'EP01-002', '影片提示詞'));
});

test('文生影片清單使結束狀態只進影片參考，沒有額外首尾幀任務', (t) => {
  const r = run(t, { plan: true, example: 'creature-fx', editBible: (b) => { b.project.video_mode = 't2v'; } });
  const plan = JSON.parse(r.file('plan.json'));
  const task = (id) => plan.tasks.find((x) => x.id === id);
  assert.equal(task('EP01-008:video').kind, 'video_t2v');
  assert.ok(task('EP01-008:video').inputs.every((i) => i.role === 'reference'));
  assert.ok(task('EP01-008:video').inputs.some((i) => i.taskId === 'asset:F02 特效參考圖・半開'));
  assert.equal(task('EP01-008:first'), undefined);
  assert.ok(plan.shots.every((s) => s.tailFrame === null && s.firstFrame === null));
});

test('單首幀模式把終點的狀態圖留作可選參考，不當輸入首幀或尾幀', (t) => {
  const r = run(t, { plan: true, example: 'creature-fx', editBible: (b) => { b.project.use_last_frame = false; } });
  const plan = JSON.parse(r.file('plan.json'));
  const video = plan.tasks.find((x) => x.id === 'EP01-008:video');
  assert.deepEqual(video.inputs, [{ role: 'first_frame', taskId: 'EP01-008:first' }]);
  assert.deepEqual(video.optionalReferences, [{ role: 'reference', taskId: 'asset:F02 特效參考圖・半開' }]);
  assert.equal(plan.shots.find((s) => s.id === 'EP01-008').tailFrame, null);
  assert.match(video.prompts.zh, /結束時：[^。]+半開/);
});

test('表情延續：motion 只寫視線與身體時帶上首幀的表情；寫了表情變化就不加', (t) => {
  const a = run(t, { example: 'live-action', editEp: (e) => {
    shot(e, 'EP01-008').motion = { zh: '戴細框眼鏡的灰髮中年男子站定，停一拍後鞠躬', en: 'the grey-haired man stands still, pauses, then bows' };
  } });
  const p = promptOf(a.file('EP01-storyboard.md'), 'EP01-008', '影片提示詞（中文）');
  assert.match(p, /戴細框眼鏡的灰髮中年男子的表情維持首幀的樣子：眼神放低，嘴角帶著客氣的淺笑，嘴唇閉著/);
  assert.match(promptOf(a.file('EP01-storyboard.md'), 'EP01-008', '影片提示詞（English）'), /holds the expression from the first frame: eyes lowered politely/);
  const b = run(t, { example: 'live-action', editEp: (e) => { shot(e, 'EP01-008').motion = { zh: '戴細框眼鏡的灰髮中年男子站定，嘴角的笑收起來，上半身彎下鞠躬', en: 'the grey-haired man stops, his smile fading, and bows from the waist' }; } });
  assert.doesNotMatch(promptOf(b.file('EP01-storyboard.md'), 'EP01-008', '影片提示詞（中文）'), /表情維持/);
});

test('環境的動態：場景的 ambient 進每一鏡，插入與特寫不套用，機位與鏡頭可以覆寫或關掉', (t) => {
  // 範例的 006 自己覆寫了 ambient（背景只看得到大門）；這裡拿掉它，看場景的 ambient 會不會進來
  const r = run(t, { example: 'creature-fx', editEp: (e) => { delete shot(e, 'EP01-006').ambient; } });
  const md = r.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-006', '影片提示詞'), /窗外的雨絲斜斜落下，吊燈的竹燈罩輕輕晃動/);
  assert.doesNotMatch(promptOf(md, 'EP01-001', '影片提示詞'), /雨絲/); // 特寫的插入鏡頭
  assert.match(promptOf(md, 'EP01-004', '影片提示詞'), /門外的雨絲斜斜落下/); // 這一鏡覆寫
  assert.doesNotMatch(promptOf(md, 'EP01-004', '影片提示詞'), /窗外的雨絲/);
  assert.doesNotMatch(promptOf(md, 'EP01-007', '影片提示詞'), /雨絲/); // 這一鏡填 false
  // 首幀不受影響
  assert.doesNotMatch(promptOf(md, 'EP01-006', '首幀圖像提示詞'), /雨絲斜斜落下/);
  // 主範例：朝玄關拍的機位填了 false
  const m = run(t);
  assert.match(promptOf(m.file('EP01-storyboard.md'), 'EP01-005', '影片提示詞'), /窗簾被微風輕輕帶動/);
  assert.doesNotMatch(promptOf(m.file('EP01-storyboard.md'), 'EP01-004', '影片提示詞'), /窗簾/);
});

test('場景寫了雨卻沒有 ambient 會提示；原生音效、原生音訊沒有 ambient_sound 也會提示', (t) => {
  const r = run(t, { example: 'creature-fx', editBible: (b) => { delete b.scenes[0].ambient; delete b.scenes[0].ambient_sound; } });
  assert.match(r.checks, /S01\.ambient：場景寫了「雨」，卻沒有 ambient/);
  assert.match(r.checks, /S01\.ambient_sound：影片工具會生成聲音/);
});

test('會動又會發光的特效，影片提示詞加一句光跟著晃動', (t) => {
  const r = run(t, { example: 'creature-fx' });
  assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-006', '影片提示詞'), /火焰在原地輕輕搖晃，上下浮動，照在周圍的光也跟著明暗晃動/);
});

test('一致性提醒：有人入鏡寫長相與服裝，沒有人寫畫面裡的東西；consistency_line: false 關掉', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const md = r.file('EP01-storyboard.md');
  assert.match(promptOf(md, 'EP01-005', '影片提示詞'), /除了上面寫到的變化，人物的長相、服裝與背景都和首幀一致/);
  assert.match(promptOf(md, 'EP01-001', '影片提示詞'), /除了上面寫到的變化，畫面裡的東西與背景都和首幀一致/);
  const off = run(t, { editBible: (b) => { b.project.consistency_line = false; } });
  assert.doesNotMatch(promptOf(off.file('EP01-storyboard.md'), 'EP01-002', '影片提示詞'), /和首幀一致/);
});

test('原生音效：環境聲與音效進影片提示詞，加「沒有人聲對白」，台詞不進去，說話的人嘴唇閉合', (t) => {
  const r = run(t, { example: 'creature-fx' });
  const md = r.file('EP01-storyboard.md');
  const p = promptOf(md, 'EP01-005', '影片提示詞');
  assert.match(p, /聲音：細雨打在木格窗上。沒有人聲對白。不要字幕，不要背景音樂。$/);
  assert.match(p, /短髮瘦臉的青年的嘴唇保持閉合、嘴不動（口型之後另外做）/);
  assert.doesNotMatch(p, /說：/);
  // 這一鏡的環境聲填 false：雨聲遠去
  assert.match(promptOf(md, 'EP01-008', '影片提示詞'), /聲音：一聲很輕的鈴響，雨聲遠去。/);
  // 逐鏡表的聲音欄也接上環境聲
  assert.match(r.file('EP01-shots.csv'), /"細雨打在木格窗上，壺蓋輕碰壺身的喀一聲"/);
});

test('音訊與影片的短指令：預設擋配樂與自動切鏡，填空字串關掉，自己寫的沒擋到會提示', (t) => {
  const off = run(t, { example: 'creature-fx', editBible: (b) => { b.project.audio_suffix = ''; b.project.video_suffix = ''; } });
  const p = promptOf(off.file('EP01-storyboard.md'), 'EP01-005', '影片提示詞');
  assert.doesNotMatch(p, /不要背景音樂|單一連續鏡頭/);
  const own = run(t, { example: 'creature-fx', editBible: (b) => { b.project.audio_suffix = '不要字幕'; b.project.video_suffix = '畫面穩定'; } });
  assert.match(own.checks, /project\.audio_suffix：audio_suffix 沒有擋掉配樂/);
  assert.match(own.checks, /project\.video_suffix：可靈 4\.0 會自己把一段影片切成好幾個鏡頭/);
});

test('video_suffix 的 {ar} 換成畫幅、{dur} 換成建議生成秒數', (t) => {
  const r = run(t, { editBible: (b) => { b.project.video_suffix = '--ar {ar} --duration {dur}'; } });
  // 「--」開頭的是工具參數：原樣接在最後，不補句號
  assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-002', '影片提示詞'), /一致。 --ar 9:16 --duration \d+$/);
  assert.doesNotMatch(r.checks, /沒換掉的/);
});

test('影片負面詞：只進影片的負面詞欄，接在通用負面詞後面；沒填會提示', (t) => {
  const r = run(t, { example: 'live-action' });
  const settings = r.file('settings.md');
  assert.match(settings, /## 影片負面詞[\s\S]*多餘的手指，變形的手，浮水印，磨皮過度的皮膚，閃爍，畫面抖動/);
  const csv = r.file('EP01-shots.csv');
  assert.match(csv.split('\n')[0], /"負面詞（中文）","影片負面詞（中文）"/);
  const none = run(t, { example: 'live-action', editBible: (b) => { delete b.project.negative_video; } });
  assert.match(none.checks, /project\.negative_video：填了通用負面詞，還沒有影片專用的/);
  assert.doesNotMatch(none.file('EP01-shots.csv').split('\n')[0], /影片負面詞/);
});

test('手持可以疊在運鏡前面；「手持固定」會提示', (t) => {
  const en = run(t, { example: 'en-action' });
  assert.match(promptOf(en.file('EP01-storyboard.md'), 'EP01-004', '影片提示詞'), /Gentle handheld push-in\./);
  const r = run(t, { editEp: (e) => { shot(e, 'EP01-004').camera = '手持跟拍'; shot(e, 'EP01-007').camera = '手持固定'; } });
  assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-004', '影片提示詞'), /鏡頭手持跟拍主體/);
  assert.match(r.checks, /EP01-007：「手持固定」互相矛盾/);
});

test('運鏡的終點：會改變取景的運鏡 end 沒寫取景會提示；鏡頭在動卻沒有尾幀也沒有 end 會提示', (t) => {
  const r = run(t, {
    editEp: (e) => {
      shot(e, 'EP01-007').camera = '緩慢推近';
      Object.assign(shot(e, 'EP01-003'), { camera: '左移', last_frame: false });
    },
  });
  assert.match(r.checks, /EP01-007：運鏡「緩慢推近」會改變取景，end 卻沒寫運鏡之後的取景/);
  assert.match(r.checks, /EP01-003：鏡頭在動（左移），請在 end 寫運鏡之後看到的樣子/);
  // 範例裡寫了取景的不提示
  assert.doesNotMatch(r.checks, /EP01-008：運鏡/);
});

test('參照標放在第一句後面：局部入鏡的片段以道具結尾時，不會接在道具的編號後面', (t) => {
  const r = run(t, { example: 'live-action' });
  const md = r.file('EP01-storyboard.md');
  const zh = promptOf(md, 'EP01-008', '首幀圖像提示詞（中文）');
  const en = promptOf(md, 'EP01-008', '首幀圖像提示詞（English）');
  assert.match(zh, /栗色大波浪長髮的年輕女子（顏色與質感參照圖\d），虛焦/);
  assert.match(en, /The young woman \(colours and textures as in image \d\) with long chestnut waves in the right background/);
  assert.doesNotMatch(zh, /（圖\d）（顏色與質感/);
  assert.doesNotMatch(en, /\(image \d\) \(colours and textures/);
});

test('參照標放在第一句後面：英文的第一句是「名詞 with 修飾語」時標在 with 前面，不從修飾語的逗號切開', (t) => {
  const r = run(t, {
    example: 'live-action',
    editBible: (b) => { b.characters[1].look.en = 'a woman of about twenty-five with sharp, delicate features, long chestnut waves falling down her back'; },
  });
  const en = promptOf(r.file('EP01-storyboard.md'), 'EP01-002', '首幀圖像提示詞（English）');
  assert.match(en, /A woman of about twenty-five \(as in image \d\) with sharp, delicate features, long chestnut waves/);
  assert.doesNotMatch(en, /with sharp \(as in image/);
});

test('造型的設定圖從第一個造型改：改到頭髮時不再要求髮型不變', (t) => {
  // live-action 的 C01-b 只改衣服：臉、髮型與體型都不變
  const a = run(t, { example: 'live-action' });
  assert.match(a.file('settings.md'), /以 圖1（C01-a 的定妝照）為底圖做圖像編輯，臉、髮型與體型保持不變/);
  // 狀態加了濕髮：只留臉與體型
  const b = run(t, {
    example: 'live-action',
    editBible: (bb) => {
      const v = bb.characters[0].variants[1];
      v.state = { zh: `${v.state.zh}，一縷濕髮貼在右臉頰上`, en: `${v.state.en}, a damp strand of hair stuck to her right cheek` };
    },
  });
  assert.match(b.file('settings.md'), /以 圖1（C01-a 的定妝照）為底圖做圖像編輯，臉與體型保持不變/);
  assert.match(b.file('settings.md'), /Edit image 1 \(the C01-a costume test photos\): keep the face and build unchanged/);
  // en-action 的 C01-b 淋濕了頭髮
  const c = run(t, { example: 'en-action' });
  assert.match(c.file('settings.md'), /Edit image 1 \(the C01-a character reference sheet\): keep the face and build unchanged/);
});


// 只核對文字。某個語言有禁令，不保證另一版也有。
for (const [name, suffix, gaps] of [
  ['簡體明確停用', '不要字幕，不要背景音乐', []],
  ['正體與英文分別停用', { zh: '無配樂，只收腳步', en: 'footsteps without background music' }, []],
  ['明確去掉縮寫', '不要BGM', []],
  ['明確說音樂要進來', '添加轻快的配乐', ['zh']],
  ['英語 music 一詞不是禁令', { zh: '不要配樂', en: 'gentle background music' }, ['en']],
  ['英語不能替中文補指令', { zh: '不要字幕', en: 'no score' }, ['zh']],
  ['兩種語言都沒擋', { zh: '配樂漸強', en: 'fade in the score' }, ['zh', 'en']],
  ['空白表示關閉', '', []],
  ['明確說兩者都不加', { zh: '不加字幕和背景音乐', en: 'no subtitles or music' }, []],
  ['句內有反向追加', '不要字幕，不要配樂。改用背景音樂。', ['zh']],
  ['英文另有加入音樂', { zh: '只要腳步，禁止配樂', en: 'no score, add music' }, ['en']],
  ['英文刻意停用短指令', { zh: '只收現場聲，別加配樂', en: false }, []],
]) {
  test('原生短指令按實際語言核對：' + name, (t) => {
    const langs = typeof suffix === 'object' ? ['zh', 'en'] : ['zh'];
    const r = run(t, { example: 'creature-fx', editBible: (b) => Object.assign(b.project, { audio_suffix: suffix, prompt_langs: langs }) });
    const hints = r.checks.split(/\r?\n/).filter((s) => s.includes('project.audio_suffix：audio_suffix 沒有擋掉配樂'));
    assert.equal(hints.length, gaps.length ? 1 : 0, name + ' ' + hints);
    if (gaps.length) assert.ok(hints[0].includes('（' + gaps.join('、') + '）'), hints[0]);
    const prompt = promptOf(r.file('EP01-storyboard.md'), 'EP01-005', '影片提示詞');
    if (suffix) assert.ok(prompt.includes(typeof suffix === 'string' ? suffix : suffix.zh), '原句須保留');
    else assert.doesNotMatch(prompt, /不要背景音樂/);
  });
}

test('簡體的畫外配樂與場內樂器分開檢查，原生音效保留現場聲', (t) => {
  const editEp = (e) => {
    shot(e, 'EP01-002').sound = '背景音乐慢慢升起';
    shot(e, 'EP01-004').sound = '巷口有人在拉二胡';
  };
  for (const example of ['', 'creature-fx']) {
    const r = run(t, { example, editEp });
    assert.match(r.checks, /EP01-002：sound 寫到了配樂/);
    assert.doesNotMatch(r.checks, /EP01-004：sound 寫到了配樂/);
    assert.match(r.file('EP01-shots.csv'), /巷口有人在拉二胡/);
    if (example) assert.match(promptOf(r.file('EP01-storyboard.md'), 'EP01-004', '影片提示詞'), /巷口有人在拉二胡/);
  }
});
