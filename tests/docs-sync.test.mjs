// 欄位與用詞文件和腳本要對得上：文件寫的欄位與用詞，腳本都認得；腳本認得的，文件都有寫。
// 設定檔與分集表在 references/fields-bible.md，分鏡檔在 fields-shots.md，用詞在 vocab.md；每一節只在它該在的那一份裡找。
// 只改了一邊（新增欄位卻沒寫文件、改了用詞卻沒改腳本），這裡會失敗。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'plugin', 'skills', 'novel-to-storyboard', 'references');
const BIBLE = 'fields-bible.md';
const SHOTS = 'fields-shots.md';
const VOCAB = 'vocab.md';
const DOCS = Object.fromEntries([BIBLE, SHOTS, VOCAB, 'fields.md'].map((f) => [f, fs.readFileSync(path.join(REF, f), 'utf8').replace(/\r\n/g, '\n')]));
const JS = fs.readFileSync(path.join(ROOT, 'plugin', 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs'), 'utf8').replace(/\r\n/g, '\n');

// ---------- 讀文件 ----------
const sections = (file) => DOCS[file].split(/\n(?=#{2,3} )/);
const titleOf = (sec) => sec.split('\n')[0].replace(/^#+\s*/, '');
/** 某一份文件的某一節（## 或 ### 標題，到下一個標題為止）裡所有表格的第一欄，不含標題列 */
function firstColumn(file, heading) {
  const sec = sections(file).find((s) => titleOf(s) === heading);
  assert.ok(sec, `${file} 找不到「${heading}」這一節`);
  const cells = [];
  let block = [];
  for (const line of [...sec.split('\n'), '']) {
    if (line.startsWith('|')) block.push(line);
    else {
      cells.push(...block.slice(2).map((l) => l.split('|')[1].trim()));
      block = [];
    }
  }
  return { cells, text: sec };
}
/** 欄位名稱：第一欄裡 `name` 或 `name[]` 的部分（「`clip_range` 或 `clip_lengths`」算兩個） */
const docFields = (file, heading) => [...new Set(firstColumn(file, heading).cells.flatMap((c) => [...c.matchAll(/`(\w+)(?:\[\])?`/g)].map((m) => m[1])))];
/** 用詞：第一欄的詞，「推近、拉遠」這種寫在同一格的拆開 */
const docTerms = (heading) => firstColumn(VOCAB, heading).cells.flatMap((c) => c.split('、')).map((x) => x.replace(/`/g, '').trim()).filter(Boolean);

// ---------- 讀腳本 ----------
/** const NAME = ['a', 'b'] 的內容 */
function arrayConst(name) {
  const m = JS.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  assert.ok(m, `腳本裡找不到 const ${name} = [ … ]`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
/** const NAME = { key: …, … }; 的鍵：每一筆各佔一行，或整個物件寫在同一行 */
function objectKeys(name) {
  const multi = JS.match(new RegExp(`const ${name} = \\{\\n([\\s\\S]*?)\\n\\};`));
  if (multi) return [...multi[1].matchAll(/^ {2}(?:'([^']+)'|([^\s:'/]+)):/gm)].map((x) => x[1] || x[2]);
  const one = JS.match(new RegExp(`const ${name} = \\{([^\\n]*)\\};`));
  assert.ok(one, `腳本裡找不到 const ${name} = { … }`);
  return [...one[1].matchAll(/(?:^|,)\s*(?:'([^']+)'|([^\s:',]+)):/g)].map((x) => x[1] || x[2]);
}
const sameSet = (doc, code, what) => {
  const d = new Set(doc);
  const c = new Set(code);
  const onlyDoc = [...d].filter((x) => !c.has(x));
  const onlyCode = [...c].filter((x) => !d.has(x));
  assert.deepEqual({ 文件有腳本沒有: onlyDoc, 腳本有文件沒有: onlyCode }, { 文件有腳本沒有: [], 腳本有文件沒有: [] }, what);
};

// 每一節在哪一份文件裡。下面的測試只在這裡寫的那一份找；同一節的表格出現在別份（或寫回舊的 fields.md），就檢查不到，所以也要擋
const HOME = {
  [BIBLE]: ['project', 'characters[]', 'scenes[]', 'props[]', 'effects[]', '其他', 'series.json', 'episodes[]'],
  [SHOTS]: ['EPxx.json', 'plan[]', 'setups[]', 'shots[]', 'cast[]'],
  [VOCAB]: ['景別（`size`）', '人物朝向（`cast[].facing`）', '鏡頭類型（`type`）', '角度（`angle`）', '機位高度（`height`）', '焦段（`lens`）', '運鏡（`camera`）', '速度（`speed`）', '生成方式（`render`）', '轉場（`transition`）', '台詞類型（`line.type`）'],
};

test('每一節只在它該在的那一份文件裡；fields.md 只剩索引', () => {
  for (const [home, heads] of Object.entries(HOME)) {
    for (const h of heads) {
      const where = Object.keys(DOCS).filter((f) => sections(f).some((s) => titleOf(s) === h));
      assert.deepEqual(where, [home], `「${h}」應該只在 ${home}，現在在：${where.join('、') || '（沒有）'}`);
    }
  }
  // 索引裡只有一張「檔案、內容、什麼時候讀」的表，沒有欄位表或用詞表
  assert.doesNotMatch(DOCS['fields.md'], /^\| (欄位|景別|朝向|類型|角度|高度|焦段|用詞|轉場) \|/m, 'fields.md 只放索引；欄位與用詞寫在 fields-bible.md、fields-shots.md、vocab.md');
});

test('project 的欄位：文件寫的就是腳本讀的', () => {
  const reads = [...new Set([...JS.matchAll(/\bP\.(\w+)/g)].map((m) => m[1]))];
  sameSet(docFields(BIBLE, 'project'), reads, `${BIBLE} 的 project 表 vs 腳本讀的 P.xxx`);
});

test('分鏡檔的欄位：EPxx.json、plan、setups、shots、cast 和腳本認得的欄位一致', () => {
  sameSet(docFields(SHOTS, 'EPxx.json'), arrayConst('EP_KEYS'), 'EPxx.json 最外層 vs EP_KEYS');
  sameSet(docFields(SHOTS, 'plan[]'), arrayConst('PLAN_KEYS'), 'plan[] vs PLAN_KEYS');
  sameSet(docFields(SHOTS, 'setups[]'), arrayConst('SETUP_KEYS'), 'setups[] vs SETUP_KEYS');
  sameSet(docFields(SHOTS, 'shots[]'), arrayConst('SHOT_KEYS'), 'shots[] vs SHOT_KEYS');
  sameSet(docFields(SHOTS, 'cast[]'), arrayConst('CAST_KEYS'), 'cast[] vs CAST_KEYS');
});

test('設定檔與分集表：文件寫的每一個欄位，腳本都有讀', () => {
  const read = (n) => new RegExp(`(\\.|\\['|'|")${n}\\b`).test(JS) || (n.endsWith('_states') && JS.includes('${key}_states'));
  for (const h of ['characters[]', 'scenes[]', 'props[]', 'effects[]', '其他', 'series.json', 'episodes[]']) {
    const fields = docFields(BIBLE, h);
    assert.ok(fields.length, `${BIBLE} 的 ${h} 沒有讀到任何欄位`);
    const unread = fields.filter((n) => !read(n));
    assert.deepEqual(unread, [], `${BIBLE} 的 ${h} 寫了這些欄位，腳本卻沒有讀：${unread.join('、')}`);
  }
});

test('用詞表：文件列的詞就是腳本認得的詞', () => {
  sameSet(docTerms('景別（`size`）'), objectKeys('SIZES'), '景別');
  sameSet(docTerms('人物朝向（`cast[].facing`）'), objectKeys('FACINGS'), '人物朝向');
  sameSet(docTerms('鏡頭類型（`type`）'), objectKeys('TYPES'), '鏡頭類型');
  sameSet(docTerms('角度（`angle`）'), objectKeys('ANGLES'), '角度');
  sameSet(docTerms('機位高度（`height`）'), objectKeys('HEIGHTS'), '機位高度');
  sameSet(docTerms('焦段（`lens`）'), objectKeys('LENSES'), '焦段');
  sameSet(docTerms('運鏡（`camera`）'), objectKeys('MOVES'), '運鏡');
  sameSet(docTerms('速度（`speed`）'), objectKeys('SPEEDS'), '速度');
  sameSet(docTerms('生成方式（`render`）'), arrayConst('RENDERS'), '生成方式');
  sameSet(docTerms('轉場（`transition`）'), arrayConst('TRANSITIONS'), '轉場');
  // 台詞類型：VO、OS 是舊檔的寫法，腳本照收，文件在表格下面說明
  const lineTypes = arrayConst('LINE_TYPES');
  sameSet(docTerms('台詞類型（`line.type`）'), lineTypes.filter((x) => !['VO', 'OS'].includes(x)), '台詞類型');
  assert.match(firstColumn(VOCAB, '台詞類型（`line.type`）').text, /`VO`、`OS`/);
});

test('運鏡的前綴：腳本認得的每一個，文件都有寫', () => {
  const text = firstColumn(VOCAB, '運鏡（`camera`）').text;
  for (const p of objectKeys('MOVE_PREFIX')) assert.match(text, new RegExp(`「${p}」`), `運鏡一節沒有提到前綴「${p}」`);
});
