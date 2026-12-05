#!/usr/bin/env node
/**
 * 檢查表演稿（script-to-performance 的產出）有沒有守住規矩。
 *
 *   node check_performance.mjs <劇本檔> <表演稿檔>
 *
 * 劇本檔：story-to-script 的分幕劇本（場號寫成 1-3），或拆鏡專案的單集劇本檔 EPxx-script.md（場號寫成 2）。
 * 表演稿：每一場寫成「## 第 1-3 場　地點」，底下有「### 這場戲在演什麼」「### 光與聲音」「### 節拍」，
 * 節拍寫成「#### 1　節拍名（原文：……）」，高點在節拍標題後面加 ★；最後有「## 對劇本的補充」。
 *
 * 錯誤（必修）：找不到對應的場、缺必要段落、節拍沒有原文或原文和劇本對不上、每場的 ★ 不是剛好一個、
 *               表演稿多了劇本沒有的台詞、沒有補充清單。
 * 警告：劇本的台詞或畫面沒有被任何節拍的原文引用到（可能漏拍或改了字）、設計段落少了潛台詞／誰知道得多／分寸。
 * 有錯誤時結束碼是 1。沒有外部相依，Node 16 以上即可。
 */
import fs from 'fs';
import path from 'path';
import { parseScript, findScene, sceneText, norm, fragments, report } from './script_parse.mjs';

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('用法：node check_performance.mjs <劇本檔> <表演稿檔>');
  process.exit(2);
}
const [scriptPath, perfPath] = args;
for (const p of [scriptPath, perfPath]) {
  if (!fs.existsSync(p)) { console.error(`找不到檔案：${p}`); process.exit(2); }
}

const script = parseScript(fs.readFileSync(scriptPath, 'utf8'));
const perfText = fs.readFileSync(perfPath, 'utf8').replace(/^﻿/, '');
const items = [];
const err = (where, msg) => items.push({ level: '錯誤', where, msg });
const warn = (where, msg) => items.push({ level: '警告', where, msg });
const hint = (where, msg) => items.push({ level: '提示', where, msg });

if (script.format === 'unknown' || !script.episodes.length) {
  err('劇本', '讀不出集與場：分幕劇本要有「## 第 1 集｜集名」與「1-1　夜．內．地點」，單集劇本檔要有「# EP01」與「## 第 1 場」');
}

// 把表演稿切成場：## 第 X 場 開頭，到下一個 ## 為止
const rows = perfText.split(/\r?\n/);
const scenes = [];
let tail = null; // 不屬於任何一場的 ## 段落（補充、建議）
const tails = {};
let cur = null;
rows.forEach((line, i) => {
  const m = /^##\s+第\s*([0-9]+(?:-[0-9]+)?)\s*場/.exec(line);
  if (m) { cur = { id: m[1], lineNo: i + 1, rows: [] }; scenes.push(cur); tail = null; return; }
  const t = /^##\s+(?!#)(.*)$/.exec(line);
  if (t) { cur = null; tail = t[1].trim(); tails[tail] = []; return; }
  if (cur) cur.rows.push({ text: line, lineNo: i + 1 });
  else if (tail) tails[tail].push(line);
});

if (!scenes.length) err('表演稿', '找不到「## 第 X 場」：每一場用「## 第 1-3 場　地點」（分幕劇本）或「## 第 2 場　地點」（單集劇本檔）開頭');

const allQuotes = [];
for (const sc of scenes) {
  const where = `第 ${sc.id} 場`;
  const src = findScene(script, sc.id);
  if (!src) { err(where, `劇本裡找不到這一場（場號 ${sc.id}）；場號照劇本寫`); continue; }
  const body = sc.rows.map((r) => r.text);
  const has = (re) => body.some((l) => re.test(l));
  if (!has(/^###\s*這場戲在演什麼/)) err(where, '缺「### 這場戲在演什麼」：每個人想要什麼、怎麼表現、潛台詞、誰知道得多、分寸');
  else {
    const designStart = body.findIndex((l) => /^###\s*這場戲在演什麼/.test(l));
    const designEnd = body.findIndex((l, i) => i > designStart && /^###\s/.test(l));
    const design = body.slice(designStart, designEnd < 0 ? undefined : designEnd);
    if (design.filter((l) => /^\|/.test(l)).length < 3) err(where, '「這場戲在演什麼」沒有人物表（角色｜想要什麼｜怎麼表現）');
    for (const [k, label] of [[/潛台詞/, '潛台詞'], [/誰知道得多/, '誰知道得多'], [/分寸/, '分寸']]) {
      if (!design.some((l) => k.test(l))) warn(where, `「這場戲在演什麼」沒有寫${label}`);
    }
  }
  if (!has(/^###\s*光與聲音/)) err(where, '缺「### 光與聲音」：畫面裡的光源與方向、光或聲音在哪個轉折變化');
  if (!has(/^###\s*節拍/)) err(where, '缺「### 節拍」');

  const beats = sc.rows.filter((r) => /^####\s/.test(r.text));
  if (!beats.length) err(where, '沒有節拍：每個節拍寫成「#### 1　節拍名（原文：……）」');
  const stars = beats.filter((r) => r.text.includes('★')).length;
  if (beats.length && stars !== 1) err(where, `★ 有 ${stars} 個；每場只標一個高點（拆鏡的 plan 只有一個 peak），其他要停的地方寫在節拍裡`);

  const scText = norm(sceneText(src));
  const quotes = [];
  for (const b of beats) {
    const m = /（原文：(.+)）/.exec(b.text);
    if (!m) { err(`${where} 第 ${b.lineNo} 行`, `節拍沒有原文：「${b.text.replace(/^####\s*/, '').slice(0, 20)}」；照劇本的順序，每個節拍引用它對應的原文`); continue; }
    const q = m[1].replace(/）\s*★?\s*$/, '');
    quotes.push(q);
    for (const f of fragments(q)) {
      if (!scText.includes(f)) err(`${where} 第 ${b.lineNo} 行`, `原文對不上劇本：「${f.slice(0, 24)}」；原文要照抄劇本（可以用……省略），台詞一字不改`);
    }
  }
  allQuotes.push(...quotes);
  const quoted = norm(quotes.join(''));

  // 劇本的台詞都要在某個節拍的原文裡（沒漏拍、沒改字）
  for (const l of src.lines) {
    if (l.kind === 'dialogue') {
      const t = norm(l.text);
      if (t && !quoted.includes(t)) warn(`${where}（劇本第 ${l.lineNo} 行）`, `這句台詞沒有出現在任何節拍的原文裡：「${l.speaker}：${l.text.slice(0, 20)}」；漏拍了，或原文改了字`);
    } else if (l.kind === 'action' || l.kind === 'tag') {
      const head = norm(l.text).slice(0, 5);
      if (head.length >= 4 && !quoted.includes(head)) warn(`${where}（劇本第 ${l.lineNo} 行）`, `這行沒有被任何節拍的原文引用：「${l.raw.slice(0, 20)}」；漏拍了就補，刻意併進別的節拍就把它的開頭寫進那個節拍的原文`);
    }
  }

  // 表演稿裡像台詞的行，要是劇本裡的台詞
  const scriptLines = new Set(src.lines.filter((l) => l.kind === 'dialogue').map((l) => norm(l.text)));
  for (const r of sc.rows) {
    const m = /^\s*(?:[-*]\s*)?\*\*(.+?)\*\*\s*(?:（[^）]*）)?\s*[：:]\s*(.+)$/.exec(r.text);
    if (m && !/^(想要|怎麼表現|潛台詞|誰知道得多|分寸|接戲|光|聲音|配樂)/.test(m[1])) {
      const t = norm(m[2]);
      if (t && ![...scriptLines].some((s) => s.includes(t) || t.includes(s))) err(`${where} 第 ${r.lineNo} 行`, `表演稿多了一句劇本沒有的台詞：「${m[1]}：${m[2].slice(0, 20)}」；表演稿不加台詞，要改台詞寫進「給劇本的建議」`);
    }
  }
}

const supplement = Object.keys(tails).find((k) => /對劇本的補充/.test(k));
if (!supplement) err('表演稿', '缺「## 對劇本的補充」：逐條列出補了什麼，使用者才能刪');
else if (!tails[supplement].some((l) => /^\s*[-*]\s+\S/.test(l))) err('表演稿', '「對劇本的補充」是空的');
if (!Object.keys(tails).some((k) => /給劇本的建議/.test(k))) hint('表演稿', '沒有「## 給劇本的建議」；沒有建議時可以省略，有的話寫在這裡，不要直接改劇本');

const errors = report(`表演稿：${path.basename(perfPath)}（${scenes.length} 場）　劇本：${path.basename(scriptPath)}`, items);
process.exit(errors ? 1 : 0);
