/**
 * 讀劇本：story-to-script 的分幕劇本，與拆鏡專案的單集劇本檔（EPxx-script.md）。
 * 給 check_script.mjs 與 check_performance.mjs 共用。沒有外部相依，Node 16 以上即可。
 *
 * 分幕劇本：
 *   ## 第 1 集｜集名
 *   1-1　夜．內．地點
 *   △ 畫面
 *   **角色**（語氣）：台詞
 *   【字幕】【特寫】【卡點】…
 *
 * 單集劇本檔：
 *   # EP01　集名
 *   ## 第 1 場　地點　時段　內外
 *   △ 畫面
 *   角色（語氣）：台詞
 *   【字】…
 */

const EPISODE_RE = /^##\s*第\s*(\d+)\s*集\s*(?:[｜|]\s*(.*))?$/;
const LEGACY_EPISODE_RE = /^#\s*EP(\d+)\s*(.*)$/i;
const SCENE_RE = /^(\d+)-(\d+)[\s　]+(\S.*)$/;
const LEGACY_SCENE_RE = /^##\s*第\s*(\d+)\s*場[\s　]*(.*)$/;
const BOLD_LINE_RE = /^\*\*(.+?)\*\*\s*(（[^）]*）)?\s*[：:]\s*(.*)$/;
const PLAIN_LINE_RE = /^([^\s△【#>\-*|`][^：:（]{0,15}?)\s*(（[^）]*）)?\s*[：:]\s*(.+)$/;
const TAG_RE = /^【([^】]+)】\s*(.*)$/;

/** 比對用：去掉空白、標點、markdown 與括號，只留文字。兩邊用同一套才比得起來。 */
export function norm(s) {
  return String(s || '')
    .replace(/\*\*|`/g, '')
    .replace(/[\s　△【】「」『』“”"'‘’（）()《》〈〉\[\]，。！？、：；…—\-－.,!?:;·．・~～]/g, '');
}

/** 一段文字裡切出可以比對的小段：依句末標點、刪節號、破折號切開，太短的不算。 */
export function fragments(s, min = 2) {
  return String(s || '')
    .split(/[。！？；!?;]|……|…|——|—/)
    .map(norm)
    .filter((x) => x.length >= min);
}

/**
 * 解析一份劇本文字。
 * 回傳 { format: 'acts' | 'legacy' | 'unknown', episodes: [{ num, title, lineNo, scenes: [{ id, header, lineNo, lines: [...] }], preamble: [...] }] }
 * lines 的每一項：{ kind: 'action' | 'dialogue' | 'tag' | 'text', speaker, paren, text, tag, raw, lineNo }
 */
export function parseScript(text) {
  const rows = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
  const episodes = [];
  let format = 'unknown';
  let ep = null;
  let scene = null;
  const pushLine = (item) => {
    if (scene) scene.lines.push(item);
    else if (ep) ep.preamble.push(item);
  };
  rows.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = raw.trim();
    if (!line) return;
    let m;
    if ((m = EPISODE_RE.exec(line))) {
      format = 'acts';
      ep = { num: Number(m[1]), title: (m[2] || '').trim(), lineNo, scenes: [], preamble: [] };
      episodes.push(ep);
      scene = null;
      return;
    }
    if (format !== 'acts' && (m = LEGACY_EPISODE_RE.exec(line))) {
      format = 'legacy';
      ep = { num: Number(m[1]), title: (m[2] || '').trim(), lineNo, scenes: [], preamble: [] };
      episodes.push(ep);
      scene = null;
      return;
    }
    if (!ep) return;
    if (format === 'acts' && (m = SCENE_RE.exec(line))) {
      scene = { id: `${m[1]}-${m[2]}`, epNum: Number(m[1]), sceneNum: Number(m[2]), header: m[3].trim(), lineNo, lines: [] };
      ep.scenes.push(scene);
      return;
    }
    if (format === 'legacy' && (m = LEGACY_SCENE_RE.exec(line))) {
      scene = { id: m[1], epNum: ep.num, sceneNum: Number(m[1]), header: (m[2] || '').trim(), lineNo, lines: [] };
      ep.scenes.push(scene);
      return;
    }
    if (/^#{1,6}\s/.test(line) || /^---+$/.test(line)) { if (/^#{1,2}\s/.test(line)) scene = null; return; }
    if (line.startsWith('△')) return pushLine({ kind: 'action', text: line.replace(/^△\s*/, ''), raw: line, lineNo });
    if ((m = TAG_RE.exec(line))) return pushLine({ kind: 'tag', tag: m[1], text: m[2], raw: line, lineNo });
    if ((m = BOLD_LINE_RE.exec(line))) return pushLine({ kind: 'dialogue', speaker: m[1].trim(), paren: (m[2] || '').slice(1, -1), text: m[3], raw: line, lineNo });
    if (format === 'legacy' && scene && (m = PLAIN_LINE_RE.exec(line)) && !/^(人物|目的)$/.test(m[1].trim())) {
      return pushLine({ kind: 'dialogue', speaker: m[1].trim(), paren: (m[2] || '').slice(1, -1), text: m[3], raw: line, lineNo });
    }
    pushLine({ kind: 'text', text: line, raw: line, lineNo });
  });
  return { format, episodes };
}

/** 依場號找一場：分幕劇本用「1-3」，單集劇本檔用「2」。 */
export function findScene(parsed, id) {
  for (const ep of parsed.episodes) for (const s of ep.scenes) if (s.id === String(id)) return s;
  return null;
}

/** 一場戲的全文（比對引用用）。 */
export function sceneText(scene) {
  return scene ? scene.lines.map((l) => l.raw).join('\n') : '';
}

/** 印出檢查結果，回傳錯誤數。 */
export function report(title, items) {
  const n = (k) => items.filter((x) => x.level === k).length;
  console.log(`${title}\n檢查：錯誤 ${n('錯誤')}、警告 ${n('警告')}、提示 ${n('提示')}`);
  for (const k of ['錯誤', '警告', '提示']) for (const x of items.filter((y) => y.level === k)) console.log(`  [${k}] ${x.where ? `${x.where}：` : ''}${x.msg}`);
  return n('錯誤');
}
