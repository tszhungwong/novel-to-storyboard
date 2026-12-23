#!/usr/bin/env node
/**
 * 檢查 story-to-script 寫出來的劇本專案：劇本說明加上一幕一個檔的分幕劇本。
 *
 *   node check_script.mjs <專案資料夾或劇本檔> [--view dialogue|timing]
 *
 * 劇本資料夾包含 00_script-guide.md 和 01_act-1-opening.md 這類分幕檔（以兩位數字加底線開頭）。
 *
 * 電影依序列表檢查全片場號，劇集對每集大綱，短劇與漫劇另查本幕分集表及鉤子、卡點。
 * 有錯誤時結束碼是 1。沒有外部相依，Node 16 以上即可。
 */
import fs from 'fs';
import path from 'path';
import { episodeNumber, parseScript, measureSpeech, report, SCENE_HEADER, SPECIAL_SCENE, sceneHeaderIssue, visibleRows } from './script_parse.mjs';
import { checkContinuity } from './script_continuity.mjs';

const [dir, flag, view, ...extra] = process.argv.slice(2);
if (!dir || (flag !== undefined && (flag !== '--view' || !['dialogue', 'timing'].includes(view) || extra.length))) {
  console.error('用法：node check_script.mjs <專案資料夾或劇本檔> [--view dialogue|timing]');
  process.exit(2);
}
if (!fs.existsSync(dir)) { console.error(`找不到劇本或資料夾：${dir}`); process.exit(2); }
const items = [];
const err = (where, msg) => items.push({ level: '錯誤', where, msg });
const warn = (where, msg) => items.push({ level: '警告', where, msg });
const hint = (where, msg) => items.push({ level: '提示', where, msg });

// Keep diagnostics and author-only material out of a dialogue read, including on a late failure.
const blocks = [];
function collectScene(scene, file) {
  if (view === 'timing') {
    let seconds = 0, last;
    for (const line of scene.lines) {
      if (line.kind === 'dialogue' && line.spoken) seconds += measureSpeech(line.spoken).seconds;
      if (line.kind === 'action' || line.kind === 'dialogue') last = line;
    }
    const tail = last ? `第 ${last.lineNo} 行 ${last.raw}` : '無動作或台詞';
    blocks.push(`${file} 第 ${scene.id} 場｜語音逐句相加約 ${seconds.toFixed(1)} 秒（未排停頓、動作或疊話）｜收在${tail}`);
    return;
  }
  const lines = [];
  for (const line of scene.lines) {
    if (line.kind === 'dialogue' && line.mode !== 'vo' && line.spoken) lines.push(line.spoken);
  }
  if (lines.length) blocks.push(lines.join('\n'));
}

function finish(title) {
  if (!view) return report(title, items) ? 1 : 0;
  for (const item of items) {
    if (item.level === '錯誤') console.error(`${item.where}：${item.msg}`);
  }
  if (items.some(item => item.level === '錯誤')) return 1;
  if (blocks.length) fs.writeFileSync(1, blocks.join(view === 'dialogue' ? '\n\n' : '\n') + '\n');
  return 0;
}

function checkHeadings(parsed, file) {
  for (const l of parsed.unclassified) {
    const where = `${file} 第 ${l.lineNo} 行`;
    if (l.issue) err(where, `${l.issue}：「${l.raw.slice(0, 72)}」`);
    else (view ? err : warn)(where, `無法確定格式「${l.raw.slice(0, 72)}」`);
  }
  if (view) {
    for (const line of parsed.loose) {
      if (line.kind === 'dialogue' || (view === 'timing' && line.kind === 'action')) err(`${file} 第 ${line.lineNo} 行`, '場次外的動作或台詞無法歸場');
    }
    for (const ep of parsed.episodes) for (const scene of ep.scenes) collectScene(scene, file);
  }
}

const filmScenes = new Map();
let lastFilmScene = 0;
function checkFilmNumber(scene, file) {
  const n = scene.sceneNum, where = `${file} 第 ${scene.id} 場`;
  if (filmScenes.has(n)) err(where, `場號重複：已在 ${filmScenes.get(n)} 寫過`);
  else if (n < lastFilmScene) err(where, `場號倒序：全片場號接續第 ${lastFilmScene} 場，不隨分幕重排`);
  else if (lastFilmScene && n !== lastFilmScene + 1) warn(where, `場號跳號：第 ${lastFilmScene} 場之後是第 ${n} 場；刪場或節錄保留原號`);
  filmScenes.set(n, file);
  lastFilmScene = n;
}

if (fs.statSync(dir).isFile()) {
  const text = fs.readFileSync(dir, 'utf8');
  const parsed = parseScript(text);
  const film = parsed.format === 'film';
  let scenes = 0, dialogue = 0;
  const seenEpisodes = new Set();
  for (const episode of parsed.episodes) {
    const where = '第 ' + episode.num + ' 集';
    if (seenEpisodes.has(episode.num)) err(where, '集數重複');
    seenEpisodes.add(episode.num);
    if (!episode.scenes.length) err(where, '沒有讀到場次');
    const seenScenes = new Set();
    for (const scene of episode.scenes) {
      const label = '第 ' + scene.id + ' 場';
      if (scene.epNum !== episode.num) err(label, '場標的集數和集標對不上');
      if (film) checkFilmNumber(scene, path.basename(dir));
      else if (seenScenes.has(scene.sceneNum)) err(label, '場號重複');
      else seenScenes.add(scene.sceneNum);
      scenes++;
      dialogue += scene.lines.filter(l => l.kind === 'dialogue' && l.spoken).length;
    }
  }
  checkHeadings(parsed, path.basename(dir));
  if (!parsed.episodes.length) err('劇本', '沒有讀到集標與場標');
  process.exit(finish(`劇本：${path.basename(dir)}（${film ? '電影' : parsed.episodes.length + ' 集'}、${scenes} 場、台詞 ${dialogue} 句）`));
}
if (!fs.statSync(dir).isDirectory()) { console.error(`找不到可讀的劇本或資料夾：${dir}`); process.exit(2); }

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
const guideName = files.find((f) => f === '00_script-guide.md') ||
  files.find((f) => /^00_/.test(f) && /劇本說明/.test(f)) ||
  files.find((f) => /^00_/.test(f));
const actFiles = files.filter((f) => /^\d{2}_/.test(f) && !/^00_/.test(f));

// Only the guide's structural keys are folded. Never touch values, speakers, source or line numbers.
const guideTerms = new Map(Object.entries({
  '规格':'規格', '剧本格式':'劇本格式', '待确认':'待確認', '每集大纲':'每集大綱', '叙事接续':'敘事接續',
  '在演什么':'在演什麼', '结尾的转折':'結尾的轉折', '大约页数或分钟':'大約頁數或分鐘',
  '集数':'集數', '集号':'集號', '开场钩子':'開場鉤子', '钩子':'鉤子', '卡点':'卡點'
}));
function guideField(value) {
  return guideTerms.get(value) ?? value;
}
/** 讀出 markdown 的 ## 段落：{ 標題: [行] } */
function sections(text) {
  const out = Object.create(null);
  let cur = null;
  for (const line of visibleRows(text)) {
    const m = /^##\s+(?!#)(.*)$/.exec(line);
    if (m) {
      cur = guideField(m[1].trim());
      if (out[cur] && /^(序列表|每集大綱|敘事接續|規格|故事核心|劇本格式|角色速查|待確認)$/.test(cur))
        err(guideName, `重複的「## ${cur}」，請合併成一張表或同一節`);
      out[cur] = [];
      continue;
    }
    if (cur) out[cur].push(line);
  }
  return out;
}

/** 表格：回傳 { header: [欄名], rows: [[格]] }，找第一個表頭符合 test 的表格 */
function findTable(lines, test, single = false) {
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const header = cells(lines[i]);
    if (!test(header)) continue;
    if (single) {
      const rule = cells(lines[i + 1]);
      if (rule.length !== header.length || rule.some(c => !/^:?-+:?$/.test(c))) return null;
    }
    const rows = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) rows.push(cells(lines[j]));
    if (single && lines.some((line, j) => (j < i || j >= i + 2 + rows.length) && /^\s*\|/.test(line))) return null;
    return { header, rows };
  }
  return null;
}

// ---------- 劇本說明 ----------
const cast = new Set(['旁白']);
const planned = new Set();
let film = false, series = false, continuityTable;
function checkPlan(lines, title, required) {
  const table = findTable(lines, () => true, true);
  const where = `${guideName} ${title}`;
  if (!table?.rows.length) { err(where, `「## ${title}」要有一張完整表格，含表頭、分隔行和內容`); return; }
  const fields = table.header.map(outlineField);
  const missing = required.filter(field => fields.indexOf(field) < 0 || fields.indexOf(field) !== fields.lastIndexOf(field));
  if (missing.length) { err(where, `${title}缺少或重複欄位：${missing.join('、')}`); return; }
  const columns = required.map(field => fields.indexOf(field));
  const seen = film ? new Set() : planned;
  for (const [i, row] of table.rows.entries()) {
    const label = `${where} 第 ${i + 1} 筆`;
    if (row.length !== fields.length || columns.some(c => !row[c])) {
      err(label, `欄數不符或必填欄空白：${required.join('、')}`);
      continue;
    }
    const raw = row[columns[0]];
    const id = film ? raw : /^(?:EP\d+|\d+|第\s*\d+\s*集)$/i.test(raw) && episodeNumber(raw);
    if (!id) err(label, `集號「${raw}」無效，請用正整數、EP01 或第 1 集`);
    else if (seen.has(id)) err(label, `${required[0]}「${raw}」重複`);
    else seen.add(id);
  }
}
if (!guideName) {
  err('劇本說明', '找不到 00_script-guide.md 或其他以 00_ 開頭的劇本說明。先寫劇本說明，再寫分幕劇本');
} else {
  const text = fs.readFileSync(path.join(dir, guideName), 'utf8').replace(/^﻿/, '');
  const secs = sections(text);
  const has = (re) => Object.keys(secs).find((k) => re.test(k));
  film = !!secs['序列表'];
  series = !!secs['每集大綱'];
  if (film && series) err(guideName, '「## 序列表」用於電影，「## 每集大綱」用於劇集，不能混用');
  if (film) checkPlan(secs['序列表'], '序列表', ['序列', '在演什麼', '結尾的轉折', '大約頁數或分鐘']);
  else if (series) checkPlan(secs['每集大綱'], '每集大綱', ['集', 'A 故事', 'B 故事']);
  if (secs['敘事接續']) continuityTable = findTable(secs['敘事接續'], () => true) ?? null;
  for (const [re, label, why] of [
    [/規格/, '規格', '作品形式、長度、畫幅與結構'],
    [/故事核心/, '故事核心', '一句話劇情、主題問題、結局'],
    [/分幕|^序列表$/, '分幕', '每一幕的集數與結尾的轉折；電影改用「## 序列表」'],
    [/劇本格式/, '劇本格式', '符號表，讀劇本的人才看得懂'],
    [/角色速查/, '角色速查', '每個角色的一句話、視覺記號、說話方式'],
  ]) if (!has(re)) err(guideName, `缺「## ${label}」：${why}`);
  const core = has(/故事核心/);
  if (core) {
    const body = secs[core].join('\n');
    for (const [re, label] of [[/一句[話话][劇剧]情|logline/i, '一句話劇情'], [/主[題题]/, '主題問題'], [/[結结]局/, '結局']]) {
      if (!re.test(body)) warn(guideName, `故事核心沒有寫${label}`);
    }
  }
  const acts = has(/分幕/);
  if (!film && acts && !findTable(secs[acts], (h) => h.some((c) => /[轉转]折/.test(c)))) warn(guideName, '分幕沒有表格，或表格沒有「結尾的轉折」欄');
  if (!has(/待確認/)) hint(guideName, '沒有「## 待確認」：自己決定、需要使用者確認的地方列在這裡；都確認過了可以寫「無」');
  const castSec = has(/角色速查/);
  if (castSec) {
    const table = findTable(secs[castSec], (h) => /角色|人物|名字/.test(h[0] || ''));
    if (!table || !table.rows.length) err(guideName, '角色速查沒有表格（第一欄是角色名）');
    else for (const r of table.rows) for (const name of (r[0] || '').replace(/\*\*/g, '').split(/[、\/／]/)) if (name.trim()) cast.add(name.trim().replace(/（.*）$/, ''));
  }
}

// ---------- 分幕檔 ----------
if (!actFiles.length) hint('專案', '還沒有分幕檔（01_第一幕_xx.md）；劇本說明確認後再寫');
const continuityScenes = [];
const written = new Map(); // 集號 → 檔名
const unknownSpeakers = new Map();
const outlineFields = ['集', '鉤子', '核心事件', '卡點'];
function outlineField(heading) {
  const label = guideField(heading.replace(/\*\*/g, '').replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim());
  if (/^(?:集數|集號|EP)$/i.test(label)) return '集';
  if (/^[AB]\s*故事$/.test(label)) return `${label[0]} 故事`;
  if (/^(?:大?[約约])?(?:[頁页][數数](?:[或／/]分[鐘钟])?|分[鐘钟])$/.test(label)) return '大約頁數或分鐘';
  if (label === '開場鉤子') return '鉤子';
  if (/^爽點[／/]核心事件$/.test(label)) return '核心事件';
  return label;
}
function checkShortPlan(f, lines) {
  const firstEpisode = lines.findIndex(line => /^(?:##\s*第\s*\d+\s*集|#\s+EP\d+)/i.test(line.trim()));
  const intro = firstEpisode < 0 ? lines : lines.slice(0, firstEpisode);
  const table = findTable(intro, header => outlineFields.every(field => header.map(outlineField).includes(field)))
    ?? findTable(intro, header => header.some(cell => outlineFields.includes(outlineField(cell))));
  const fields = table?.header.map(outlineField) ?? [];
  const episodeColumn = fields.indexOf('集');
  const tablePlanned = new Set();
  if (!table) err(f, '沒有本幕分集表：檔案最上面要有一張表，欄位至少有集、鉤子、核心事件、卡點');
  else {
    const missing = outlineFields.filter(field => !fields.includes(field));
    if (missing.length) err(f, '本幕分集表缺少欄位：' + missing.join('、'));
    for (const row of table.rows) {
      const match = /(\d+)/.exec(row[episodeColumn] || '');
      if (match) { tablePlanned.add(Number(match[1])); planned.add(Number(match[1])); }
    }
  }

  return episodeColumn >= 0 ? tablePlanned : null;
}

for (const f of actFiles) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  const parsed = parseScript(text, { speakers: [...cast] });
  checkHeadings(parsed, f);
  if (film !== (parsed.format === 'film')) {
    err(f, film ? '電影分幕檔要有「第 12 場　夜．內．地點」這類場標，不加集標' : '電影場標需在劇本說明使用「## 序列表」');
    continue;
  }
  if (series && parsed.format !== 'acts') err(f, '劇集要用「## 第 1 集｜集名」及「1-1　夜．內．地點」');
  const tablePlanned = film ? null : series ? planned : checkShortPlan(f, parsed.rows);
  if (parsed.format === 'legacy') warn(f, '這個分幕檔用的是單集劇本檔的格式（# EP01、## 第 1 場）；分幕檔照「## 第 1 集｜集名」「1-1　夜．內．地點」寫');
  for (const ep of parsed.episodes) {
    continuityScenes.push(...ep.scenes);
    const where = film ? f : `${f} 第 ${ep.num} 集`;
    if (!film) {
      if (written.has(ep.num)) err(where, `第 ${ep.num} 集寫了兩次（另一份在 ${written.get(ep.num)}）`);
      written.set(ep.num, f);
      if (tablePlanned && !tablePlanned.has(ep.num)) err(where, series ? '這一集不在劇本說明的每集大綱裡' : '這一集不在本幕分集表裡：先把它排進分集表（鉤子、核心事件、卡點）');
      if (!ep.scenes.length) { err(where, '沒有場：每一場用「1-1　夜．內．地點」開頭'); continue; }
    }
    const sceneNumbers = new Set();
    ep.scenes.forEach((s, i) => {
      const sw = `${f} 第 ${s.id} 場`;
      if (s.epNum !== ep.num) err(sw, `場號 ${s.id} 和集號 ${ep.num} 對不上：第 ${ep.num} 集的場寫成 ${ep.num}-1、${ep.num}-2…`);
      if (film) checkFilmNumber(s, f);
      else {
        if (sceneNumbers.has(s.sceneNum)) err(sw, '場號重複');
        sceneNumbers.add(s.sceneNum);
        if (series && (!Number.isSafeInteger(s.sceneNum) || s.sceneNum < 1 || s.id !== `${ep.num}-${s.sceneNum}` || !SCENE_HEADER.test(s.header))) {
          err(sw+' 第 '+s.lineNo+' 行', sceneHeaderIssue(s.header, '劇集場標用「集號-場號　夜．內．地點」，兩者都是正整數'));
        }
        if (s.sceneNum !== i + 1) warn(sw, `場號跳號：這是第 ${i + 1} 場，寫成了 ${s.id}`);
      }
      const special = SPECIAL_SCENE.test(s.header);
      if (!film && !series && !special && (!/[日夜晨昏午]/.test(s.header) || !/[內内外]/.test(s.header))) warn(sw, `場標沒有寫日夜或內外：「${s.header}」；照「日／夜．內／外．地點」寫（夢境、閃回寫在內外的位置）`);
      if (!s.lines.some((l) => l.kind === 'action')) warn(sw, '這一場沒有畫面（△）：只有台詞的戲，至少寫出人在哪裡、誰對誰起了反應');
      for (const l of s.lines) {
        if (l.kind !== 'dialogue') continue;
        const name = l.speaker.replace(/（.*）$/, '');
        if (!cast.has(name)) {
          if (!unknownSpeakers.has(name)) unknownSpeakers.set(name, { files: new Set(), units: new Set() });
          const u = unknownSpeakers.get(name);
          u.files.add(f);
          u.units.add(film ? s.sceneNum : ep.num);
        }
        if (/(^|[，,\s])(OS|O\.S\.|V\.O\.|VO)($|[，,\s])/i.test(l.paren)) hint(`${sw}（第 ${l.lineNo} 行）`, `「（${l.paren}）」容易混：心裡的話寫（內心），人在現場但不入鏡寫（畫外），敘事者寫 **旁白**`);
        if (!film && !series) {
          const speech = measureSpeech(l.spoken);
          if (speech.seconds > 6) hint(`${sw}（第 ${l.lineNo} 行）`, `這句光說話估計約 ${speech.seconds.toFixed(1)} 秒，連同換氣與對方的反應試讀，按可用時長安排`);
        }
      }
    });
    if (film || series) continue;
    const first = ep.scenes[0].lines.find((l) => !(l.kind === 'tag' && /字幕/.test(l.tag)));
    if (first && first.kind !== 'action' && !(first.kind === 'tag' && /特寫/.test(first.tag))) warn(where, `開場不是畫面（${first.raw.slice(0, 16)}）：鉤子要是一個畫面，第一行用 △ 或【特寫】寫（時間字幕可以在它前面）`);
    const hasCliff = ep.scenes.some((s) => s.lines.some((l) => l.kind === 'tag' && /卡點/.test(l.tag)));
    const last = ep.scenes[ep.scenes.length - 1].lines.filter((l) => l.kind !== 'text');
    const cliffAt = last.findIndex((l) => l.kind === 'tag' && /卡點/.test(l.tag));
    if (cliffAt >= 0 && cliffAt < last.length - 1) warn(where, `【卡點】後面還有 ${last.length - 1 - cliffAt} 行：卡點是這一集最後一個畫面，後面的畫面併進卡點或刪掉`);
    if (!hasCliff) warn(where, '沒有【卡點】：最後一個畫面寫成【卡點】，停在反應或問題上（全劇最後一集收束時可以不寫）');
  }
}
checkContinuity(continuityTable, continuityScenes, items);
const unit = film ? '場' : '集';
for (const [name, u] of unknownSpeakers) {
  const where = [...u.files].join('、');
  if (u.units.size >= 2) warn(where, `「${name}」在 ${u.units.size} ${unit}裡說話，卻不在角色速查裡：反覆出現的角色補進角色速查（一句話、視覺記號、說話方式），或改成角色速查裡的名字`);
  else hint(where, `「${name}」只在第 ${u.units.values().next().value} ${unit}說話，不在角色速查裡；一次性的配角可以不列`);
}

const nums = [...(film ? filmScenes : written).keys()].sort((a, b) => a - b);
if (!film) {
  for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) warn('專案', `集數跳號：寫了第 ${nums[i - 1]} 集和第 ${nums[i]} 集，中間沒有`);
}

const span = nums.length ? `已寫第 ${nums[0]}–${nums[nums.length - 1]} ${unit}（${nums.length} ${unit}）` : `還沒有寫任何一${unit}`;
const plan = planned.size ? `，${series ? '每集大綱' : '分集表'}排到第 ${Math.max(...planned)} 集` : '';
process.exitCode = finish(`劇本專案：${path.basename(path.resolve(dir))}　${span}${plan}`);
