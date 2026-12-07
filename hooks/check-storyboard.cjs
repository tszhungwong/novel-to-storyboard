#!/usr/bin/env node
/**
 * 分鏡自動檢查（PostToolUse hook，Codex）
 *
 * 改了 storyboard 資料夾裡的 bible.json、EPxx.json、series.json 或 EPxx-script.md 之後，
 * 自動跑一次 build_storyboard.mjs，把錯誤與警告回給模型。
 *
 * - 加 --check-only 只做內容檢查，不建立資料夾或寫入產出。
 *   要更新產出，照技能的流程自己執行腳本。
 * - 被改的檔案從 hook 輸入的 tool_input 找：Write／Edit 的 file_path，或 Codex apply_patch
 *   補丁裡的「*** Update File:」「*** Add File:」「*** Move to:」。
 * - 查找同層或 shared/ 內的分鏡設定。任何意外都安靜結束（exit 0、不輸出），不擋住工具。
 * - 沒有錯誤也沒有警告就不輸出，免得每改一次檔就在對話裡多一段字。
 * - 改了 bible.json 時連帶檢查最近改過的幾集；整個 hook 有時間上限，超過就停，說還有哪些沒檢查。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { episodeLayout } = require('../skills/novel-to-storyboard/scripts/project_layout.cjs');

const SCRIPT = path.join(__dirname, '..', 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs');
const MAX_LINES = 40; // 回給模型的錯誤與警告最多幾行
const MAX_EPISODES = 20; // 改了 bible.json 時，最多連帶檢查幾集（最近改過的）
// 整個 hook 最多跑多久（毫秒）：Codex 的 hook 設定沒有 timeout，集數多時不能讓工具一直等。
// STORYBOARD_HOOK_BUDGET_MS 只給測試用
const BUDGET_MS = Number(process.env.STORYBOARD_HOOK_BUDGET_MS) > 0 ? Number(process.env.STORYBOARD_HOOK_BUDGET_MS) : 45000;

async function main() {
  const started = Date.now();
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return;
  }
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const targets = new Map(); // 要跑的參數組合，key 去重
  const unresolved = [];
  const deadline = started + BUDGET_MS;
  let notChecked = 0; // 集數超過上限、沒有連帶檢查的
  for (const raw of changedFiles(input.tool_input)) {
    const file = path.resolve(cwd, raw);
    const kind = classify(file);
    if (!kind) continue;
    const dir = path.dirname(file);
    const groupedBible = episodeLayout(file)?.bible;
    const bible = [groupedBible, path.join(dir, 'bible.json')].find((candidate) => candidate && looksLikeBible(candidate));
    if (!bible) continue;
    if (kind === 'bible') {
      targets.set(bible, [bible]);
      const eps = episodesIn(dir);
      notChecked += eps.skipped;
      for (const ep of eps.files) targets.set(ep, [bible, ep]);
    } else if (kind === 'workbench') {
      const linked = workbenchEpisode(file, deadline);
      if (linked.file) targets.set(file, [bible, linked.file, '--workbench']);
      else unresolved.push({ label: checkLabel(file, cwd), failed: linked.reason });
    } else {
      targets.set(file, [bible, file]);
    }
  }
  if ((!targets.size && !unresolved.length) || !fs.existsSync(SCRIPT)) return;

  const checks = [...targets];
  const blocks = [];
  let next = 0;
  async function checkNext() {
    while (next < checks.length) {
      const now = Date.now();
      if (now >= deadline) return;
      const index = next++;
      const [file, args] = checks[index];
      blocks[index] = await runCheck(args, checkLabel(file, cwd), Math.min(deadline, now + 60000));
    }
  }
  // availableParallelism 會依執行環境的 CPU 親和性回報。舊版 Node 無此 API 時逐檔檢查。
  const lanes = Math.min(2, checks.length, os.availableParallelism ? os.availableParallelism() : 1);
  await Promise.all(Array.from({ length: lanes }, checkNext));
  const notStarted = checks.slice(next).map(([file]) => checkLabel(file, cwd));
  const text = summarize([...unresolved, ...blocks], { notChecked, notStarted });
  if (!text) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text },
  }));
}

function changedFiles(toolInput) {
  const out = new Set();
  const visit = (v, key) => {
    if (typeof v === 'string') {
      if (key === 'file_path' || key === 'path' || key === 'filePath') out.add(v);
      for (const m of v.matchAll(/^\*\*\* (?:Update File|Add File|Move to): (.+)$/gm)) out.add(m[1].trim());
    } else if (Array.isArray(v)) {
      for (const x of v) visit(x, key);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) visit(x, k);
    }
  };
  visit(toolInput, '');
  return [...out];
}

function classify(file) {
  const base = path.basename(file);
  if (base === 'bible.json') return 'bible';
  if (base === 'series.json') return 'series';
  if (/^EP\d+.*-script\.md$/i.test(base)) return 'script';
  if (/^(?:EP\d+.*|S\d+E\d+)-workbench\.json$/i.test(base)) return 'workbench';
  if (/^EP\d+.*-(?:director-treatment|production)\.json$/i.test(base)) return null;
  if (/^EP\d+[^\\/]*\.json$/i.test(base)) return 'episode';
  return null;
}

function workbenchEpisode(manifest, deadline) {
  const dir = path.dirname(manifest);
  const id = path.basename(manifest).replace(/-workbench\.json$/i, '');
  const conventional = path.join(dir, id + '.json');
  if (fs.existsSync(conventional)) return { file: conventional };
  const matches = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (Date.now() >= deadline) return { reason: '檢查沒有跑完：工作台對應分鏡的查找超過時間上限' };
    if (!item.isFile() || !/\.json$/i.test(item.name) || item.name === path.basename(manifest)) continue;
    const file = path.join(dir, item.name);
    try {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
      if (entry?.episode === id && Array.isArray(entry.shots)) matches.push(file);
    } catch { /* 旁邊其他尚未寫完的 JSON 不算對應分鏡。 */ }
  }
  if (matches.length === 1) return { file: matches[0] };
  return { reason: matches.length ? '有多份分鏡宣告同一集數 ' + id : '找不到宣告集數 ' + id + ' 的分鏡檔' };
}

// 只認分鏡用的設定檔；改壞了、暫時不是合法 JSON 的也算，讓腳本把錯誤說出來
function looksLikeBible(p) {
  let text;
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch {
    return false;
  }
  try {
    const j = JSON.parse(text.replace(/^﻿/, ''));
    return !!j && typeof j === 'object' && (('project' in j) || Array.isArray(j.characters));
  } catch {
    return text.includes('"project"') && text.includes('"characters"');
  }
}

/** 這個資料夾的分集檔：集數多時只取最近改過的 MAX_EPISODES 集（新寫的最需要檢查），再照集數排好。 */
function episodesIn(dir) {
  try {
    const sources = [dir];
    if (path.basename(dir) === 'shared') {
      const episodes = path.join(path.dirname(dir), 'episodes');
      if (fs.statSync(episodes, { throwIfNoEntry: false })?.isDirectory()) {
        for (const entry of fs.readdirSync(episodes, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const source = path.join(episodes, entry.name, 'source');
          if (fs.statSync(source, { throwIfNoEntry: false })?.isDirectory()) sources.push(source);
        }
      }
    }
    const all = sources.flatMap((source) => fs.readdirSync(source, { withFileTypes: true })
      .filter((entry) => entry.isFile() && classify(entry.name) === 'episode')
      .map(({ name: n }) => {
        const p = path.join(source, n);
        let t = 0;
        try { t = fs.statSync(p).mtimeMs; } catch { /* 讀不到修改時間就排最後 */ }
        return { n, p, t };
      }));
    const picked = all.sort((a, b) => b.t - a.t).slice(0, MAX_EPISODES)
      .sort((a, b) => a.n.localeCompare(b.n, 'en', { numeric: true }));
    return { files: picked.map((x) => x.p), skipped: all.length - picked.length };
  } catch {
    return { files: [], skipped: 0 };
  }
}

async function readOutput(stream) {
  stream.setEncoding('utf8');
  let text = '';
  for await (const chunk of stream) text += chunk;
  return text;
}

function checkLabel(file, cwd) {
  return path.relative(cwd, file) || path.basename(file);
}

async function runCheck(args, label, deadline) {
  let worker;
  let timer;
  try {
    // 分集與設定檔都是絕對路徑。每一檔有獨立的執行環境，主執行緒可中止逾時的檢查。
    worker = new Worker(SCRIPT, { argv: [...args, '--check-only'], stdout: true, stderr: true });
    let timedOut = false;
    let crash = '';
    worker.on('error', (error) => { crash = error.stack || error.message; });
    const ended = new Promise((resolve) => worker.once('exit', resolve));
    timer = setTimeout(() => {
      timedOut = true;
      worker.terminate().catch(() => {});
    }, Math.max(0, deadline - Date.now()));
    const [status, stdout, stderr] = await Promise.all([ended, readOutput(worker.stdout), readOutput(worker.stderr)]);
    if (timedOut || Date.now() >= deadline) return { label, failed: '檢查沒有跑完：超過時間上限（ETIMEDOUT）' };
    return parseResult(label, status, stdout, stderr || crash);
  } catch (error) {
    if (worker) await worker.terminate().catch(() => {});
    return { label, failed: `檢查沒有跑完：${error.message}` };
  } finally {
    clearTimeout(timer);
  }
}

function parseResult(label, status, stdout, stderr) {
  const lines = stdout.split(/\r?\n/);
  const head = lines.findIndex((l) => l.startsWith('檢查：'));
  if (head < 0) {
    // 腳本當掉時，stderr 前幾行是程式碼的位置；真正說明原因的是「TypeError: …」那一行
    const errLines = (stderr || stdout).trim().split(/\r?\n/);
    const cause = errLines.find((l) => /^\s*\w*Error\b.*:/.test(l));
    const why = cause ? `${cause.trim()}（${errLines[0].trim()}）` : errLines.slice(0, 3).join(' ');
    return { label, failed: why || `腳本結束碼 ${status}` };
  }
  const issues = lines.slice(head + 1).map((l) => l.trim()).filter((l) => /^\[(錯誤|警告|提示)\]/.test(l));
  return { label, counts: lines[head].replace(/^檢查：/, ''), issues };
}

/**
 * 整理成一段回給模型的文字。沒有錯誤、警告，也沒有跑不完的檢查時回傳空字串（不輸出）。
 * 改了 bible.json 會連帶跑好幾集，設定檔本身的問題每一集都會出現一次：錯誤與警告只列一次，提示只算不重複的，
 * 同一個原因跑不完的（bible.json 寫壞了）合成一行。
 */
function summarize(blocks, { notChecked = 0, notStarted = [] } = {}) {
  const failures = new Map(); // 原因 → 哪幾個檔案
  for (const b of blocks.filter((x) => x.failed)) failures.set(b.failed, [...(failures.get(b.failed) || []), b.label]);
  const seen = new Set();
  const hints = new Set();
  const body = [];
  let shown = 0;
  let hidden = 0;
  for (const b of blocks.filter((x) => !x.failed)) {
    const lines = [];
    for (const line of b.issues) {
      if (line.startsWith('[提示]')) { hints.add(line); continue; }
      if (seen.has(line)) continue;
      seen.add(line);
      if (shown < MAX_LINES) { lines.push(`  ${line}`); shown++; } else hidden++;
    }
    if (lines.length || b.issues.some((l) => !l.startsWith('[提示]'))) body.push(`- ${b.label}：${b.counts}`, ...lines);
  }
  if (!failures.size && !seen.size && !notStarted.length) return '';
  const out = ['[分鏡自動檢查] 剛改的檔案已經跑過 build_storyboard.mjs（只檢查，沒有更新 out/ 的產出）：'];
  for (const [why, labels] of failures) out.push(`- ${labels.join('、')}：${why}`);
  out.push(...body);
  if (hidden) out.push(`  ⋯還有 ${hidden} 則錯誤或警告沒有列出，執行腳本看全部。`);
  if (hints.size) out.push(`提示共 ${hints.size} 則沒有列出，執行腳本看全部。`);
  if (notStarted.length) out.push(`還有 ${notStarted.length} 個檔案沒在時間內檢查，執行腳本看全部。未開始：${notStarted.join('、')}。`);
  if (notChecked) out.push(`這個資料夾還有 ${notChecked} 集沒有連帶檢查（只檢查最近改過的 ${MAX_EPISODES} 集）。`);
  out.push('錯誤必須修；警告修掉，或有理由保留時在交付中說明。改完照技能的流程執行腳本，產出才會更新。');
  return out.join('\n');
}

main().catch(() => {
  // hook 出錯不能擋住工具：安靜結束
});
