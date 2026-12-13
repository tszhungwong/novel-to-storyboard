#!/usr/bin/env node
// 跑完整測試，連子行程一起收集 V8 覆蓋。每個診斷呼叫及共用解析函式都須實際執行。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as aspectRatio from '../plugin/skills/novel-to-storyboard/scripts/aspect_ratio.mjs';
import episodeNames from '../plugin/skills/novel-to-storyboard/scripts/episode_names.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const scripts = path.join(root, 'plugin', 'skills', 'novel-to-storyboard', 'scripts');
const parsers = new Map([['episode_names.cjs', episodeNames], ['aspect_ratio.mjs', aspectRatio]]);
// 引用缺漏是組合程式的內部防呆，無法從分鏡資料觸發。reference-citations.test.mjs 另驗證這條規則。
const allowed = { file: 'build_storyboard.mjs', call: 'err(g.id, g.msg)' };

function* scriptFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* scriptFiles(full);
    else if (/\.(?:cjs|mjs)$/.test(entry.name)) yield full;
  }
}

function targets() {
  const result = new Map();
  for (const full of scriptFiles(scripts)) {
    const file = path.relative(scripts, full);
    const source = fs.readFileSync(full, 'utf8');
    const sites = [];
    const pattern = file === 'physical_continuity.mjs'
      ? /(?<![\w.])(?:report|err|warn|hint)\(/g : /(?<![\w.])(?:err|warn|hint)\(/g;
    for (const match of source.matchAll(pattern)) {
      const offset = match.index;
      const start = source.lastIndexOf('\n', offset - 1) + 1;
      if (/^\s*(?:\/\/|\*)|\bfunction\s+$/.test(source.slice(start, offset))) continue;
      const call = source.slice(offset).split('\n', 1)[0];
      const exempt = file === allowed.file && call.startsWith(allowed.call);
      sites.push({ offset, line: source.slice(0, offset).split('\n').length, call, exempt, hit: false });
    }
    const functions = new Map(Object.values(parsers.get(file) ?? {})
      .filter(value => typeof value === 'function').map(fn => [fn.name, false]));
    if (sites.length || functions.size) {
      result.set(pathToFileURL(full).href, { file, size: source.length, sites, functions, runs: 0 });
    }
  }
  return result;
}

function record(target, script) {
  target.runs++;
  for (const fn of script.functions) {
    if (target.functions.has(fn.functionName) && fn.ranges[0].count > 0) target.functions.set(fn.functionName, true);
  }
  const pending = target.sites.filter(site => !site.hit && !site.exempt);
  if (!pending.length) return;
  // V8 範圍是巢狀的，每個呼叫點要用最內層的範圍，才能分辨同一行的條件式。
  const ranges = script.functions.flatMap(fn => fn.ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const executed = new Uint8Array(target.size);
  for (const range of ranges) executed.fill(range.count > 0, range.startOffset, range.endOffset);
  for (const site of pending) if (executed[site.offset]) site.hit = true;
}

function verify(dir) {
  const tracked = targets();
  for (const file of fs.readdirSync(dir)) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const script of data.result) {
      const target = tracked.get(script.url);
      if (target) record(target, script);
    }
  }
  let passed = true;
  for (const { file, sites, functions, runs } of tracked.values()) {
    const missed = sites.filter(site => !site.hit && !site.exempt);
    const uncalled = [...functions].filter(([, hit]) => !hit);
    const required = sites.filter(site => !site.exempt).length;
    console.log(`${file}：診斷 ${required - missed.length}/${required}，共用函式 ${functions.size - uncalled.length}/${functions.size}，執行 ${runs} 次`);
    for (const site of missed) console.error(`  ${file}:${site.line} ${site.call.slice(0, 120)}`);
    for (const [name] of uncalled) console.error(`  ${file}：測試沒有呼叫 ${name}`);
    if (!runs || missed.length || uncalled.length) passed = false;
  }
  return passed;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-cov-'));
try {
  const result = spawnSync(process.execPath, ['--test'], {
    cwd: root, env: { ...process.env, NODE_V8_COVERAGE: dir }, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stdout + result.stderr);
    process.exitCode = 1;
  } else {
    console.log(result.stdout.split('\n').filter(line => /^# (tests|pass|fail|skipped) /.test(line)).join('\n'));
    if (!verify(dir)) process.exitCode = 1;
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
