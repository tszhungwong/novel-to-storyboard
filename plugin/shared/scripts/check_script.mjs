#!/usr/bin/env node
/**
 * 檢查 story-to-script 寫出來的劇本專案：劇本說明加上一幕一個檔的分幕劇本。
 *
 *   node check_script.mjs <專案資料夾或劇本檔>
 *
 * 劇本資料夾包含 00_script-guide.md 和 01_act-1-opening.md 這類分幕檔（以兩位數字加底線開頭）。
 *
 * 錯誤（必修）：沒有劇本說明、劇本說明缺必要段落（規格、故事核心、分幕、劇本格式、角色速查）、
 *               分幕檔沒有本幕分集表、寫了的集不在分集表裡、同一集寫了兩次、集裡沒有場、場號和集號對不上、場裡沒有畫面。
 * 警告：一集的第一行不是畫面（鉤子要是畫面）、一集沒有【卡點】、說話的人不在角色速查裡、場號跳號、集數跳號。
 * 提示：用了 OS、V.O. 這類容易混的標記、台詞太長、劇本說明沒有待確認。
 * 有錯誤時結束碼是 1。沒有外部相依，Node 16 以上即可。
 */
import fs from 'fs';
import path from 'path';
import { parseScript, norm, report } from './script_parse.mjs';

const dir = process.argv[2];
if (!dir) { console.error('用法：node check_script.mjs <專案資料夾或劇本檔>'); process.exit(2); }
if (!fs.existsSync(dir)) { console.error(`找不到劇本或資料夾：${dir}`); process.exit(2); }
const items = [];
const err = (where, msg) => items.push({ level: '錯誤', where, msg });
const warn = (where, msg) => items.push({ level: '警告', where, msg });
const hint = (where, msg) => items.push({ level: '提示', where, msg });

if (fs.statSync(dir).isFile()) {
  const text = fs.readFileSync(dir, 'utf8');
  const parsed = parseScript(text);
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
      if (seenScenes.has(scene.sceneNum)) err(label, '場號重複');
      seenScenes.add(scene.sceneNum);
      scenes++;
      dialogue += scene.lines.filter(l => l.kind === 'dialogue' && l.spoken).length;
    }
  }
  if (!parsed.episodes.length) err('劇本', '沒有讀到集標與場標');
  for (const l of parsed.unclassified) warn('第 ' + l.lineNo + ' 行', `無法確定格式「${l.raw.slice(0, 72)}」`);
  const errors = report(`劇本：${path.basename(dir)}（${parsed.episodes.length} 集、${scenes} 場、台詞 ${dialogue} 句）`, items);
  process.exit(errors ? 1 : 0);
}
if (!fs.statSync(dir).isDirectory()) { console.error(`找不到可讀的劇本或資料夾：${dir}`); process.exit(2); }

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
const guideName = files.find((f) => f === '00_script-guide.md') ||
  files.find((f) => /^00_/.test(f) && /劇本說明/.test(f)) ||
  files.find((f) => /^00_/.test(f));
const actFiles = files.filter((f) => /^\d{2}_/.test(f) && !/^00_/.test(f));

/** 讀出 markdown 的 ## 段落：{ 標題: [行] } */
function sections(text) {
  const out = {};
  let cur = null;
  let fenced = false; // 程式碼區塊裡的「## 第 2 集」是格式示範，不是段落
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fenced = !fenced; if (cur) out[cur].push(line); continue; }
    const m = fenced ? null : /^##\s+(?!#)(.*)$/.exec(line);
    if (m) { cur = m[1].trim(); out[cur] = []; continue; }
    if (cur) out[cur].push(line);
  }
  return out;
}

/** 表格：回傳 { header: [欄名], rows: [[格]] }，找第一個表頭符合 test 的表格 */
function findTable(lines, test) {
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const header = cells(lines[i]);
    if (!test(header)) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) rows.push(cells(lines[j]));
    return { header, rows };
  }
  return null;
}

// ---------- 劇本說明 ----------
const cast = new Set(['旁白']);
if (!guideName) {
  err('劇本說明', '找不到 00_script-guide.md 或其他以 00_ 開頭的劇本說明。先寫劇本說明，再寫分幕劇本');
} else {
  const text = fs.readFileSync(path.join(dir, guideName), 'utf8').replace(/^﻿/, '');
  const secs = sections(text);
  const has = (re) => Object.keys(secs).find((k) => re.test(k));
  for (const [re, label, why] of [
    [/規格/, '規格', '集數、畫幅、分幾幕、每集的結構'],
    [/故事核心/, '故事核心', '一句話劇情、主題問題、結局'],
    [/分幕/, '分幕', '每一幕的集數與結尾的轉折'],
    [/劇本格式/, '劇本格式', '符號表，讀劇本的人才看得懂'],
    [/角色速查/, '角色速查', '每個角色的一句話、視覺記號、說話方式'],
  ]) if (!has(re)) err(guideName, `缺「## ${label}」：${why}`);
  const core = has(/故事核心/);
  if (core) {
    const body = secs[core].join('\n');
    for (const [re, label] of [[/一句話劇情|logline/i, '一句話劇情'], [/主題/, '主題問題'], [/結局/, '結局']]) {
      if (!re.test(body)) warn(guideName, `故事核心沒有寫${label}`);
    }
  }
  const acts = has(/分幕/);
  if (acts && !findTable(secs[acts], (h) => h.some((c) => /轉折/.test(c)))) warn(guideName, '分幕沒有表格，或表格沒有「結尾的轉折」欄');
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
const written = new Map(); // 集號 → 檔名
const planned = new Set();
const unknownSpeakers = new Map(); // 名字 → 檔名集合
const outlineFields = ['集', '鉤子', '核心事件', '卡點'];
function outlineField(heading) {
  const label = heading.replace(/\*\*/g, '').replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim();
  if (/^(?:集數|集號|EP)$/i.test(label)) return '集';
  if (label === '開場鉤子') return '鉤子';
  if (/^爽點[／/]核心事件$/.test(label)) return '核心事件';
  return label;
}
for (const f of actFiles) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/);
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

  const parsed = parseScript(text, { speakers: [...cast] });
  if (parsed.format === 'legacy') warn(f, '這個分幕檔用的是單集劇本檔的格式（# EP01、## 第 1 場）；分幕檔照「## 第 1 集｜集名」「1-1　夜．內．地點」寫');
  for (const ep of parsed.episodes) {
    const where = `${f} 第 ${ep.num} 集`;
    if (written.has(ep.num)) err(where, `第 ${ep.num} 集寫了兩次（另一份在 ${written.get(ep.num)}）`);
    written.set(ep.num, f);
    if (episodeColumn >= 0 && !tablePlanned.has(ep.num)) err(where, '這一集不在本幕分集表裡：先把它排進分集表（鉤子、核心事件、卡點）');
    if (!ep.scenes.length) { err(where, '沒有場：每一場用「1-1　夜．內．地點」開頭'); continue; }
    ep.scenes.forEach((s, i) => {
      const sw = `${f} 第 ${s.id} 場`;
      if (s.epNum !== ep.num) err(sw, `場號 ${s.id} 和集號 ${ep.num} 對不上：第 ${ep.num} 集的場寫成 ${ep.num}-1、${ep.num}-2…`);
      if (s.sceneNum !== i + 1) warn(sw, `場號跳號：這是第 ${i + 1} 場，寫成了 ${s.id}`);
      const special = /夢境|閃回|回憶|幻境|幻覺|想像/.test(s.header);
      if (!special && (!/[日夜晨昏午]/.test(s.header) || !/[內外]/.test(s.header))) warn(sw, `場標沒有寫日夜或內外：「${s.header}」；照「日／夜．內／外．地點」寫（夢境、閃回寫在內外的位置）`);
      if (!s.lines.some((l) => l.kind === 'action')) warn(sw, '這一場沒有畫面（△）：只有台詞的戲，至少寫出人在哪裡、誰對誰起了反應');
      for (const l of s.lines) {
        if (l.kind !== 'dialogue') continue;
        const name = l.speaker.replace(/（.*）$/, '');
        if (!cast.has(name)) { if (!unknownSpeakers.has(name)) unknownSpeakers.set(name, { files: new Set(), eps: new Set() }); unknownSpeakers.get(name).files.add(f); unknownSpeakers.get(name).eps.add(ep.num); }
        if (/(^|[，,\s])(OS|O\.S\.|V\.O\.|VO)($|[，,\s])/i.test(l.paren)) hint(`${sw}（第 ${l.lineNo} 行）`, `「（${l.paren}）」容易混：心裡的話寫（內心），人在現場但不入鏡寫（畫外），敘事者寫 **旁白**`);
        if (norm(l.text).length > 25) hint(`${sw}（第 ${l.lineNo} 行）`, `台詞有 ${norm(l.text).length} 個字：一句盡量在 20 字以內，長的拆成幾句，中間插反應`);
      }
    });
    const first = ep.scenes[0].lines.find((l) => !(l.kind === 'tag' && /字幕/.test(l.tag)));
    if (first && first.kind !== 'action' && !(first.kind === 'tag' && /特寫/.test(first.tag))) warn(where, `開場不是畫面（${first.raw.slice(0, 16)}）：鉤子要是一個畫面，第一行用 △ 或【特寫】寫（時間字幕可以在它前面）`);
    const hasCliff = ep.scenes.some((s) => s.lines.some((l) => l.kind === 'tag' && /卡點/.test(l.tag)));
    const last = ep.scenes[ep.scenes.length - 1].lines.filter((l) => l.kind !== 'text');
    const cliffAt = last.findIndex((l) => l.kind === 'tag' && /卡點/.test(l.tag));
    if (cliffAt >= 0 && cliffAt < last.length - 1) warn(where, `【卡點】後面還有 ${last.length - 1 - cliffAt} 行：卡點是這一集最後一個畫面，後面的畫面併進卡點或刪掉`);
    if (!hasCliff) warn(where, '沒有【卡點】：最後一個畫面寫成【卡點】，停在反應或問題上（全劇最後一集收束時可以不寫）');
  }
}
for (const [name, u] of unknownSpeakers) {
  const where = [...u.files].join('、');
  if (u.eps.size >= 2) warn(where, `「${name}」在 ${u.eps.size} 集裡說話，卻不在角色速查裡：反覆出現的角色補進角色速查（一句話、視覺記號、說話方式），或改成角色速查裡的名字`);
  else hint(where, `「${name}」只在第 ${[...u.eps][0]} 集說話，不在角色速查裡；一次性的配角可以不列`);
}

const nums = [...written.keys()].sort((a, b) => a - b);
for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) warn('專案', `集數跳號：寫了第 ${nums[i - 1]} 集和第 ${nums[i]} 集，中間沒有`);

const span = nums.length ? `已寫第 ${nums[0]}–${nums[nums.length - 1]} 集（${nums.length} 集）` : '還沒有寫任何一集';
const plan = planned.size ? `，分集表排到第 ${Math.max(...planned)} 集` : '';
const errors = report(`劇本專案：${path.basename(path.resolve(dir))}　${span}${plan}`, items);
process.exit(errors ? 1 : 0);
