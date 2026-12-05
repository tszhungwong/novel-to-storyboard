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
const SCRIPTS = path.join(ROOT, 'skills', 'novel-to-storyboard', 'scripts');
const PROJECT = path.join(ROOT, 'skills', 'story-to-script', 'examples', '午夜當鋪_劇本');
const LEGACY_SCRIPT = path.join(ROOT, 'skills', 'story-to-script', 'examples', 'EP01-script.md');
const PERF = path.join(ROOT, 'skills', 'script-to-performance', 'examples', 'EP01-第2場-表演稿.md');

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
const GUIDE = '00_劇本說明.md';
const ACT = '01_第一幕_開張.md';

test('範例劇本專案通過劇本檢查', () => {
  const r = runNode('check_script.mjs', [PROJECT]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.errors, 0, r.out);
  assert.equal(r.warnings, 0, r.out);
  assert.match(r.out, /已寫第 1–1 集/);
});

for (const [name, edit, re] of [
  ['沒有劇本說明', (e, dir) => fs.unlinkSync(path.join(dir, GUIDE)), /找不到 00_劇本說明/],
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
  ['場號跳號', (e) => e(ACT, (s) => s.replace('1-3　夜．外．沈記當鋪門口', '1-4　夜．外．沈記當鋪門口')), /場號跳號/],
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
  assert.match(r.out, /\[提示\].*台詞有 \d+ 個字/);
});

// ---------- 表演稿 ----------

function checkPerf(t, edit, scriptPath = LEGACY_SCRIPT, perfText = null) {
  const dir = tmp(t);
  const p = path.join(dir, 'perf.md');
  const text = perfText ?? fs.readFileSync(PERF, 'utf8');
  fs.writeFileSync(p, edit ? edit(text) : text);
  return runNode('check_performance.mjs', [scriptPath, p]);
}

test('範例表演稿通過表演稿檢查', () => {
  const r = runNode('check_performance.mjs', [LEGACY_SCRIPT, PERF]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.errors, 0, r.out);
  assert.equal(r.warnings, 0, r.out);
});

for (const [name, edit, re] of [
  ['原文改了字', (s) => s.replace('（原文：黑貓坐起來，舔了舔前爪，看向她。墨墨：新掌櫃，開張了。）', '（原文：黑貓坐起來，舔了舔前爪，看向她。墨墨：新掌櫃，開門了。）'), /原文對不上劇本/],
  ['兩個 ★', (s) => s.replace(/(#### 5　外婆（原文：[^\n]*）)/, '$1★'), /★ 有 2 個/],
  ['沒有 ★', (s) => s.replace('）★', '）'), /★ 有 0 個/],
  ['節拍沒有原文', (s) => s.replace(/#### 1　十二點（原文：[^）]*）/, '#### 1　十二點'), /節拍沒有原文/],
  ['多了一句台詞', (s) => s.replace('- 墨墨開口，語氣像在報時。說完繼續舔爪子。', '- 墨墨開口，語氣像在報時。說完繼續舔爪子。\n- **墨墨**：今晚客人很多。'), /多了一句劇本沒有的台詞/],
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

test('漏拍：劇本的台詞沒有被任何節拍引用會警告', (t) => {
  const r = checkPerf(t, (s) => s.replace('墨墨：我在這裡說了四十年話。', ''));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[警告\].*這句台詞沒有出現在任何節拍的原文裡：「墨墨：我在這裡說了四十年話/);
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
