// 劇本與表演稿的檢查腳本：check_script.mjs、check_performance.mjs。
// 範例本身要通過；每一種必修的錯都要抓得到。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = path.join(ROOT, 'plugin', 'shared', 'scripts');
const PROJECT = path.join(ROOT, 'examples', 'story-to-script', 'midnight-pawnshop-script');
const LEGACY_SCRIPT = path.join(ROOT, 'examples', 'story-to-script', 'EP01-script.md');
const PERF = path.join(ROOT, 'examples', 'direct-scenes', 'EP01-scene-2-performance.md');

import {parseScript,SCENE_HEADER} from '../plugin/shared/scripts/script_parse.mjs';

test('電影與劇集共用場別字形，標頭與對白不作全稿轉換', t => {
  for (const mark of ['內','内','内外','內外','外','閃回','闪回','梦境','回忆','幻觉','想象','想像']) {
    const header='翌晨．'+mark+'．內港';
    const text='\n第 1 场　'+header+'\n△ 雨落。\n阿宁：内里還有一層。';
    assert.ok(SCENE_HEADER.test(header),header);
    const film=parseScript(text), series=parseScript(text.replace('第 1 场','## 第 1 集\n1-1'));
    for(const [parsed,n] of [[film,2],[series,3]]) {
      assert.deepEqual(parsed.unclassified,[]);
      const scene=parsed.episodes[0].scenes[0];
      assert.equal(scene.header,header);
      assert.equal(scene.lineNo,n);
      assert.equal(scene.lines[1].raw,'阿宁：内里還有一層。');
      assert.equal(scene.lines[1].lineNo,n+2);
    }
  }
});

test('錯誤場別列出原詞和行號，錯誤分隔、倒序亦不能過', t=>{
  const file=path.join(tmp(t),'scene.md');
  for (const [text,rule] of [['\n第1场 夜．误填．內港',/scene.md 第 2 行.*場別.*误填/],
    ['第 1 场 夜:内:楼',/場標寫成/],['第 2 场 夜·内·池\n第 1 場 夜·外·巷',/倒序/]]) {
    fs.writeFileSync(file,text);
    const r=runNode('check_script.mjs',[file,'--view','timing']);
    assert.equal(r.code,1);
    assert.match(r.out,rule);
    if (text.includes('误填')) assert.ok(r.out.indexOf('误填')<r.out.indexOf('沒有讀到集標') || !r.out.includes('沒有讀到集標'));
  }
});

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function runNode(script, args) {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { encoding: 'utf8' });
  const out = r.stdout + r.stderr;
  const count = (k) => Number((new RegExp(`${k} (\\d+)`).exec(out) || [])[1] || 0);
  return { code: r.status, out, errors: count('錯誤'), warnings: count('警告') };
}

/** 複製範例專案，改一個檔再跑 check_script。 */
function checkProject(t, edit) {
  const dir = tmp(t);
  for (const f of fs.readdirSync(PROJECT)) fs.copyFileSync(path.join(PROJECT, f), path.join(dir, f));
  if (edit) edit((name, fn) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8')));
  }, dir);
  return runNode('check_script.mjs', [dir]);
}
const GUIDE = '00_script-guide.md';
const ACT = '01_act-1-opening.md';

test('本幕分集表逐欄核對必填欄位，集號可在任一欄', t => {
  for (const [header, field] of [['集', '集'], ['鉤子', '鉤子'], ['核心事件', '核心事件'], ['卡點（類型）', '卡點']]) {
    const missing = checkProject(t, edit => edit(ACT, text => text.replace('| ' + header + ' |', '| 備註 |')));
    assert.equal(missing.code, 1, missing.out);
    assert.match(missing.out, new RegExp('本幕分集表缺少欄位：' + field));
  }
  const reordered = checkProject(t, edit => edit(ACT, text => text.replace(/^\| ([^|]+) \| ([^|]+) \|/gm,
    (_, first, second) => '| ' + second + ' | ' + (first === '集' ? 'EP' : first) + ' |')));
  assert.equal(reordered.code, 0, reordered.out);
});

test('範例劇本專案通過劇本檢查', () => {
  const r = runNode('check_script.mjs', [PROJECT]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.errors, 0, r.out);
  assert.equal(r.warnings, 0, r.out);
  assert.match(r.out, /已寫第 1–1 集/);
});

test('單檔劇本回報缺少或重複的集場與無法辨認的標記', t => {
  const file = path.join(tmp(t), 'script.md');
  fs.writeFileSync(file, [
    '# EP01 開門', '## EP002-SC001 內 · 客廳 · 夜', '## EP001-SC001 外 · 路口 · 夜',
    '[unknown] 聲音', '# EP01 重複集數',
  ].join('\n'));
  const invalid = runNode('check_script.mjs', [file]);
  assert.equal(invalid.code, 1, invalid.out);
  for (const issue of ['集數重複', '沒有讀到場次', '場標的集數和集標對不上', '場號重複', '無法確定格式']) {
    assert.ok(invalid.out.includes(issue), issue);
  }
  fs.writeFileSync(file, '只有故事大綱');
  assert.match(runNode('check_script.mjs', [file]).out, /沒有讀到集標與場標/);
});

test('草擬中的劇本說明逐項報出缺漏；分幕檔標出舊格式與空集', t => {
  const draft = checkProject(t, (edit, dir) => {
    edit(GUIDE, () => '# 劇本說明\n## 規格\n## 故事核心\n## 分幕\n## 劇本格式\n## 角色速查\n');
    fs.unlinkSync(path.join(dir, ACT));
  });
  assert.equal(draft.code, 1, draft.out);
  for (const issue of ['沒有寫一句話劇情', '沒有寫主題問題', '沒有寫結局', '分幕沒有表格', '沒有「## 待確認」',
    '角色速查沒有表格', '還沒有分幕檔']) assert.ok(draft.out.includes(issue), issue);
  const old = checkProject(t, edit => edit(ACT, () => '# EP01 開門'));
  assert.equal(old.code, 1, old.out);
  assert.match(old.out, /用的是單集劇本檔的格式/);
  assert.match(old.out, /沒有場：每一場用/);
});

for (const [name, edit, re] of [
  ['沒有劇本說明', (e, dir) => fs.unlinkSync(path.join(dir, GUIDE)), /找不到 00_script-guide\.md/],
  ['劇本說明缺故事核心', (e) => e(GUIDE, (s) => s.replace('## 故事核心', '## 故事')), /缺「## 故事核心」/],
  ['劇本說明缺角色速查', (e) => e(GUIDE, (s) => s.replace('## 角色速查', '## 人物')), /缺「## 角色速查」/],
  ['分幕檔沒有分集表', (e) => e(ACT, (s) => s.replace(/\| 集 \|[\s\S]*?\n\n---/, '---')), /沒有本幕分集表/],
  ['寫了不在分集表裡的集', (e) => e(ACT, (s) => `${s}\n## 第 9 集｜多出來的\n\n9-1　夜．內．沈記當鋪\n△ 墨墨打了個呵欠。\n【卡點】燈熄了。\n`), /不在本幕分集表裡/],
  ['同一集寫了兩次', (e) => e(ACT, (s) => s + s.slice(s.indexOf('## 第 1 集'))), /寫了兩次/],
  ['場號和集號對不上', (e) => e(ACT, (s) => s.replace('1-3　夜．外．沈記當鋪門口', '2-3　夜．外．沈記當鋪門口')), /和集號 1 對不上/],
]) {
  test(`劇本檢查抓得到：${name}`, (t) => {
    const r = checkProject(t, edit);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, re);
  });
}

for (const [name, edit, re] of [
  ['開場不是畫面', (e) => e(ACT, (s) => s.replace('1-1　日．內．沈記當鋪\n', '1-1　日．內．沈記當鋪\n**旁白**：先說一句。\n')), /開場不是畫面/],
  ['沒有卡點', (e) => e(ACT, (s) => s.replace('【卡點】沈小禾握著門把', '△ 沈小禾握著門把')), /沒有【卡點】/],
  ['場標沒有日夜內外', (e) => e(ACT, (s) => s.replace('1-3　夜．外．沈記當鋪門口', '1-3　沈記當鋪門口')), /場標沒有寫日夜或內外/],
  ['場號跳號', (e) => {
    e(ACT, (s) => s.replace('1-3　夜．外．沈記當鋪門口', '1-4　夜．外．沈記當鋪門口'));
    e(GUIDE, (s) => s.replaceAll('| 1-3 |', '| 1-4 |'));
  }, /場號跳號/],
  ['卡點後面還有畫面', (e) => e(ACT, (s) => `${s.trimEnd()}\n△ 銅鈴又響了一聲。\n`), /【卡點】後面還有 1 行/],
  ['一場沒有畫面', (e) => e(ACT, (s) => s.replace('△ 沈小禾拉開店門。紅燈籠下，石板街上排著一條看不到尾的長隊，人影都背著光。\n', '').replace('△ 門上的銅鈴響了一聲。\n', '').replace('△ 一個穿黃色快遞制服的寸頭青年走上石階，停在門口，喘著氣。\n', '').replace('△ 沈小禾回頭。墨墨蹲在櫃台上，瞇起眼睛，缺角的右耳抖了一下。\n', '')), /這一場沒有畫面/],
]) {
  test(`劇本檢查會警告：${name}`, (t) => {
    const r = checkProject(t, edit);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, re);
  });
}

test('劇本說明裡示範格式的程式碼區塊不算段落', (t) => {
  const fence = '```';
  const r = checkProject(t, (e) => e(GUIDE, (s) => s.replace('## 劇本格式\n', `## 劇本格式\n\n${fence}markdown\n## 第 2 集｜示範\n${fence}\n`)));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.warnings, 0, r.out);
});

test('反覆說話卻不在角色速查裡的人要警告，一次性的配角只提示', (t) => {
  const extra = (n) => `\n## 第 ${n} 集｜加的\n\n${n}-1　夜．內．沈記當鋪\n△ 門開了。\n**仲介**：鋪子簽約了嗎？\n【卡點】沒人回答。\n`;
  const once = checkProject(t, (e) => {
    e(ACT, (s) => s.replace('| EP04 |', '| EP05 | 加的 | 一 | 一 | 一 | 一（危機） | 一 |\n| EP04 |') + extra(5));
  });
  assert.match(once.out, /\[提示\].*「仲介」只在第 5 集說話/);
  const twice = checkProject(t, (e) => {
    e(ACT, (s) => s.replace('| EP04 |', '| EP05 | 加的 | 一 | 一 | 一 | 一（危機） | 一 |\n| EP06 | 加的 | 一 | 一 | 一 | 一（危機） | 一 |\n| EP04 |') + extra(5) + extra(6));
  });
  assert.match(twice.out, /\[警告\].*「仲介」在 2 集裡說話/);
});

test('OS、V.O. 標記與太長的台詞只給提示', (t) => {
  const r = checkProject(t, (e) => e(ACT, (s) => s
    .replace('**沈小禾**（內心）：記憶……要怎麼當？', '**沈小禾**（OS）：記憶……要怎麼當？')
    .replace('**阿傑**：我排了三個鐘頭……拜託。', '**阿傑**：我排了三個鐘頭又二十分鐘，腳都站麻了，老闆還在等我回去交差，拜託拜託。')));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[提示\].*（OS）」容易混/);
  assert.match(r.out, /\[提示\].*光說話估計約 \d+\.\d 秒/);
});

// ---------- 電影與劇集 ----------

const sequences = `## 序列表
| 序列 | 在演什麼 | 結尾的轉折 | 大約頁數或分鐘 |
|---|---|---|---|
| 退票 | 車站最後一天營業 | 她留下末班車票 | 5 分鐘 |
| 等車 | 她守著空月台 | 第一次沒替他留座 | 3 分鐘 |`;
const season = `## 分幕
| 幕 | 集數 | 在演什麼 | 結尾的轉折 |
|---|---|---|---|
| 一 | 1–2 | 兩人交接車站 | 她終於能走 |
## 每集大綱
| B 故事 | 集 | A 故事 |
|---|---|---|
| 兄妹還在分帳 | EP01 | 她留下車票 |
| 單線，留在妹妹的視點 | 第 2 集 | 她獨自告別 |`;
const station = '第 1 場　日．內．售票房\n**阿晴**：不退了。\n△ 阿晴收起車票。';
const platform = '第 2 場　夜．外．月台\n△ 阿晴把行李放在旁邊的空位。';
const tv1 = '## 第 1 集｜退票\n' + station.replace('第 1 場', '1-1');
const tv2 = '## 第 2 集｜等車\n' + platform.replace('第 2 場', '2-1');

function writeLongForm(t, plan, ...acts) {
  const dir = tmp(t);
  fs.writeFileSync(path.join(dir, GUIDE), `## 規格
橫式
## 故事核心
一句話劇情：阿晴送走末班車。主題問題：她還要等嗎？結局：她不再留座。
${plan}
## 劇本格式
△ 畫面
## 角色速查
| 角色 | 一句話 |
|---|---|
| 阿晴 | 站員 |
## 待確認
無`);
  acts.forEach((body, i) => fs.writeFileSync(path.join(dir, `0${i + 1}_act.md`), body));
  return dir;
}

function longForm(t, plan, ...acts) {
  return runNode('check_script.mjs', [writeLongForm(t, plan, ...acts)]);
}

test('分集幕前說明不混入連讀和估時，仍攔截場外台詞', t => {
  for (const view of ['dialogue', 'timing']) {
    const result = runNode('check_script.mjs', [PROJECT, '--view', view]);
    assert.equal(result.code, 0, result.out);
    assert.doesNotMatch(result.out, /一個想封箱的人|七歲的自己|午夜收記憶/);
    assert.match(result.out, view === 'dialogue' ? /新掌櫃/ : /第 1-1 場/);
  }
  const file = path.join(tmp(t), 'act.md');
  const text = '本幕在演：開張\n结尾的转折：關門\n本幕规则：限時\n## 第 1 集\n1-1　日．內．店裡\n**甲**：晚了。';
  fs.writeFileSync(file, text);
  const read = () => runNode('check_script.mjs', [file, '--view', 'dialogue']);
  assert.equal(read().out, '晚了。\n');
  fs.writeFileSync(file, '**甲**：還沒開始。\n' + text);
  assert.match(read().out, /第 1 行.*場次外/);
});

test('連讀只取現場台詞，保留畫外和重問，跨幕不洩漏身分或作者資料', t => {
  const file = path.join(tmp(t), '01_act.md');
  const opening = `${station}
**阿晴**（內心）：他還沒走。
**旁白**：三年前的事。
【字幕】秘密
**阿晴**（畫外）：不退了。
**阿晴**：我（清喉嚨）沒說不要。`;
  const ending = `${platform}\n**阿晴**：這裡有人嗎？`;
  const read = p => spawnSync(process.execPath, [path.join(SCRIPTS, 'check_script.mjs'), p, '--view', 'dialogue'], {encoding:'utf8'});
  fs.writeFileSync(file, opening + '\n' + ending);
  const expected = '不退了。\n不退了。\n我沒說不要。\n\n這裡有人嗎？\n';
  assert.equal(read(file).stdout, expected);
  assert.equal(read(writeLongForm(t, sequences, opening, ending)).stdout, expected);
  fs.writeFileSync(file, platform);
  const silent = read(file);
  assert.equal(silent.status, 0);
  assert.equal(silent.stdout, '');
  fs.writeFileSync(file, `**阿晴**：已經開始了？\n${opening}`);
  assert.match(read(file).stderr, /場次外/);
  fs.writeFileSync(file, opening + '\n[OS] 這句沒有說話人');
  const bad = read(file);
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /無法確定格式/);
});

test('排時含旁白、畫外與無聲尾場，不把語音估時計成全場片長', t => {
  const file = path.join(tmp(t), '01_act.md');
  const text = `第 1 場　日．內．車站
**旁白**：他們離開已經三年了。
**阿晴**（畫外）：等一下。
第 2 場　夜．內．車站
△ 站員收起最後一張椅子。`;
  const timing = () => spawnSync(process.execPath, [path.join(SCRIPTS, 'check_script.mjs'), file, '--view', 'timing'], { encoding:'utf8' });
  fs.writeFileSync(file, text);
  const res = timing();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /第 1 場.*2\.7 秒.*第 3 行.*等一下/);
  assert.match(res.stdout, /第 2 場.*0\.0 秒.*第 5 行.*收起最後一張椅子/);
  fs.writeFileSync(file, `△ 車子進站。\n${text}`);
  const stray = timing();
  assert.equal(stray.status, 1);
  assert.equal(stray.stdout, '');
  assert.match(stray.stderr, /場次外/);
});

test('電影序列表取代分幕；無集標、以聲音開場仍跨幕接號，刪場只警告一次', t => {
  const ok = longForm(t, sequences, station, platform);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(ok.warnings, 0, ok.out);
  assert.match(ok.out, /已寫第 1–2 場（2 場）/);
  assert.doesNotMatch(ok.out, /分集表|鉤子|卡點|第 1 集/);
  const gap = longForm(t, sequences, station, platform.replace('第 2 場', '第 12 場') + '\n第 13 場　晨．閃回．月台\n△ 長椅還在。');
  assert.equal(gap.code, 0, gap.out);
  assert.equal(gap.warnings, 1, gap.out);
  assert.match(gap.out, /場號跳號：第 1 場之後是第 12 場/);
  assert.match(gap.out, /已寫第 1–13 場（3 場）/);
});

test('劇集用全季每集大綱，不要求本幕鉤子表、開場畫面或卡點，可先排尚未寫的集', t => {
  for (const acts of [[tv1], [tv1, tv2]]) {
    const ok = longForm(t, season, ...acts);
    assert.equal(ok.code, 0, ok.out);
    assert.equal(ok.warnings, 0, ok.out);
    assert.match(ok.out, /每集大綱排到第 2 集/);
    assert.doesNotMatch(ok.out, /分集表|鉤子|卡點/);
  }
});

for (const [name, plan, acts, re] of [
  ['電影跨幕重號', sequences, [station, station], /場號重複.*01_act/],
  ['電影場號倒序', sequences, [platform, station], /場號倒序/],
  ['電影誤用集標', sequences, [tv1], /電影分幕檔/],
  ['電影場標少地點', sequences, [station + '\n第 2 場　夜．內．'], /電影場標寫成/],
  ['電影混入分集場標', sequences, [station + '\n1-2　夜．內．月台'], /電影不混用/],
  ['序列表重號', sequences.replace('等車', '退票'), [station], /序列「退票」重複/],
  ['序列表缺估時', sequences.replace('大約頁數或分鐘', '備註'), [station], /缺少或重複欄位：大約頁數或分鐘/],
  ['僅範例有序列表', '## 序列表\n~~~md\n' + sequences + '\n~~~', [station], /要有一張完整表格/],
  ['電影劇集大綱混用', sequences + '\n' + season, [station], /不能混用/],
  ['重複敘事接續', sequences + '\n## 敘事接續\n## 敘事接續', [station], /重複的「## 敘事接續」/],
  ['劇集缺 B 線', season.replace('B 故事', '備註'), [tv1], /缺少或重複欄位：B 故事/],
  ['劇集空白 B 線', season.replace('兄妹還在分帳', ''), [tv1], /必填欄空白/],
  ['大綱一列兩集', season.replace('EP01', 'EP01–02'), [tv1], /集號「EP01–02」無效/],
  ['大綱同一集兩種寫法', season.replace('第 2 集', '1'), [tv1], /集「1」重複/],
  ['寫了沒排的集', season.replace('第 2 集', 'EP03'), [tv1, tv2], /不在劇本說明的每集大綱/],
  ['劇集錯用舊場標', season, ['# EP01\n## 第 1 場　月台'], /劇集要用/],
  ['劇集同集場號重複', season, [tv1 + '\n1-1　夜．外．月台'], /場號重複/],
  ['劇集場號不是正整數', season, [tv1.replace('1-1', '1-0')], /劇集場標用/],
  ['劇集第二場場標損壞', season, [tv1 + '\n1-x　夜．內．候車室'], /分幕劇本照/],
]) {
  test(`長篇檢查抓得到：${name}`, t => {
    const invalid = longForm(t, plan, ...acts);
    assert.equal(invalid.code, 1, invalid.out);
    assert.match(invalid.out, re);
  });
}

// ---------- 表演稿 ----------

function checkPerf(t, edit, scriptPath = LEGACY_SCRIPT, perfText = null, flags = []) {
  const dir = tmp(t);
  const p = path.join(dir, 'perf.md');
  const text = perfText ?? fs.readFileSync(PERF, 'utf8');
  fs.writeFileSync(p, edit ? edit(text) : text);
  return runNode('check_performance.mjs', [scriptPath, p, ...flags]);
}

test('電影表演交接用全片第 12 場，不造集號、不誤讀檔內第二場為第 2 場', t => {
  const source = path.join(tmp(t), '02_act.md');
  const text = platform.replace('第 2 場', '第 11 場') + '\n第 12 場　夜．內．車廂\n△ 阿晴靠窗坐下。\n**阿晴**：走吧。';
  fs.writeFileSync(source, text);
  const direct = runNode('check_script.mjs', [source]);
  assert.equal(direct.code, 0, direct.out);
  assert.match(direct.out, /電影、2 場、台詞 1 句/);
  const perf = `# 第 12 場表演稿
## 第 12 場　車廂
### 這場戲在演什麼
| 人物 | 想要什麼 | 怎麼表現 |
|---|---|---|
| 阿晴 | 出發 | 不看空位 |
- 潛台詞：不等了
- 誰知道得多：阿晴
- 分寸：輕聲
### 光與聲音
月台燈，關門聲。
### 節拍
#### 1　出發（原文：阿晴靠窗坐下。**阿晴**：走吧。）★
## 對劇本的補充
- 不看空位`;
  const whole = perf.replace('# 第 12 場表演稿', '# 第二幕表演稿');
  const named = checkPerf(t, null, source, perf);
  assert.equal(named.code, 0, named.out);
  const scoped = checkPerf(t, null, source, whole, ['--scene', '12']);
  assert.equal(scoped.code, 0, scoped.out);
  for (const [content, flags, re] of [
    [whole, [], /第 11 場.*表演稿缺少這一場/],
    [whole, ['--scene', '2'], /找不到這一場（場號 2）/],
    [perf, ['--episode', 'EP01'], /電影不指定集數/],
    [perf.replace('## 第 12 場', '## 第 1-12 場'), [], /找不到這一場（場號 1-12）/],
    [perf.replace('走吧。', '走了。'), [], /原文對不上劇本/],
  ]) {
    const invalid = checkPerf(t, null, source, content, flags);
    assert.equal(invalid.code, 1, invalid.out);
    assert.match(invalid.out, re);
  }
  fs.appendFileSync(source, '\n第 13 場　車廂');
  const malformed = checkPerf(t, null, source, perf);
  assert.equal(malformed.code, 1, malformed.out);
  assert.match(malformed.out, /電影場標寫成/);
});

test('範例表演稿通過表演稿檢查', () => {
  const r = runNode('check_performance.mjs', [LEGACY_SCRIPT, PERF]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.errors, 0, r.out);
  assert.equal(r.warnings, 0, r.out);
});

test('表演交接回報重複、倒序場次與各場漏交的內容', t => {
  const content = ['# EP01 表演稿', '## 第 2 場', '### 這場戲在演什麼', '## 第 1 場',
    '## 第 2 場', '## 對劇本的補充'].join('\n');
  const invalid = checkPerf(t, null, LEGACY_SCRIPT, content);
  assert.equal(invalid.code, 1, invalid.out);
  for (const issue of ['表演稿重複列出這一場', '場次順序與劇本不符', '缺「### 這場戲在演什麼」',
    '沒有人物表', '沒有寫潛台詞', '缺「### 節拍」', '沒有節拍', '「對劇本的補充」是空的']) {
    assert.ok(invalid.out.includes(issue), issue);
  }
  const empty = checkPerf(t, null, LEGACY_SCRIPT, '# EP01 表演稿');
  assert.match(empty.out, /找不到「## 第 X 場」/);
});

test('指定未知集場或來源場內有未識別標記時停止表演交接', t => {
  for (const [flags, issue] of [[['--episode', 'EP99'], /讀不出可核對的集與場/],
    [['--scene', '1-99'], /劇本裡找不到這一場（場號 1-99）/]]) {
    const result = checkPerf(t, null, LEGACY_SCRIPT, null, flags);
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, issue);
  }
  const source = path.join(tmp(t), 'script.md');
  fs.writeFileSync(source, '# EP01 開門\n## EP001-SC002 內 · 店面 · 夜\n[unknown] 聲音');
  const ambiguous = checkPerf(t, null, source);
  assert.equal(ambiguous.code, 1, ambiguous.out);
  assert.match(ambiguous.out, /無法確認台詞或製作標記的格式/);
});

for (const [name, edit, re] of [
  ['原文改了字', (s) => s.replace('（原文：黑貓坐起來，舔了舔前爪，看向她。墨墨：新掌櫃，開張了。）', '（原文：黑貓坐起來，舔了舔前爪，看向她。墨墨：新掌櫃，開門了。）'), /原文對不上劇本/],
  ['原文換人說', (s) => s.replace('墨墨：新掌櫃，開張了。', '沈小禾：新掌櫃，開張了。'), /說話者不符/],
  ['原文換標點', (s) => s.replace('墨墨：新掌櫃，開張了。', '墨墨：新掌櫃，開張了！'), /原文對不上劇本/],
  ['表演行換了說話者', (s) => s.replace('- 墨墨開口，語氣像在報時。', '- 沈小禾：新掌櫃，開張了。\n- 墨墨開口，語氣像在報時。'), /多了一句劇本沒有的台詞/],
  ['兩個 ★', (s) => s.replace(/(#### 5　外婆（原文：[^\n]*）)/, '$1★'), /★ 有 2 個/],
  ['沒有 ★', (s) => s.replace('）★', '）'), /★ 有 0 個/],
  ['節拍沒有原文', (s) => s.replace(/#### 1　十二點（原文：[^）]*）/, '#### 1　十二點'), /節拍沒有原文/],
  ['多了一句台詞', (s) => s.replace(/^- 墨墨開口，.*$/m, '$&\n- **墨墨**：今晚客人很多。'), /多了一句劇本沒有的台詞/],
  ['缺光與聲音', (s) => s.replace('### 光與聲音', '### 光'), /缺「### 光與聲音」/],
  ['缺補充清單', (s) => s.replace(/## 對劇本的補充[\s\S]*?(?=## 給劇本的建議)/, ''), /缺「## 對劇本的補充」/],
  ['場號在劇本裡找不到', (s) => s.replace('## 第 2 場　當鋪店內・午夜', '## 第 7 場　當鋪店內・午夜'), /劇本裡找不到這一場/],
]) {
  test(`表演稿檢查抓得到：${name}`, (t) => {
    const r = checkPerf(t, edit);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, re);
  });
}

test('漏掉節拍中的劇本台詞會阻擋交接', (t) => {
  const r = checkPerf(t, (s) => s.replace('墨墨：我在這裡說了四十年話。', ''));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[錯誤\].*說話者不符.*沈小禾.*墨墨：我在這裡說了四十年話/);
});

test('整集表演稿抓漏場；明確指定單場只核對指定場次', (t) => {
  const asEpisode = s => s.replace('# EP01 第 2 場表演稿（範例）', '# EP01 表演稿');
  const missing = checkPerf(t, asEpisode);
  assert.equal(missing.code, 1, missing.out);
  assert.match(missing.out, /第 1 場.*表演稿缺少這一場/);
  assert.match(missing.out, /第 3 場.*表演稿缺少這一場/);
  const single = checkPerf(t, asEpisode, LEGACY_SCRIPT, null, ['--episode', 'EP01', '--scene', '1-2']);
  assert.equal(single.code, 0, single.out);
  const wrong = checkPerf(t, asEpisode, LEGACY_SCRIPT, null, ['--scene', 'EP001-SC003']);
  assert.equal(wrong.code, 1, wrong.out);
  assert.match(wrong.out, /超出本次核對/);
  const named = path.join(tmp(t), 'EP01-scene-2-performance.md');
  fs.writeFileSync(named, asEpisode(fs.readFileSync(PERF, 'utf8')).replace('# EP01 表演稿', '# 表演稿'));
  const inferred = runNode('check_performance.mjs', [LEGACY_SCRIPT, named]);
  assert.equal(inferred.code, 0, inferred.out);
  const override = runNode('check_performance.mjs', [LEGACY_SCRIPT, named, '--scene', '1-3']);
  assert.equal(override.code, 1, override.out);
  assert.match(override.out, /超出本次核對/);
});

test('舊單集的半角冒號單句角色仍會讀成台詞', (t) => {
  const dir = tmp(t);
  const script = path.join(dir, 'EP01-script.md');
  fs.writeFileSync(script, '# EP01 開門\n## 第 1 場 門口 夜 內\n△ 開門。\nAlice: Hello.\n林晚: 你好。\n');
  const direct = runNode('check_script.mjs', [script]);
  assert.equal(direct.code, 0, direct.out);
  assert.match(direct.out, /1 集、1 場、台詞 2 句/);
});

test('短劇格式的對白、VO、OS 共用同一場及講者解析', (t) => {
  const dir = tmp(t);
  const scriptPath = path.join(dir, '三句.md');
  const modern = [
    '# EP001 開門', '', '## EP001-SC001 內 · 店舖 · 夜', '人物：沈小禾、墨墨',
    '', '沈小禾把手放在門把上。', '她側頭聽。', '', '葛晴（壓低聲音）：你聽到了嗎？',
    '[VO] 沈小禾：等一下。', '[OS] 墨墨: 開門。', '',
    '[畫面文字] 午夜', '[SFX] 敲門', '[轉場] 切黑',
    '<!-- [OS] 墨墨：這句是註解。 -->', '', '```md', '墨墨：範例。', '```', '',
  ];
  fs.writeFileSync(scriptPath, modern.join('\n'));
  const direct = runNode('check_script.mjs', [scriptPath]);
  assert.equal(direct.code, 0, direct.out);
  assert.equal(direct.warnings, 0, direct.out);
  assert.match(direct.out, /1 集、1 場、台詞 3 句/);
  const bible = path.join(path.dirname(LEGACY_SCRIPT), 'bible.json');
  const estimate = runNode('build_storyboard.mjs', [bible, scriptPath, '--episode', 'EP001']);
  assert.equal(estimate.code, 0, estimate.out);
  assert.match(estimate.out, /EP001　1 場，台詞 3 句（對白 1、VO 1、OS 1）/);
  assert.match(estimate.out, /動作 1 段、畫面文字 1 處、其他製作標記 2 處/);
  assert.doesNotMatch(estimate.out, /估時不完整/);
  assert.equal(fs.existsSync(path.join(dir, 'out')), false);
  fs.appendFileSync(scriptPath, '第二格：桌上多了東西。\n');
  const partial = runNode('build_storyboard.mjs', [bible, scriptPath]);
  assert.equal(partial.code, 0, partial.out);
  assert.match(partial.out, /台詞 3 句.*估時不完整/);
  assert.match(partial.out, /第 \d+ 行：估時不完整，未完整計入「第二格/);
  const absent = runNode('build_storyboard.mjs', [bible, scriptPath, '--episode', 'EP02']);
  assert.equal(absent.code, 1, absent.out);
  assert.match(absent.out, /找不到 --episode 指定的第 2 集/);
});

test('分幕劇本逐集估算，多集台詞不與單集目標比較', (t) => {
  const dir = tmp(t);
  const scriptPath = path.join(dir, '第一幕.md');
  fs.writeFileSync(scriptPath, [
    '# 第一幕', '## 第 1 集｜開張', '1-1 日．內．店舖', '△ 墨墨看門。', '**墨墨**：開門。',
    '## 第 2 集｜打烊', '2-1 夜．內．店舖', '△ 墨墨關燈。', '**墨墨**：關門。', '**墨墨**：明天見。',
  ].join('\n'));
  const bible = path.join(path.dirname(LEGACY_SCRIPT), 'bible.json');
  const all = runNode('build_storyboard.mjs', [bible, scriptPath]);
  assert.equal(all.code, 0, all.out);
  assert.match(all.out, /EP01　1 場，台詞 1 句/);
  assert.match(all.out, /EP02　1 場，台詞 2 句/);
  assert.doesNotMatch(all.out, /台詞 3 句/);
  const selected = runNode('build_storyboard.mjs', [bible, scriptPath, '--episode', 'EP02']);
  assert.equal(selected.code, 0, selected.out);
  assert.doesNotMatch(selected.out, /EP01/);
  assert.match(selected.out, /EP02　1 場，台詞 2 句/);
});

test('表演稿也讀分幕劇本的場號（1-3）', (t) => {
  const perf = [
    '# EP01 第 1-3 場表演稿', '',
    '## 第 1-3 場　沈記當鋪門口', '',
    '### 這場戲在演什麼', '',
    '演完之後：第一位客人上門。轉折在節拍 3。觀眾跟著小禾。', '',
    '| | 想要什麼 | 怎麼表現 |', '|---|---|---|', '| 沈小禾 | 想關門 | 手一直握著門把 |', '',
    '- 潛台詞：她說不出拒絕', '- 誰知道得多：墨墨', '- 分寸：收著演', '',
    '### 光與聲音', '', '- 光：紅燈籠', '- 聲音：銅鈴', '',
    '### 節拍', '',
    '#### 1　長隊（原文：沈小禾拉開店門。……**旁白**：門外排隊的，全是來當東西的人。）', '', '- 她停在門口。', '',
    '#### 2　阿傑（原文：門上的銅鈴響了一聲。一個穿黃色快遞制服的寸頭青年走上石階……**阿傑**：請問……這裡可以當記憶嗎？**阿傑**：我排了三個鐘頭……拜託。）', '', '- 他喘著氣。', '',
    '#### 3　接不接 ★（原文：沈小禾回頭。……**墨墨**：接，還是不接？【卡點】沈小禾握著門把，看著阿傑，沒有回答。）', '', '- 她沒有回答。', '',
    '## 對劇本的補充（不改情節、不加台詞）', '', '- 她停在門口', '',
  ].join('\n');
  const act = path.join(PROJECT, ACT);
  const ok = checkPerf(t, null, act, perf);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(ok.warnings, 0, ok.out);
  const bad = checkPerf(t, (s) => s.replace('接，還是不接？', '接不接？'), act, perf);
  assert.match(bad.out, /原文對不上劇本/);
});

test('只正規化說明中的契約欄位，保留說話內容，重複別名不得蓋掉標題',t=>{
 const dir=tmp(t);
 const guide=['## 规格','电影。','## 故事核心','一句话剧情　老师收到回信。主题问题　敢不敢承认？结局　他读了。','## 序列表',
 '| 序列 | 在演什么 | 结尾的转折 | 大约页数或分钟 |','|---|---|---|---|','| 一 | 开信 | 说出实情 | 2 |',
 '## 剧本格式','动作标注。','## 角色速查','| 角色 | 动作 |','|---|---|','| 老师 | 念信 |','## 待确认','无'].join('\n');
 fs.writeFileSync(path.join(dir,'01_act-1.md'),'# 第一幕\n第 1 场　晨．内．教室\n**老师**：这里的规格是什么意思？\n');
 const write=s=>{fs.writeFileSync(path.join(dir,'00_script-guide.md'),s);return runNode('check_script.mjs',[dir]);};
 const r=write(guide);
 assert.equal(r.code,0,r.out);
 assert.doesNotMatch(r.out,/沒有寫|沒有「## 待確認」/);
 const duplicate=write(guide+'\n## 規格\n另一份');
 assert.equal(duplicate.code,1,duplicate.out);
 assert.match(duplicate.out,/重複.*規格/);
 const sameColumn=write(guide.replace('在演什么','结尾的转折'));
 assert.equal(sameColumn.code,1);
 assert.match(sameColumn.out,/缺少或重複欄位/);
});

test('簡體表演稿只放寬結構字形，缺段、換詞和跨場多說的內容仍要攔下',t=>{
  const labels=s=>s.replace('這場戲在演什麼','这场戏在演什么').replace('光與聲音','光与声音')
    .replace('### 節拍','### 节拍').replace('潛台詞：','潜台词：').replace('誰知道得多：','谁知道得多：')
    .replace('對劇本的補充','对剧本的补充').replace('給劇本的建議','给剧本的建议');
  const good=checkPerf(t,labels);
  assert.equal(good.code,0,good.out);
  assert.equal(good.warnings,0,good.out);
  assert.doesNotMatch(good.out,/沒有「## 給劇本的建議/);
  for(const [old,change,why] of [['光与声音','光影',/光與聲音/],['对剧本的补充','另列细节',/對劇本的補充/],
    ['牆上的老掛鐘','墙上的老挂钟',/原文對不上/],
    ['- 墨墨開口，語氣像在報時。','- 沈小禾：新掌櫃，開張了。',/多了一句/]]){
    const bad=checkPerf(t,s=>labels(s).replace(old,change));
    assert.equal(bad.code,1,bad.out);
    assert.match(bad.out,why);
  }
});
