#!/usr/bin/env node
/**
 * 檢查表演稿（script-to-performance 的產出）有沒有守住規矩。
 *
 *   node check_performance.mjs <劇本檔> <表演稿檔> [--episode EP01] [--scene 1-3]
 *
 * 劇本檔支援電影、分幕、單集或 EP001-SC003 場標。預設核對整集或電影整份檔案，單場可指定 --scene。
 * 表演稿：每一場寫成「## 第 1-3 場　地點」，底下有「### 這場戲在演什麼」「### 光與聲音」「### 節拍」，
 * 節拍寫成「#### 1　節拍名（原文：……）」，高點在節拍標題後面加 ★；最後有「## 對劇本的補充」。
 *
 * 錯誤（必修）：找不到對應的場、缺必要段落、節拍沒有原文或原文和劇本對不上、每場的 ★ 不是剛好一個、
 *               表演稿多了劇本沒有的台詞、沒有補充清單。
 * 場次和台詞漏交、順序或說話者不符均為錯誤。動作引用和表演設計缺漏以警告提醒。
 * 有錯誤時結束碼是 1。沒有外部相依，Node 16 以上即可。
 */
import fs from 'fs';
import path from 'path';
import {
  dialogueMismatch, episodeNumber, findEpisodeScene, fragments, norm,
  parseDialogueLine, parseScript, quotedDialogue, report, sceneText, spokenTokens,
} from './script_parse.mjs';

const args = [], scope = {};
function usage() {
  console.error('用法：node check_performance.mjs <劇本檔> <表演稿檔> [--episode EP01] [--scene 1-3]');
  process.exit(2);
}
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (!arg.startsWith('--')) { args.push(arg); continue; }
  if (!['--episode', '--scene'].includes(arg)) usage();
  const value = argv[++i]?.trim();
  if (!value || value.startsWith('--')) usage();
  scope[arg.slice(2)] = value;
}
if (args.length !== 2 || (scope.episode && !episodeNumber(scope.episode))) usage();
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

const rows = perfText.split(/\r?\n/);
const title = rows.find(line => /^#\s+/.test(line)) || '';
const filename = path.basename(perfPath);
const film = script.format === 'film';
const namedScope = [title, filename].map(value =>
  /\bEP\d+\b\s*[-－]?\s*第\s*(\d+(?:-\d+)?)\s*[場场]/i.exec(value)?.[1] ||
  /\b(EP\d+-SC\d+)(?=\s|[-_－｜|]|表演稿|$)/i.exec(value)?.[1]).find(Boolean);
const fileScope = /^EP(\d+)-scene-(\d+)-performance\.md$/i.exec(filename);
const filmScope = film && /^#\s+第\s*([1-9]\d*)\s*[場场]\s*表演稿/.exec(title)?.[1];
const sceneId = scope.scene || filmScope || namedScope || (fileScope && `EP${fileScope[1]}-SC${fileScope[2]}`);
const hintedEpisode = /^(?:EP(\d+)-SC|(\d+)-)\d+$/i.exec(sceneId || '');
const inferred = /\bEP(\d+)/i.exec(title)?.[1] || hintedEpisode?.[1] || hintedEpisode?.[2];
const number = episodeNumber(scope.episode || inferred) ?? (script.episodes.length === 1 ? script.episodes[0].num : null);
const matches = script.episodes.filter(ep => ep.num === number);
const episode = matches.length === 1 ? matches[0] : null;
const sourceScene = id => film && !/^[1-9]\d*$/.test(id) ? null : findEpisodeScene(episode, id);
const selectedScene = sceneId ? sourceScene(sceneId) : null;
const expectedScenes = sceneId ? (selectedScene ? [selectedScene] : []) : episode?.scenes || [];
if (film && (scope.episode || inferred)) err('劇本', '電影不指定集數，核對單場請用 --scene 12 這類全片場號');
else if (!episode?.scenes.length) err('劇本', '讀不出可核對的集與場，請核對集標、場標與 --episode 的集數');
else if (sceneId && !selectedScene) err('劇本', `劇本裡找不到這一場（場號 ${sceneId}）`);

const speakers = new Set(script.episodes.flatMap(ep => ep.scenes).flatMap(scene =>
  scene.lines.filter(line => line.kind === 'dialogue').map(line => line.speaker)));
for (const item of script.unclassified) {
  if (item.issue) err('劇本第 ' + item.lineNo + ' 行', item.issue);
  else if (item.episode === episode?.num &&
      (!selectedScene || selectedScene.lines.some(line => line.lineNo === item.lineNo))) {
    err('劇本第 ' + item.lineNo + ' 行', '無法確認台詞或製作標記的格式，請確認「' + item.raw.slice(0, 40) + '」');
  }
}

// 把表演稿切成場：## 第 X 場 開頭，到下一個 ## 為止
const scenes = [];
let tail = null; // 不屬於任何一場的 ## 段落（補充、建議）
const tails = {};
let cur = null;
rows.forEach((line, i) => {
  const m = /^##\s+第\s*(\d+(?:-\d+)?)\s*[場场]/.exec(line) || /^##\s+(EP\d+-SC\d+)\b/i.exec(line);
  if (m) { cur = { id: m[1], lineNo: i + 1, rows: [] }; scenes.push(cur); tail = null; return; }
  const t = /^##\s+(?!#)(.*)$/.exec(line);
  if (t) { cur = null; tail = t[1].trim(); tails[tail] = []; return; }
  if (cur) cur.rows.push({ text: line, lineNo: i + 1 });
  else if (tail) tails[tail].push(line);
});

if (!scenes.length) err('表演稿', '找不到「## 第 X 場」：每一場用「## 第 1-3 場　地點」（分幕劇本）或「## 第 2 場　地點」（電影、單集劇本檔）開頭');

const covered = new Set();
let lastScene = -1;
for (const sc of scenes) {
  const where = `第 ${sc.id} 場`;
  const src = sourceScene(sc.id);
  if (!src) { err(where, `劇本裡找不到這一場（場號 ${sc.id}）；場號照劇本寫`); continue; }
  const index = expectedScenes.indexOf(src);
  if (index < 0) { err(where, `超出本次核對的第 ${sceneId} 場`); continue; }
  if (covered.has(src)) { err(where, '表演稿重複列出這一場'); continue; }
  if (index < lastScene) err(where, '場次順序與劇本不符');
  covered.add(src);
  lastScene = index;
  const body = sc.rows.map((r) => r.text);
  const has = (re) => body.some((l) => re.test(l));
  const designTitle = /^###\s*[這这][場场][戲戏]在演什[麼么]/;
  if (!has(designTitle)) err(where, '缺「### 這場戲在演什麼」：每個人想要什麼、怎麼表現、潛台詞、誰知道得多、分寸');
  else {
    const designStart = body.findIndex((l) => designTitle.test(l));
    const designEnd = body.findIndex((l, i) => i > designStart && /^###\s/.test(l));
    const design = body.slice(designStart, designEnd < 0 ? undefined : designEnd);
    if (design.filter((l) => /^\|/.test(l)).length < 3) err(where, '「這場戲在演什麼」沒有人物表（角色｜想要什麼｜怎麼表現）');
    for (const [k, label] of [[/[潛潜][台臺][詞词]/, '潛台詞'], [/[誰谁]知道得多/, '誰知道得多'], [/分寸/, '分寸']]) {
      if (!design.some((l) => k.test(l))) warn(where, `「這場戲在演什麼」沒有寫${label}`);
    }
  }
  if (!has(/^###\s*光[與与][聲声]音/)) err(where, '缺「### 光與聲音」：畫面裡的光源與方向、光或聲音在哪個轉折變化');
  if (!has(/^###\s*[節节]拍/)) err(where, '缺「### 節拍」');

  const beats = sc.rows.filter((r) => /^####\s/.test(r.text));
  if (!beats.length) err(where, '沒有節拍：每個節拍寫成「#### 1　節拍名（原文：……）」');
  const stars = beats.filter((r) => r.text.includes('★')).length;
  if (beats.length && stars !== 1) err(where, `★ 有 ${stars} 個；每場只標一個高點（拆鏡的 plan 只有一個 peak），其他要停的地方寫在節拍裡`);

  const scText = norm(sceneText(src));
  const quotes = [], dialogue = [];
  for (const b of beats) {
    const m = /（原文：(.+)）/.exec(b.text);
    if (!m) { err(`${where} 第 ${b.lineNo} 行`, `節拍沒有原文：「${b.text.replace(/^####\s*/, '').slice(0, 20)}」；照劇本的順序，每個節拍引用它對應的原文`); continue; }
    const q = m[1].replace(/）\s*★?\s*$/, '');
    quotes.push(q);
    dialogue.push(...quotedDialogue(q, speakers).map(line => ({
      ...line, where: `${where} 第 ${b.lineNo} 行`,
    })));
    for (const f of fragments(q)) {
      if (!scText.includes(f)) err(`${where} 第 ${b.lineNo} 行`, `原文對不上劇本：「${f.slice(0, 24)}」；原文要照抄劇本（可以用……省略），台詞一字不改`);
    }
  }
  const mismatch = dialogueMismatch(src.lines, dialogue);
  if (mismatch) err(mismatch.where || where, mismatch.msg);
  const quoted = norm(quotes.join(''));

  // 畫面與製作備註可跨節拍引用，提示讀者回看省略處。
  for (const l of src.lines) {
    if (l.kind === 'action' || l.kind === 'tag') {
      const head = norm(l.text).slice(0, 5);
      if (head.length >= 4 && !quoted.includes(head)) warn(`${where}（劇本第 ${l.lineNo} 行）`, `這行沒有被任何節拍的原文引用：「${l.raw.slice(0, 20)}」；漏拍了就補，刻意併進別的節拍就把它的開頭寫進那個節拍的原文`);
    }
  }

  // 節拍下若另抄台詞給演員，文字和說話者也必須來自同場。
  const bodyKey = line => JSON.stringify([line.speaker, spokenTokens(line.spoken)]);
  const scriptLines = new Set(src.lines.filter(line => line.kind === 'dialogue').map(bodyKey));
  for (const r of sc.rows) {
    const l = parseDialogueLine(r.text.trim().replace(/^[-*]\s+/, ''), speakers);
    if (l && !/^(想要|怎[麼么]表[現现]|[潛潜][台臺][詞词]|[誰谁]知道得多|分寸|接[戲戏]|光|[聲声]音|配[樂乐])$/.test(l.speaker) && !scriptLines.has(bodyKey(l))) {
      err(`${where} 第 ${r.lineNo} 行`, `表演稿多了一句劇本沒有的台詞「${l.speaker}：${l.spoken}」，請核對說話者、字詞與場次`);
    }
  }
}
for (const scene of expectedScenes) {
  if (!covered.has(scene)) err(`第 ${scene.id} 場（劇本第 ${scene.lineNo} 行）`, '表演稿缺少這一場');
}

const supplement = Object.keys(tails).find((k) => /[對对][劇剧]本的[補补]充/.test(k));
if (!supplement) err('表演稿', '缺「## 對劇本的補充」：逐條列出補了什麼，使用者才能刪');
else if (!tails[supplement].some((l) => /^\s*[-*]\s+\S/.test(l))) err('表演稿', '「對劇本的補充」是空的');
if (!Object.keys(tails).some((k) => /[給给][劇剧]本的建[議议]/.test(k))) hint('表演稿', '沒有「## 給劇本的建議」；沒有建議時可以省略，有的話寫在這裡，不要直接改劇本');

const errors = report(`表演稿：${path.basename(perfPath)}（${scenes.length} 場）　劇本：${path.basename(scriptPath)}`, items);
process.exit(errors ? 1 : 0);
