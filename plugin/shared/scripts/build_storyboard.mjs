#!/usr/bin/env node
/**
 * build_storyboard.mjs
 *
 * 把「設定檔 (bible.json)」和「分鏡資料 (EPxx.json)」組合成：
 *   - settings.md           設定表（角色、場景、道具、風格、待確認事項）＋ 資產提示詞
 *   - assets.csv            母圖、場景定稿圖、道具圖、特效參考圖的提示詞
 *   - <集數>-storyboard.md  精簡表、導演表、每鏡可直接複製的提示詞、檢查結果
 *   - workbench.html         全劇工作台（分集目錄）；平面目錄匯出 <集數>-workbench.html
 *   - <集數>-shots.csv      同樣內容的試算表版本（含生成狀態與驗收欄，Excel 可直接開）
 *   - <集數>-animatic.csv   動態分鏡的時間線（首幀排上剪輯軟體用）
 *   - <集數>.srt            臨時字幕（台詞與旁白，配臨時配音用）
 *   - <集數>-assets.csv     這一集的機位裁圖與九宮格（分鏡檔有 setups 時）
 *   - series.md             分集表（輸入是大綱時，整季每一集演什麼）
 *
 * 用法：
 *   node build_storyboard.mjs --init <專案根目錄>               建立新專案的共用設定檔
 *   node build_storyboard.mjs <bible.json>                   只做設定表與資產提示詞
 *   node build_storyboard.mjs <bible.json> <EPxx.json>       另外做該集分鏡
 *   node build_storyboard.mjs <bible.json> <series.json>     另外做分集表 series.md
 *   node build_storyboard.mjs <bible.json> <EPxx-script.md>  只檢查分集劇本（台詞長度、說話者），不寫檔案
 *   可加 --out <資料夾>（預設是 bible.json 旁邊的 out/）
 *   加 --check-only 只印內容診斷，不建立資料夾或寫檔
 *
 * 重跑時：CSV 裡使用者手填的欄位（模型、seed、驗收結果…）、自己加的欄位與沒有欄名的欄按鏡號搬到新檔，
 * 同一個鏡號的好幾列都保留；內容有變才把舊檔備份到 out/backups/；已經不在分鏡裡的鏡頭，紀錄移到 <檔名>-removed.csv。
 * 檢查有任何「錯誤」時什麼檔案都不寫，只印檢查結果：out/ 裡原本的產出和 CSV 的手填紀錄都不動。
 * 分鏡檔的 episode 和檔名（或鏡號）的集數對不上也算錯誤，免得蓋掉別一集。
 *
 * 沒有外部相依，Node 16 以上即可。欄位定義見 shared/specifications/fields-bible.md（設定檔、分集表、分集劇本）與 shared/specifications/fields-shots.md（分鏡檔）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyBlockout } from './scene_blockout.mjs';
import { gridPrompt, sceneViewPrompt } from './scene_grid.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { changesVisibleHand, holderIds, physicalPromptKeys, resolvePhysicalContinuity, startProseSources, visiblePhysicalFacts } from './physical_continuity.mjs';
import { assetUsageIndex, selectReferences } from './reference_selection.mjs';
import { takeReviewError, eventText } from './take_review.mjs';
import {
  documentText, episodeDocuments, loadWorkbench, projectWorkbenchPath, readWorkbenchConfiguration, renderProjectWorkbench,
  renderWorkbench, workbenchData, workbenchManifest,
} from './project_workbench.mjs';
import layout from './project_layout.cjs';
import names from './episode_names.cjs';
import { parseAspect } from './aspect_ratio.mjs';
import { frameChecks, heightMeters, visibilityReview } from './camera_projection.mjs';
import { dialogueMismatch, episodeNumber, findEpisodeScene, measureSpeech, parseScript, speakerKey } from './script_parse.mjs';
import { concreteModel, productionModels, productionPreflight } from './production_preflight.mjs';
import { renderStoryboardFinal } from './export_storyboard_final.mjs';
import { connectStory } from './story_choices.mjs';
import { filmReview, filmMarkdown, travelIntervals } from './film_review.mjs';
import { actionDirection, directionMarkdown } from './action_direction.mjs';
import { reviewPoints, reviewDelivery, editorialHints, fullFigure } from './editorial_review.mjs';
import { sceneDirection, sceneMarkdown } from './scene_direction.mjs';
import { directorSupervision, directorMarkdown, creativeReview } from './director_supervision.mjs';

// ---------- 參數 ----------
function usage(code) {
  console.log(`用法：
  node build_storyboard.mjs --init <專案根目錄>   建立預設使用全能參考的 storyboard/shared/bible.json
  node production_preflight.mjs [--models-only] <bible.json> [EP01 EP02 …]   製作前核對模型，拆鏡前核對指定各集稿件
  node build_storyboard.mjs <bible.json> [<EPxx.json> | <series.json> | <EPxx-script.md>] [--out <資料夾>] [--production-plan <JSON 路徑>] [--workbench] [--defer-workbench] [--partial] [--check-only]

  只給 bible.json：產出 settings.md 與 assets.csv
  再給分鏡檔　　：另外產出 <集數>-storyboard.md、<集數>-shots.csv、<集數>-animatic.csv、<集數>.srt 與檢查結果
  再給分集表　　：另外產出 series.md 與檢查結果
  再給分集劇本　：估算已辨識的台詞，列出未計入的項目，不寫檔案
  --episode EP01：只估算指定集數，可用於包含多集的分幕劇本
  --check-only　 ：只印內容診斷，不建立資料夾或寫檔
  --merge-review ：只印全部切點和建議合併的 JSON，不改原清單
  --workbench　　：分集目錄更新 shared/out/workbench.html；平面目錄及指定 --out 時匯出單集工作台
  --workbench-only：只給 shared/bible.json，只重建全劇工作台
  --defer-workbench：批次建置時延後刷新全劇工作台，最後一集用 --workbench 一次刷新
  --partial　　 ：草稿寫入 out/drafts/<集數>/
  分集目錄使用 shared/bible.json 與 episodes/<集數>/source/<集數>.json。單集匯出和製作清單預設寫入該集 out/。
  檢查有「錯誤」時什麼檔案都不寫（上一版的產出和 CSV 手填紀錄不動），修好再跑`);
  process.exit(code);
}
const argv = process.argv.slice(2);
if (argv.includes('--init')) {
  if (argv[0] !== '--init' || argv.length !== 2 || !argv[1].trim() || argv[1].startsWith('-')) usage(2);
  const root = path.resolve(argv[1]);
  const storyboard = path.join(root, 'storyboard');
  const shared = path.join(storyboard, 'shared', 'bible.json');
  try {
    const existing = [shared, path.join(storyboard, 'bible.json'), path.join(root, 'bible.json')].find((file) => fs.existsSync(file));
    if (existing) {
      if (!fs.statSync(existing).isFile()) throw new Error(`設定檔路徑需指向檔案 ${existing}`);
      console.log(`沿用現有設定檔 ${existing}`);
    } else {
      fs.mkdirSync(path.dirname(shared), { recursive: true });
      const initial = { project: { video_mode: 't2v', director_plan: 'director-plan.md' }, characters: [], scenes: [], props: [] };
      fs.writeFileSync(shared, JSON.stringify(initial, null, 2) + '\n', { flag: 'wx' });
      console.log(`已建立全能參考專案設定 ${shared}`);
    }
  } catch (error) {
    if (error.code !== 'EEXIST' || !fs.statSync(shared, { throwIfNoEntry: false })?.isFile()) {
      console.error(`無法建立專案設定\n${error.message}`);
      process.exit(2);
    }
    console.log(`沿用現有設定檔 ${shared}`);
  }
  process.exit(0);
}
let outDir = null;
let planPath = null;
let partial = false;
let checkOnly = false;
let reviewMerges = false;
let workbench = false;
let workbenchOnly = false;
let deferWorkbench = false;
let workbenchLinkDir = null;
let estimateEpisode = null;
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (['--production-plan', '--out', '--episode', '--workbench-data'].includes(argv[i])) {
    const option = argv[i];
    const value = argv[++i];
    if (!value || !value.trim() || value.startsWith('--')) usage(2);
    if (option === '--production-plan') planPath = path.resolve(value);
    else if (option === '--workbench-data') { workbenchLinkDir = path.resolve(value); workbench = true; }
    else if (option === '--episode') {
      estimateEpisode = episodeNumber(value);
      if (estimateEpisode == null) usage(2);
    }
    else outDir = value;
  }
  else if (argv[i] === '--partial') partial = true;
  else if (argv[i] === '--check-only') checkOnly = true;
  else if (argv[i] === '--merge-review') { reviewMerges = true; checkOnly = true; }
  else if (argv[i] === '--workbench') workbench = true;
  else if (argv[i] === '--workbench-only') workbenchOnly = true;
  else if (argv[i] === '--defer-workbench') deferWorkbench = true;
  else if (argv[i] === '-h' || argv[i] === '--help') usage(0);
  else files.push(argv[i]);
}
if (files.length < 1 || files.length > 2) usage(2);
if (checkOnly && planPath) {
  console.error('--check-only 不能同時匯出 --production-plan。');
  process.exit(2);
}
const entryPoint = fileURLToPath(import.meta.url);
if (workbenchOnly) {
  if (files.length !== 1 || workbench || deferWorkbench || outDir || planPath || partial || checkOnly) usage(2);
  try {
    const result = renderProjectWorkbench({ bibleFile: files[0], cli: entryPoint,
      warn: (episode, message) => console.warn(`[${episode}] ${message}`) });
    await new Promise((resolve) => process.stdout.write(`已寫出：${result}\n`, resolve));
  } catch (e) {
    await new Promise((resolve) => process.stderr.write(`全劇工作台：${e.message}\n`, resolve));
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
if (workbenchLinkDir && (checkOnly || outDir || partial || planPath)) usage(2);

/**
 * 讀成文字。不是 UTF-8（記事本或 Excel 在中文 Windows 上另存的 Big5、GBK，或「Unicode」的 UTF-16），
 * 或裡面有亂碼字元 U+FFFD 時，回傳 problem 說明：亂碼會原樣進提示詞，要先另存成 UTF-8。
 */
function decodeFile(p) {
  const buf = fs.readFileSync(p);
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) {
    return { problem: '這個檔案是 UTF-16（記事本的「Unicode」），不是 UTF-8；用記事本或 VS Code 另存成「UTF-8」再跑一次' };
  }
  const text = new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
  const bad = text.split('\n').map((x, i) => (x.includes('\uFFFD') ? i + 1 : 0)).filter(Boolean);
  if (!bad.length) return { text };
  const at = `第 ${bad.slice(0, 5).join('、')}${bad.length > 5 ? '⋯' : ''} 行`;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { problem: `${at}有亂碼字元「\uFFFD」：檔案曾經用錯的編碼打開又存檔，那幾個字已經不見了；把它們改回正確的文字再跑一次` };
  } catch {
    // 不是 UTF-8：把讀不出來的那幾行用 Big5、GBK 解解看，常用字（的、，、。）比較多的那一種就是原本的編碼
    const rows = [];
    for (let i = 0, from = 0; i <= buf.length; i++) {
      if (i === buf.length || buf[i] === 0x0a) { rows.push(buf.subarray(from, i)); from = i + 1; }
    }
    const raw = Buffer.concat(bad.map((n) => rows[n - 1] || Buffer.alloc(0)));
    const score = (enc) => {
      try { return (new TextDecoder(enc).decode(raw).match(/[的是不了在有，。、「」：]/g) || []).length; } catch { return 0; }
    };
    const guess = [['big5', 'Big5（繁體中文 Windows 的預設）'], ['gbk', 'GBK（簡體中文 Windows 的預設）']].map(([e, n]) => [score(e), n]).sort((a, b) => b[0] - a[0]);
    const enc = guess[0][0] > guess[1][0] ? `，看起來是 ${guess[0][1]}` : '';
    return { problem: `不是 UTF-8 編碼（${at}讀出來是亂碼）${enc}；用記事本或 VS Code 另存成「UTF-8」再跑一次` };
  }
}
function readJson(p) {
  let d;
  try {
    d = decodeFile(p);
  } catch (e) {
    console.error(`讀不到檔案：${p}\n${e.message}`);
    process.exit(2);
  }
  if (d.problem) {
    console.error(`編碼不對：${p}\n${d.problem}`);
    process.exit(2);
  }
  try {
    return JSON.parse(d.text);
  } catch (e) {
    console.error(`讀不到檔案，或內容不是合法的 JSON：${p}\n${e.message}`);
    process.exit(2);
  }
}
function readText(p) {
  let d;
  try {
    d = decodeFile(p);
  } catch (e) {
    console.error(`讀不到檔案：${p}\n${e.message}`);
    process.exit(2);
  }
  if (d.problem) {
    console.error(`編碼不對：${p}\n${d.problem}`);
    process.exit(2);
  }
  return d.text;
}
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const bible = readJson(files[0]);
// 第二個檔案可以是分鏡檔（有 shots）、分集表（有 episodes）或分集劇本（.md）
const second = files[1] || null;
const scriptText = second && /\.(md|markdown|txt)$/i.test(second) ? readText(second) : null;
if (estimateEpisode != null && scriptText == null) usage(2);
const secondJson = second && scriptText == null ? readJson(second) : null;
// 參數順序反了，或第二個檔案其實是設定檔：照樣跑下去，設定表會變成「未命名專案」、assets.csv 的手填紀錄全被搬走
if (isObj(bible) && (bible.shots != null || bible.episodes != null) && bible.project == null && bible.characters == null) {
  console.error(`第一個檔案要是設定檔 bible.json，${files[0]} 看起來是${bible.shots != null ? '分鏡檔' : '分集表'}。照這個順序給：node build_storyboard.mjs <bible.json> <分鏡檔或分集表>`);
  process.exit(2);
}
if (second && scriptText == null) {
  if (!isObj(secondJson)) {
    console.error(`第二個檔案的最外層要是 { … } 物件：${second}`);
    process.exit(2);
  }
  if (secondJson.shots == null && secondJson.episodes == null && (secondJson.project != null || secondJson.characters != null)) {
    console.error(`第二個檔案 ${second} 看起來是設定檔，不是分鏡檔或分集表。只做設定表時只給 bible.json；做分鏡時照這個順序給：node build_storyboard.mjs <bible.json> <EPxx.json>`);
    process.exit(2);
  }
}
// episodes 寫成物件（以集數當鍵）也算分集表，下面的 normList 會報錯並照順序讀成清單
const series = isObj(secondJson) && secondJson.episodes != null && secondJson.shots == null ? secondJson : null;
const ep = secondJson && !series ? secondJson : null;
const assetUsage = isObj(ep?.asset_usage) ? ep.asset_usage : {};
const structured = ep ? layout.episodeLayout(second) : null;
const episodeLayout = structured && path.relative(structured.bible, files[0]) === '' ? structured : null;
const projectWorkbench = episodeLayout && !outDir && !workbenchLinkDir ? projectWorkbenchPath(files[0]) : null;
const workbenchOutputDir = workbenchLinkDir || (projectWorkbench && path.dirname(projectWorkbench));
if (reviewMerges && (partial || workbench || outDir || deferWorkbench || !Array.isArray(ep?.shots))) usage(2);
if (partial && (planPath || !Array.isArray(ep?.shots))) {
  console.error('--partial 只供尚未完成的分鏡草稿使用，不能同時匯出製作清單。');
  process.exit(2);
}
if (planPath && (!Array.isArray(ep?.shots) || !/\.json$/i.test(planPath))) {
  console.error('--production-plan 需要含 shots 的分鏡檔，並指定 .json 輸出路徑。');
  process.exit(2);
}
if (workbench && (partial || !Array.isArray(ep?.shots))) {
  console.error('--workbench 需使用完整分鏡檔，請去掉 --partial。');
  process.exit(2);
}
// 拆某一集時，bible.json 旁邊有分集表就讀進來，把這一集的鉤子、爽點、卡點列在分鏡表最上面
let seriesForEp = null;
let seriesReadError = '';
let seriesEncoding = '';
if (ep) {
  const sp = path.join(path.dirname(path.resolve(files[0])), 'series.json');
  if (fs.existsSync(sp)) {
    try {
      const d = decodeFile(sp);
      if (d.problem) seriesEncoding = d.problem;
      else seriesForEp = JSON.parse(d.text);
    } catch (e) { seriesReadError = e.message; }
  }
}
// 這一集的集數：沒填 episode 時先用檔名開頭的 EPxx（缺 episode 的錯誤在檢查分鏡時報）
const fileEpisode = ep && second ? names.parseEpisodeName(path.parse(second).name) : null;
const epFileId = fileEpisode?.id;
const epKey = ep ? String(ep.episode ?? '').trim() || epFileId : null;
const epPlan = ep && seriesForEp && Array.isArray(seriesForEp.episodes)
  ? seriesForEp.episodes.find((e) => e && e.episode === epKey) || null
  : null;
outDir = outDir || episodeLayout?.out || path.join(path.dirname(path.resolve(files[0])), 'out');
// 資料夾等檢查完、確定要寫檔時才建（見「有錯誤時不寫檔」）
if (!checkOnly && scriptText == null && fs.existsSync(outDir) && !fs.statSync(outDir).isDirectory()) {
  console.error(`--out 指到的是一個檔案，不是資料夾：${outDir}`);
  process.exit(2);
}

// ---------- 問題收集 ----------
const issues = []; // {level: '錯誤'|'警告'|'提示', where, msg}
const report = (level, where, msg) => {
  if (!issues.some((x) => x.level === level && x.where === where && x.msg === msg)) issues.push({ level, where, msg });
};
const err = (where, msg) => report('錯誤', where, msg);
const warn = (where, msg) => report('警告', where, msg);
const hint = (where, msg) => report('提示', where, msg);

// ---------- 結構：清單寫成物件、裡面混了 null 或文字時，先報錯再略過，腳本才不會整個當掉 ----------
if (!isObj(bible)) {
  console.error(`設定檔的最外層要是 { … } 物件：${files[0]}`);
  process.exit(2);
}
/** owner[key] 應該是物件的清單。idKey 是每一筆的編號欄位（角色、場景是 id，cast 是 char）。 */
function normList(owner, key, where, idKey = 'id') {
  if (!isObj(owner) || owner[key] == null) return;
  let v = owner[key];
  if (!Array.isArray(v)) {
    if (isObj(v) && idKey in v) {
      err(where, `${key} 要寫成清單 [ { … } ]，目前是一個物件；這次當成只有一筆`);
      v = [v];
    } else if (isObj(v) && Object.values(v).length && Object.values(v).every(isObj)) {
      err(where, `${key} 要寫成清單 [ { … }, { … } ]，目前是以編號當鍵的物件；這次照順序讀成清單`);
      v = Object.entries(v).map(([k, x]) => (x[idKey] == null ? { [idKey]: k, ...x } : x));
    } else {
      err(where, `${key} 要寫成清單 [ { … } ]；目前的寫法讀不懂，這次略過`);
      v = [];
    }
  }
  const bad = v.filter((x) => !isObj(x)).length;
  if (bad) err(where, `${key} 裡有 ${bad} 筆不是 { … } 的資料（空值或文字），這次略過`);
  owner[key] = v.filter(isObj);
}
for (const k of ['characters', 'scenes', 'props', 'effects']) normList(bible, k, '設定檔');
for (const c of bible.characters || []) normList(c, 'variants', c.id || '角色');
if (isObj(secondJson) && !series) {
  for (const k of ['shots', 'plan', 'setups']) normList(secondJson, k, '分鏡檔');
  for (const s of secondJson.shots || []) normList(s, 'cast', s.id || '鏡頭', 'char');
}
if (series) {
  normList(series, 'episodes', '分集表', 'episode');
  normList(series, 'acts', '分集表');
}

// ---------- 專案參數 ----------
const P = { ...(isObj(bible.project) ? bible.project : {}) };
const profile = ep?.tool_profile;
const usesSharedSettings = !!episodeLayout && profile === undefined;
const sharedTablesReady = usesSharedSettings && ['settings.md','assets.csv'].every(file=>{
  const info=fs.statSync(path.join(episodeLayout.sharedOut,file),{throwIfNoEntry:false});
  return info?.isFile() && info.size>0;
});
if (usesSharedSettings && !sharedTablesReady && !workbenchLinkDir && (reviewMerges || workbench || deferWorkbench))
  hint('共用匯出', '共用設定表或資產表尚未備妥，分鏡暫連到 bible.json。先單獨建置共用設定，再重建本集和工作台，核對兩份連結。');
if (profile !== undefined) {
  const toolFields = [
    'image_tool', 'video_tool', 'prompt_langs', 'video_mode', 'audio_plan', 'speech_lang',
    'use_last_frame', 'clip_range', 'clip_lengths', 'merge_clip_range', 'merge_clip_lengths', 'tool_limits', 'prompt_limits',
    'ref_mode', 'ref_syntax', 'video_ref_mode', 'video_ref_syntax', 'ref_max', 'video_ref_max',
    'video_ref_video_syntax', 'video_ref_audio_syntax', 'video_ref_video_max', 'video_ref_audio_max',
    'image_suffix', 'asset_suffix', 'video_suffix', 'audio_suffix', 'negative_global',
    'negative_video', 'consistency_line',
  ];
  if (!isObj(profile) || Object.keys(profile).some((key) => !toolFields.includes(key))) {
    console.error('tool_profile 必須是只含工具欄位的物件；見 fields-shots.md。這次未更新產出。');
    process.exit(2);
  }
  for (const key of toolFields) delete P[key];
  Object.assign(P, profile);
}
// The workbench reader and script-duration estimator can open existing production records independently.
// A current project rechecks its production sources on every build, including draft and check-only runs.
if (!workbenchLinkDir && scriptText == null && (!ep || (epKey && !/[\\/:*?"<>|\u0000-\u001f]/u.test(epKey) && !/^\.+$/u.test(epKey)))) {
  const intake = productionPreflight({ bibleFile: files[0], bible, episode: epKey, episodeFile: second,
    episodeData: ep, outDir, allowHistoricalExport: true });
  for (const problem of intake.errors) err('製作前置' + (epKey ? ' ' + epKey : ''), problem);
}
/** 打錯的值最接近哪一個認得的值（差一兩個字的才算）。 */
function closest(v, list) {
  const a = [...String(v)];
  let best = null;
  let bestD = Infinity;
  for (const w of list) {
    const b = [...w];
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (d[a.length][b.length] < bestD) { bestD = d[a.length][b.length]; best = w; }
  }
  return bestD <= 2 ? best : null;
}
// 這幾個參數打錯時會被默默當成預設值（原生音訊整個關掉、文生影片變成圖生影片），所以要說出來。
// 常見的簡體與別名直接認，並提示改成正式的寫法。
const AUDIO_PLANS = ['旁白', '後配口型', '原生音效', '原生音訊', '配樂'];
const AUDIO_ALIASES = { 原生音频: '原生音訊', 原生音頻: '原生音訊', 后配口型: '後配口型', 後期配音: '後配口型', 后期配音: '後配口型', 配乐: '配樂', 原生音效後配台詞: '原生音效', 原生音效后配台词: '原生音效' };
if (P.audio_plan != null && !AUDIO_PLANS.includes(String(P.audio_plan).trim())) {
  const raw = String(P.audio_plan).trim();
  const fix = AUDIO_ALIASES[raw];
  if (fix) {
    hint('project.audio_plan', `audio_plan「${raw}」當成「${fix}」；請改成「${fix}」`);
    P.audio_plan = fix;
  } else {
    const near = closest(raw, AUDIO_PLANS);
    warn('project.audio_plan', `audio_plan「${raw}」不是 ${AUDIO_PLANS.join('、')} 其中一個${near ? `（是不是「${near}」？）` : ''}；腳本不認得它，原生音訊的台詞與聲音、後配口型的檢查都不會套用`);
  }
} else if (P.audio_plan != null) {
  P.audio_plan = String(P.audio_plan).trim();
}
// 三種影片輸入：i2v 吃首幀圖；t2v 吃文字加參考素材（參考生影片，R2V）；text 只吃文字，不掛任何圖
const VIDEO_MODES = {
  i2v: 'i2v', t2v: 't2v', text: 'text', 圖生影片: 'i2v', 文生影片: 't2v', 'image-to-video': 'i2v', 'text-to-video': 't2v',
  r2v: 't2v', 參考生影片: 't2v', 全能參考: 't2v', 全能参考: 't2v', 'reference-to-video': 't2v', 純文字: 'text', 純文生影片: 'text', 'text-only': 'text',
};
// --init 會寫入新專案的模式。舊設定檔與工具快照省略此欄時沿用當時的圖生影片。
let MODE = 'i2v';
// 純文字：影片提示詞照 t2v 寫完整，但不掛參考圖、不標圖號
let TEXT_ONLY = false;
if (P.video_mode != null) {
  const raw = String(P.video_mode).trim();
  const m = VIDEO_MODES[raw.toLowerCase()] || VIDEO_MODES[raw];
  if (m) [MODE, TEXT_ONLY] = m === 'text' ? ['t2v', true] : [m, false];
  else warn('project.video_mode', `video_mode「${raw}」請填 i2v（圖生影片）、t2v（文字＋參考素材）或 text（純文字）；這次當成 i2v`);
  if (m && m !== raw) hint('project.video_mode', `video_mode「${raw}」當成「${m}」；請改成「${m}」`);
}
// 提示詞語言：["zh"]、["en"] 或 ["zh", "en"]。寫成字串或用了 zh-TW、English 這類寫法也照讀
const LANG_ALIASES = [[/^(zh|zh[-_].+|cn|chinese|中文|繁體中文|簡體中文)$/i, 'zh'], [/^(en|en[-_].+|english|英文)$/i, 'en']];
let langs = [];
if (P.prompt_langs != null) {
  const rawList = Array.isArray(P.prompt_langs) ? P.prompt_langs : String(P.prompt_langs).split(/[\s,，、]+/).filter(Boolean);
  if (!Array.isArray(P.prompt_langs)) hint('project.prompt_langs', `prompt_langs 要寫成清單，例如 ["zh"] 或 ["zh", "en"]；這次照「${P.prompt_langs}」讀`);
  const unknown = [];
  for (const x of rawList) {
    const hit = LANG_ALIASES.find(([re]) => re.test(String(x).trim()));
    if (!hit) unknown.push(x);
    else if (!langs.includes(hit[1])) langs.push(hit[1]);
    if (hit && String(x).trim() !== hit[1]) hint('project.prompt_langs', `prompt_langs 的「${x}」當成「${hit[1]}」；請改成「${hit[1]}」`);
  }
  if (unknown.length) warn('project.prompt_langs', `prompt_langs 只認得 zh 與 en，「${unknown.join('、')}」這次略過`);
}
if (!langs.length) langs = ['zh'];
// 文字生影片（全能參考）沒有首幀圖可以接，也就沒有尾幀：use_last_frame 不管填什麼都不用，end 寫進影片提示詞
const USE_LAST = P.use_last_frame !== false && MODE !== 't2v';
const NATIVE_AUDIO = P.audio_plan === '原生音訊';
// 原生音效：環境音與音效由影片工具一起生成，台詞之後另外配、另外對口型（短劇常見的做法）
const NATIVE_SFX = P.audio_plan === '原生音效';
const NATIVE_SOUND = NATIVE_AUDIO || NATIVE_SFX; // 影片工具會生成聲音：環境聲與 sound 寫進影片提示詞
const DUB_LIPS = P.audio_plan === '後配口型' || NATIVE_SFX; // 台詞之後另外配音、另外對口型
// 工具可生成的秒數是連續範圍時用 clip_range: [最短, 最長]；是固定幾種時用 clip_lengths
const CLIPS = (Array.isArray(P.clip_lengths) ? P.clip_lengths : []).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
const RANGE = Array.isArray(P.clip_range) && P.clip_range.length === 2 && P.clip_range.every((n) => Number(n) > 0)
  ? P.clip_range.map(Number).sort((a, b) => a - b)
  : null;
const HAS_CLIP = CLIPS.length > 0 || !!RANGE;
const MAX_CLIP = RANGE ? RANGE[1] : CLIPS[CLIPS.length - 1];
const customMergeClips = P.merge_clip_range != null || P.merge_clip_lengths != null;
const positiveSeconds = (n) => Number.isFinite(n) && n > 0;
const mergeRange = customMergeClips ? P.merge_clip_range ?? null : RANGE;
const mergeLengths = customMergeClips ? P.merge_clip_lengths ?? [] : CLIPS;
const validMergeClips = !customMergeClips || (mergeRange != null
  ? P.merge_clip_lengths == null && Array.isArray(mergeRange) && mergeRange.length === 2 &&
    mergeRange.every(positiveSeconds) && mergeRange[0] <= mergeRange[1]
  : Array.isArray(mergeLengths) && mergeLengths.length > 0 && mergeLengths.every(positiveSeconds));
if (!validMergeClips) err('project.merge_clip_range / merge_clip_lengths', '合併秒數只能選一種：由小到大的正數範圍 [最短, 最長]，或非空的正數檔位清單');
const orderedMergeLengths = customMergeClips && validMergeClips ? [...mergeLengths].sort((a, b) => a - b) : mergeLengths;
const LIMITS = P.prompt_limits || {}; // {"image": {"zh": 300, "en": 600}, "video": {...}}；zh 算字數，en 算詞數
const TRIM = 1; // 有可裁餘量時，預留一秒剪接空間
const RATE = Number(P.speech_rate) > 0 ? Number(P.speech_rate) : 4.5; // 中文每秒字數
// 參考圖怎麼寫進提示詞（ref_mode）：
// - 混合（預設）：外貌照文字完整寫，再在每個人、背景、道具後面標上「（參照圖1）」。掛了圖，工具知道哪張是誰；沒掛圖，文字也完整
// - 參考圖：外貌改成「圖1中的…」，長相交給參考圖；一定要照順序上傳，否則提示詞不完整
// - 文字：只寫文字、不標編號，給不能在提示詞裡用編號指稱參考圖的工具（Midjourney）
const REF_MODES = ['混合', '參考圖', '文字'];
const RM = REF_MODES.includes(P.ref_mode) ? P.ref_mode : '混合';
// 影片提示詞給影片工具，指稱的寫法可以和圖像工具不同（Seedream 的「图1」、Seedance 全能參考的「@图片1」）：
// video_ref_mode、video_ref_syntax，沒填就和 ref_mode、ref_syntax 一樣。文字生影片、逐鏡明填的 video_inputs.references
// 與合併段會用到；圖生影片的專用首尾幀不編號。
const VRM = REF_MODES.includes(P.video_ref_mode) ? P.video_ref_mode : RM;
const VIDEO_SYNTAX = P.video_ref_syntax != null ? P.video_ref_syntax : P.ref_syntax;
// 影片提示詞會指稱參考圖：文字生影片、合併段，或有鏡頭明填加掛的影片參考
const VIDEO_REFS_USED = (MODE === 't2v' && !TEXT_ONLY) || !!ep?.merges?.length || (Array.isArray(ep?.shots) ? ep.shots : []).some((s) =>
  s?.video_inputs?.mode === 'reference' || s?.video_inputs?.references?.length || s?.keyframes?.length);
// 正在寫的提示詞用哪一種指稱：平常是圖像工具的，寫文字生影片的影片提示詞時換成影片工具的（asVideoRefs）
let REF_MODE = RM === '參考圖';
let REF_NUM = RM !== '文字'; // 提示詞裡有編號：參考圖要照分鏡表列的順序上傳
let REF_SYNTAX = P.ref_syntax;
// 產生 referenceTemplates 時，refToken 改寫成 {{ref:N}}（見 templated）
const REF_MARK = '{{ref:{n}}}';
let MARK_REFS = false;
// 分鏡表與表格的參考圖清單要不要編號：首幀或影片其中一種提示詞有編號就要
const LIST_NUM = RM !== '文字' || (VIDEO_REFS_USED && VRM !== '文字');
function asVideoRefs(fn) {
  const keep = [REF_MODE, REF_NUM, REF_SYNTAX];
  [REF_MODE, REF_NUM, REF_SYNTAX] = [VRM === '參考圖', VRM !== '文字', VIDEO_SYNTAX];
  try { return fn(); } finally { [REF_MODE, REF_NUM, REF_SYNTAX] = keep; }
}
const REF_MAX = Number.isInteger(Number(P.ref_max)) && Number(P.ref_max) > 0 ? Number(P.ref_max) : 0;
const VIDEO_REF_FIELD = P.video_ref_max == null ? 'ref_max' : 'video_ref_max';
// 舊檔 0 表示尚未設定上限。只有新版的影片專用欄明填 0 才表示這個模式不能加掛參考圖。
const VIDEO_REF_MAX = P.video_ref_max == null ? REF_MAX || null : P.video_ref_max;
if (P.video_ref_max != null && (!Number.isSafeInteger(VIDEO_REF_MAX) || VIDEO_REF_MAX < 0)) {
  err('project.video_ref_max', 'video_ref_max 請填非負整數；0 表示不能加掛影片參考圖，省略時沿用 ref_max');
}
// 參考素材分三種：圖、影片、聲音。影片工具多半各自編號（@图片1、@视频1、@音频1），上限也分開算。
// asset 指的是製作清單裡的圖；file 依副檔名判斷種類
const MEDIA_EXT = { image: /\.(?:png|jpe?g|webp)$/i, video: /\.(?:mp4|mov|webm)$/i, audio: /\.(?:mp3|wav|m4a|aac|flac|ogg)$/i };
const MEDIA_NAME = { image: '圖', video: '影片', audio: '聲音' };
const MEDIA_FILES = 'PNG/JPEG/WebP 圖、MP4/MOV/WebM 影片或 MP3/WAV/M4A/AAC/FLAC/OGG 聲音';
/** 參考素材的種類；file 的副檔名認不得時回傳 null。 */
function mediaOf(ref) {
  if (typeof ref?.file !== 'string') return 'image';
  return Object.keys(MEDIA_EXT).find((k) => MEDIA_EXT[k].test(ref.file.trim())) || null;
}
/** 參考素材的來源名稱：資產全名，或檔名。 */
const refSource = (r) => r?.keyframe || (typeof r?.asset === 'string' && r.asset.trim() ? r.asset.trim() : path.win32.basename(String(r?.file ?? '').trim()));
const VIDEO_KIND_FIELD = { video: 'video_ref_video_max', audio: 'video_ref_audio_max' };
const VIDEO_KIND_MAX = { video: P.video_ref_video_max, audio: P.video_ref_audio_max };
for (const [kind, field] of Object.entries(VIDEO_KIND_FIELD)) {
  const max = VIDEO_KIND_MAX[kind];
  if (max != null && (!Number.isSafeInteger(max) || max < 0)) err('project.' + field, field + ' 請填非負整數；0 表示這種素材不能加掛，省略時不檢查張數');
}
/** 各種素材在提示詞裡的寫法：圖照 video_ref_syntax，影片與聲音各有自己的欄位，沒填用「影片1」「音訊1」。 */
function kindToken(kind, n, l) {
  const own = { image: VIDEO_SYNTAX, video: P.video_ref_video_syntax, audio: P.video_ref_audio_syntax }[kind];
  const pat = pick(own, l) || (kind === 'image' ? T[l].refDefault : kind === 'video' ? T[l].videoRefDefault : T[l].audioRefDefault);
  return pat.includes('{n}') ? pat.replace(/\{n\}/g, String(n)) : `${pat}${n}`;
}
/**
 * 清單裡第 k 個參考素材（0 起算）在提示詞裡的稱呼：每種素材各自從 1 數起。
 * 製作清單的模板一律用整份清單的序號 {{ref:k+1}}，執行器照 inputs 的順序綁定。
 */
function mediaToken(list, k, l) {
  if (MARK_REFS) return REF_MARK.replace('{n}', String(k + 1));
  const kind = mediaOf(list[k]) || 'image';
  return kindToken(kind, list.slice(0, k + 1).filter((r) => (mediaOf(r) || 'image') === kind).length, l);
}
/** 一份參考清單的張數有沒有超過各種素材的上限：圖照 video_ref_max（或 ref_max），影片與聲音照各自的欄位。 */
function mediaOverLimit(list) {
  const out = [];
  for (const kind of Object.keys(MEDIA_EXT)) {
    const n = list.filter((r) => (mediaOf(r) || 'image') === kind).length;
    const max = kind === 'image' ? VIDEO_REF_MAX : VIDEO_KIND_MAX[kind];
    const field = kind === 'image' ? VIDEO_REF_FIELD : VIDEO_KIND_FIELD[kind];
    if (n && Number.isSafeInteger(max) && n > max) out.push({ kind, n, max, field });
  }
  return out;
}
// 寫在提示詞最後的工具參數：Midjourney 的畫幅、版本、負面詞都寫在提示詞裡（--ar 9:16 --no text）
/**
 * {ar} 代入的畫幅。Midjourney 的 --ar 只收整數（官方文件：用 139:100，不要寫 1.39:1），
 * 所以 2.39:1 這種小數比例換成整數比例 239:100；給人看的畫幅照原樣寫。
 */
const intRatio = ar => parseAspect(ar)?.integerRatio ?? String(ar).trim();
const AR_PARAM = intRatio(P.aspect || '16:9');
// 填 false 等於沒填：false 這個字不進提示詞
const sfxText = (v) => (v == null || v === false ? '' : String(v).trim());
const IMAGE_SUFFIX = sfxText(P.image_suffix).replace(/\{ar\}/g, AR_PARAM); // 待生成的幀圖與本集九宮格；{ar} 換成影片畫幅
const ASSET_SUFFIX = sfxText(P.asset_suffix); // 角色設定圖、場景定稿圖、道具圖等資產
const withSuffix = (p, sfx) => (sfx && p ? `${p.trim()} ${sfx}` : p);
// 會自己把一段影片切成好幾個鏡頭的工具（可靈的多鏡頭、Gemini Omni）：沒填 video_suffix 時預設寫「單一連續鏡頭」
const AUTO_CUT = /可靈|可灵|kling|keling|omni/i.test(String(P.video_tool || ''));
const ONE_TAKE = { zh: '單一連續鏡頭，中間不切換鏡頭', en: 'a single continuous shot with no scene cuts' };
const VIDEO_SUFFIX = P.video_suffix ?? (AUTO_CUT ? ONE_TAKE : '');
// 工具會生成聲音時，沒填 audio_suffix 就預設擋掉字幕與配樂：配樂一鏡各生一段接不起來，剪接時再統一鋪
const AUDIO_SUFFIX = P.audio_suffix ?? (NATIVE_SOUND ? { zh: '不要字幕，不要背景音樂', en: 'no subtitles, no background music' } : '');
// 工具限制：使用者定了圖像或影片工具之後才填，只檢查那個工具確定做不好的事。沒填＝不套用任何工具限制，
// 提示詞照故事需要寫完整（快速的動作、畫面裡的字、複雜的運鏡、負面詞都不擋）
const TL = P.tool_limits && typeof P.tool_limits === 'object' && !Array.isArray(P.tool_limits) ? P.tool_limits : {};
// Unknown capability can be simulated for a paper plan only.
const PLAN_MERGES = TL.multi_shot_reference === 'plan';
const mergeAssumption = PLAN_MERGES ? {videoRefMax:VIDEO_REF_MAX} : undefined;
const TOOL_SET = !!(String(P.image_tool || '').trim() || String(P.video_tool || '').trim());
const NO_TEXT = TL.text === false; // 工具寫不好畫面裡的字
const NO_FAST = TL.fast_motion === false; // 工具做不好快速、劇烈的動作
const NO_COMPLEX_CAM = TL.complex_camera === false; // 工具做不穩甩鏡、環繞、滑動變焦
const NO_NEGATIVE = TL.negative === false; // 工具沒有負面詞欄位
const TL_KEYS = { text: '畫面文字', fast_motion: '快速動作', complex_camera: '複雜運鏡', negative: '負面詞欄位', multi_shot_reference: '參考圖多鏡頭生成' };
// 形式與媒材：形式決定節奏與聲音的預設，媒材決定資產圖是插畫設定圖還是真人定妝照
const FORMATS = ['漫劇', '短劇', '動畫', '真人劇', '影片'];
const FORMAT = P.format === '正式動畫' ? '動畫' : String(P.format || '').trim(); // 舊檔的「正式動畫」照收
const MEDIUMS = ['真人寫實', '2D 動畫', '3D 動畫', '漫畫'];
const PHOTO = String(P.medium || '').trim() === '真人寫實';
// 單集長度 [最短, 最長]（秒）：使用者或大綱指定了才有。不填就是一章一集、不設上限
const EP_LEN = Array.isArray(P.episode_length) && P.episode_length.length === 2 && P.episode_length.every((n) => Number(n) > 0)
  ? P.episode_length.map(Number).sort((a, b) => a - b)
  : null;
if (P.episode_length != null && !EP_LEN) {
  hint('project.episode_length', '要寫成 [最短, 最長] 的秒數，例如 [60, 90]；目前的寫法腳本讀不懂，不會檢查單集長度');
}
const SHORT_EP = !!EP_LEN && EP_LEN[1] <= 120; // 兩分鐘以內的短集不用標建議切點
if (P.ref_mode != null && !REF_MODES.includes(P.ref_mode)) {
  hint('project.ref_mode', `ref_mode 請填「混合」「參考圖」或「文字」；目前的「${P.ref_mode}」當成「混合」處理`);
}
if (P.video_ref_mode != null && !REF_MODES.includes(P.video_ref_mode)) {
  hint('project.video_ref_mode', `video_ref_mode 請填「混合」「參考圖」或「文字」；目前的「${P.video_ref_mode}」當成和 ref_mode 一樣（${RM}）`);
}
if (!VIDEO_REFS_USED && (P.video_ref_mode != null || P.video_ref_syntax != null)) {
  hint('project', 'video_ref_mode、video_ref_syntax 只給會指稱參考圖的影片提示詞用（文字生影片、合併段、逐鏡明填的 video_inputs.references）；本集的影片只吃專用首尾幀，這兩欄用不到');
}
// 加掛了參考影片或聲音、卻沒填它們的寫法：提示詞只能寫「影片1」「音訊1」，工具多半認不得
if (VRM !== '文字') {
  const rawRefs = [
    ...(Array.isArray(ep?.shots) ? ep.shots : []).flatMap((s) => (Array.isArray(s?.video_inputs?.references) ? s.video_inputs.references : [])),
    ...(Array.isArray(ep?.merges) ? ep.merges : []).flatMap((g) => (Array.isArray(g?.references) ? g.references : [])),
  ].filter(isObj);
  for (const [kind, field, set, said, eg] of [['video', 'video_ref_video_syntax', P.video_ref_video_syntax, '影片1／video 1', '@视频{n}、@Video{n}'],
    ['audio', 'video_ref_audio_syntax', P.video_ref_audio_syntax, '音訊1／audio 1', '@音频{n}']]) {
    if (set == null && rawRefs.some((r) => mediaOf(r) === kind)) {
      hint('project.' + field, `加掛了參考${MEDIA_NAME[kind]}，但沒填 ${field}，提示詞寫成「${said}」；照影片工具的寫法填（例如 ${eg}），第一次用先確認工具認得`);
    }
  }
}
if (P.ref_max != null && !REF_MAX) hint('project.ref_max', 'ref_max 要是大於 0 的整數（工具一次最多能掛幾張參考圖）；目前不檢查張數');
if (seriesReadError) hint('series.json', `bible.json 旁邊的 series.json 不是合法的 JSON，分鏡表不會列出這一集的鉤子與卡點：${seriesReadError}`);
if (seriesEncoding) hint('series.json', `bible.json 旁邊的 series.json ${seriesEncoding}；這次分鏡表不會列出這一集的鉤子與卡點`);
if (FORMAT && !FORMATS.includes(FORMAT)) hint('project.format', `format 請填 ${FORMATS.join('、')} 其中一個；目前的「${P.format}」只顯示在設定表，不影響其他檢查`);
if (P.medium && !MEDIUMS.includes(String(P.medium).trim())) {
  hint('project.medium', `medium 請填 ${MEDIUMS.join('、')} 其中一個；目前的「${P.medium}」當成非寫實處理（資產圖用插畫式的設定圖，不是真人定妝照）`);
}
if (P.tool_limits != null && P.tool_limits !== TL) hint('project.tool_limits', 'tool_limits 要寫成物件，例如 {"text": false}；目前的寫法腳本讀不懂，不套用任何工具限制');
for (const k of Object.keys(TL)) {
  if (!TL_KEYS[k]) hint('project.tool_limits', `tool_limits 不認得「${k}」；認得的是 ${Object.keys(TL_KEYS).join('、')}`);
  else if (TL[k] !== false && TL[k] !== true && !(k==='multi_shot_reference' && PLAN_MERGES)) hint('project.tool_limits', `tool_limits.${k} 要填 true（做得到）或 false（做不好）`);
}
if (PLAN_MERGES) hint('project.tool_limits', '多鏡試排，圖數與切鏡能力未核實。保留逐鏡備案。');
if (Object.keys(TL).length && !TOOL_SET) hint('project.tool_limits', '還沒填 image_tool 或 video_tool，卻填了 tool_limits；工具限制是照選定的工具填的，工具還沒定就拿掉');
if (TOOL_SET && P.tool_limits == null) {
  hint('project.tool_limits', '工具定了，還沒填 tool_limits：腳本不會檢查這個工具做不好的事（畫面文字、快速動作、複雜運鏡、負面詞）。照 shared/specifications/tool-capabilities.md 填；查不到的項目先不填，生成一兩鏡測過再決定');
}
if (String(P.video_tool || '').trim() && !(Array.isArray(P.clip_lengths) || Array.isArray(P.clip_range))) {
  hint('project.clip_range', '影片工具定了，還沒填單次可生成的秒數（clip_range 或 clip_lengths）；不填就不會檢查鏡頭會不會太長，也算不出建議生成秒數');
}

// ---------- 文字工具 ----------
/** 有圖號時在素材名稱前標上圖號：「圖1（C01-a 的角色設定圖）」；沒有圖號照原名。 */
const citeRef = (tok, phrase, l) => (tok ? (l === 'en' ? `${tok} (${phrase})` : `${tok}（${phrase}）`) : phrase);
const T = {
  zh: {
    name: '中文',
    sep: '，',
    stop: '。',
    cam: (c) => (/^鏡頭/.test(c) ? c : `鏡頭${c}`),
    // 雙引號圈出實際要生成的台詞。聲線放在段末的聲音說明。
    says: (who, text, lang, tone) => `${who}${lang ? `用${lang}` : ''}${tone ? `開口，${tone}` : '說'}：“${text}”`,
    continues: (who, text, lead) => `${lead || `${who}說：`}“${text}”`,
    voiceNote: (who, voice) => `${who}的聲線是${voice}`,
    sound: (s) => `聲音：${s}`,
    lastFrame: (end, cam) =>
      `以這一鏡的首幀圖為底圖做圖像編輯，沒有提到的部分保持不變。結束時的畫面：${end}${cam ? `。構圖依運鏡調整（${cam}）` : ''}`,
    // 運鏡改變取景時，圖像編輯會保持原本的畫布：推近要先裁切，拉遠與搖移要先擴圖
    lastFrameCrop: (end, cam) =>
      `以這一鏡的首幀圖為底圖：先照「${cam}」之後的取景裁切放大，保留原圖的細節，不要重新構圖；再做圖像編輯，沒有提到的部分保持不變。結束時的畫面：${end}`,
    lastFrameWiden: (end, cam) =>
      `以這一鏡的首幀圖為底圖：先向四周擴圖，延伸出「${cam}」之後才看得到的畫面，原本的畫面內容與位置保持不變；再做圖像編輯，沒有提到的部分保持不變。結束時的畫面：${end}`,
    lastFrameShift: (end, cam, dir) =>
      `以這一鏡的首幀圖為底圖：先向${{ 左: '左側', 右: '右側', 上: '上方', 下: '下方' }[dir]}擴圖，延伸出「${cam}」之後看到的畫面，再把取景移過去、裁成和首幀一樣的大小；接著做圖像編輯，沒有提到的部分保持不變。結束時的畫面：${end}`,
    noEnd: (cam) => `不出尾幀：「${cam}」會改變透視，圖像編輯做不出結束的畫面。只用首幀生成，結束的樣子已經寫進影片提示詞`,
    endsWith: (end) => `結束時：${end}`,
    // 沒有原生音訊時，不讓工具自己開口：後配口型的口型之後另外做，旁白與畫外音的鏡頭畫面裡的人不說話
    lipsDub: (who) => `${who}的嘴唇保持閉合、嘴不動（口型之後另外做）`,
    lipsShut: (n) => (n > 1 ? '畫面裡的人嘴唇自然閉合，沒有人說話' : '人物嘴唇自然閉合，沒有說話'),
    // 原生音訊：工具連人聲一起生成，畫面裡沒說這句話的人要寫明不開口，否則它會自己編台詞或讓每個人都動嘴
    quiet: (n) => (n > 1 ? '畫面裡的人都沒有說話' : '畫面裡的人沒有說話'),
    quietOthers: (who) => `除了${who}，畫面裡的其他人沒有說話`,
    // 背景有臨時演員（extras）時只點名入鏡的角色：賓客、路人可以有交談聲
    quietNamed: (who) => (who.length > 1 ? `${who.slice(0, -1).join('、')}和${who[who.length - 1]}都沒有說話` : `${who[0]}沒有說話`),
    // 影片提示詞：表情延續、特效的光跟著動、一致性提醒、原生音效不要人聲
    faceHold: (who, face) => `${who}的表情維持首幀的樣子：${face}`,
    fxGlow: '照在周圍的光也跟著明暗晃動',
    // 入鏡的是什麼（keepKind）：人（true 也算）、只有手、只有其他身體局部、沒有人
    keep: (what) => what === 'sleeves' ? '衣袖與背景沿用首幀' :
      `除了上面寫到的變化，${{ hands: '手的形狀、衣袖與畫面裡的其他東西', part: '入鏡的身體局部、衣著與畫面裡的其他東西' }[what] || (what ? '人物的長相、服裝與背景' : '畫面裡的東西與背景')}都和首幀一致`,
    noVoice: '沒有人聲對白',
    reuse: (id) => `沿用 ${id} 的最後一幀當首幀，不另外生成。`,
    sheet: (pose) => `角色設定圖，同一角色的${pose}，純淺灰背景，均勻柔光`,
    face: '同一角色的頭部特寫，正面與四分之三側面並排，表情平靜，純淺灰背景，均勻柔光',
    group: (n, pose) => `群體角色設定圖，${n} 個人一組，${pose || `${n} 人並排站立的正面全身圖，另附其中一人的側面與背面全身圖，自然站姿，表情平靜`}，純淺灰背景，均勻柔光`,
    // 道具的狀態：只改狀態寫到的部位。diff 是看得出來時改了哪一段（「沒有拆開」→「封口翻起」）
    propEdit: (baseId, change, diff, tok) => `以 ${citeRef(tok, `${baseId} 的道具圖`, 'zh')}為底圖做圖像編輯，${diff ? `只把「${diff[0]}」改成「${diff[1]}」` : '只改下面這句寫到的部位'}，其他部分（大小、形狀、材質、顏色與角度）保持不變。改完是：${change}`,
    // 同一個空間換了時段：拿第一個場景的定稿圖改，格局與陳設才對得上
    sceneEdit: (baseId, change, extra, tok) => `以 ${citeRef(tok, `${baseId} 的場景定稿圖`, 'zh')}為底圖做圖像編輯，${extra ? '保留空間格局、門窗位置與取景，未提到的陳設沿用底圖。光線與時間改成：' : '空間格局、門窗、家具、陳設與取景都保持不變，只把光線與時間改成：'}${change}${extra ? `。陳設的變化：${extra}` : ''}`,
    fx: '特效參考圖，單獨呈現，置於畫面中央，純黑背景',
    variantEdit: (baseId, change, keepHair = true, tok) => `以 ${citeRef(tok, `${baseId} 的角色設定圖`, 'zh')}為底圖做圖像編輯，${keepHair ? '臉、髮型與體型' : '臉與體型'}保持不變，造型改成：${change}`,
    // 組圖寫明幾格、怎麼排（g：gridOf），工具才不會少畫一格或排成一長條
    faces: (expr, g) => `同一角色的半身表情組圖，${g ? `${g.text}，` : ''}相同角度，表情${g ? g.order : ''}依序是：${expr}，純淺灰背景，均勻柔光`,
    expr: '平靜、微笑、難過、生氣',
    states: (expr, g) => `同一角色的狀態組圖，${g ? `${g.text}，` : ''}相同角度，${g ? g.order : ''}依序是：${expr}，純淺灰背景，均勻柔光`,
    master: '純場景空鏡，全景，平視',
    prop: '單一物件，置於畫面中央，純淺灰背景，均勻柔光',
    propLayout: '只畫上述道具，保留所述數量，置於畫面中央，純淺灰背景，均勻柔光',
    // 參考圖模式：用工具的指稱語法（預設「圖1」）指出每樣東西參照哪一張圖
    refDefault: '圖{n}',
    videoRefDefault: '影片{n}',
    audioRefDefault: '音訊{n}',
    refWho: (t, tag) => `${t}中的${tag}`,
    refTag: (t) => `（${t}）`,
    refPart: (t) => `（顏色與質感參照${t}）`,
    refShape: (t) => `（輪廓參照${t}）`, // 影子、剪影：沒有顏色與質感，只借設定圖的輪廓
    refFace: (t) => `（臉部參照${t}）`,
    refBg: (t, bg) => `背景參照${t}${bg ? `：${bg}` : ''}`,
    // 沒有機位、這一鏡自己寫了背景：場景定稿圖是另一個取景，只借色調與材質
    refTone: (t) => `（色調與材質參照${t}）`,
    // 混合模式：文字照寫，後面標上參照哪一張
    refSee: (t) => `（參照${t}）`,
    refBgTag: (t) => `（背景參照${t}）`,
    refExpr: (t) => `（表情參照${t}）`,
    refFrame: (t) => `構圖與光線參照${t}`,
    // 前一鏡的景別或人數不一樣：只借背景與光線，人照這一鏡的文字
    refFrameBg: (t, people) => `背景與光線參照${t}${people ? '，人物的位置與動作照文字' : ''}`,
    refExtra: (t, label) => `另外參照${t}（${label}）`,
    // 尾幀另外掛了狀態圖時，底圖也要有編號
    firstImg: '這一鏡的首幀圖',
    firstImgRef: (t) => `${t}（這一鏡的首幀圖）`,
  },
  en: {
    name: 'English',
    sep: ', ',
    stop: '. ',
    cam: (c) => c,
    says: (who, text, lang, tone) => `${who} says${lang ? ` in ${lang}` : ''}${tone ? `, ${tone}` : ''}: "${text}"`,
    continues: (who, text) => `${who} says: "${text}"`,
    voiceNote: (who, voice) => `${who} speaks in ${voice.replace(/^in\s+/i, '')}`,
    sound: (s) => `Audio: ${s}`,
    lastFrame: (end, cam) =>
      `Edit the first-frame image of this shot and keep everything not mentioned here unchanged. End state: ${end}${cam ? `. Adjust the framing for the camera move (${cam})` : ''}`,
    lastFrameCrop: (end, cam) =>
      `Crop and enlarge the first-frame image of this shot to the framing after the camera move (${cam}), keeping the original detail rather than recomposing; then edit it, keeping everything not mentioned here unchanged. End state: ${end}`,
    lastFrameWiden: (end, cam) =>
      `Outpaint the first-frame image of this shot on all sides to reveal what the camera sees after the move (${cam}), keeping the original content and its position unchanged; then edit it, keeping everything not mentioned here unchanged. End state: ${end}`,
    lastFrameShift: (end, cam, dir) =>
      `Outpaint the first-frame image of this shot to the ${{ 左: 'left', 右: 'right', 上: 'top', 下: 'bottom' }[dir]} to reveal what the camera sees after the move (${cam}), shift the framing there and crop back to the same size; then edit it, keeping everything not mentioned here unchanged. End state: ${end}`,
    noEnd: (cam) => `No end frame: the camera move (${cam}) changes the perspective, which image editing cannot produce. Generate from the first frame only; the end state is already in the video prompt`,
    endsWith: (end) => `at the end, ${end}`,
    lipsDub: (who) => `the lips of ${who} stay closed and still (lip sync is added later)`,
    lipsShut: (n) => (n > 1 ? 'everyone in frame keeps their lips closed, no one speaks' : 'lips stay closed, not speaking'),
    quiet: (n) => (n > 1 ? 'no one in frame is speaking' : 'the person in frame is not speaking'),
    quietOthers: (who) => `no one in frame speaks except ${who}`,
    quietNamed: (who) => (who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]} are not speaking` : `${who[0]} is not speaking`),
    faceHold: (who, face) => `${who} holds the expression from the first frame: ${face}`,
    fxGlow: 'the light it casts flickers along with it',
    keep: (what) => what === 'sleeves' ? 'keep the sleeves and background as in the first frame' :
      `apart from the changes described, ${{ hands: 'the hands, sleeves and everything else in frame', part: 'the visible body parts, clothing and everything else in frame' }[what] || (what ? 'faces, outfits and the background' : 'objects and the background')} stay as in the first frame`,
    noVoice: 'no dialogue or narration',
    reuse: (id) => `Use the last frame of ${id} as the first frame.`,
    sheet: (pose) => `character reference sheet, the same character shown as ${pose}, plain light grey background, soft even lighting`,
    face: 'head close-up reference of the same character, front and three-quarter views side by side, neutral expression, plain light grey background, soft even lighting',
    group: (n, pose) => `group character sheet of ${n} people, ${pose || `the ${n} of them standing side by side in a front full-body view, plus side and back full-body views of one of them, natural standing pose, calm expression`}, plain light grey background, soft even lighting`,
    propEdit: (baseId, change, diff, tok) => `Edit ${citeRef(tok, `the ${baseId} prop image`, 'en')}: ${diff ? `change only "${diff[0]}" to "${diff[1]}"` : 'change only the parts this description mentions'} and keep everything else (size, shape, materials, colours and angle) unchanged. Result: ${change}`,
    sceneEdit: (baseId, change, extra, tok) => `Edit ${citeRef(tok, `the ${baseId} scene master image`, 'en')}: ${extra ? 'keep the layout, door and window positions and framing. Keep unmentioned set details as in the base image. Set the light and time of day to: ' : 'keep the layout, doors and windows, furniture, fittings and framing unchanged; change only the light and time of day to: '}${change}${extra ? `. Changes to the fittings: ${extra}` : ''}`,
    fx: 'visual effect reference, shown on its own, centred in frame, plain black background',
    variantEdit: (baseId, change, keepHair = true, tok) => `Edit ${citeRef(tok, `the ${baseId} character reference sheet`, 'en')}: keep the ${keepHair ? 'face, hairstyle and build' : 'face and build'} unchanged; change the look to: ${change}`,
    faces: (expr, g) => `expression sheet of the same character, bust view, ${g ? `${g.text}, ` : ''}same angle, expressions in order${g ? ` ${g.order}` : ''}: ${expr}, plain light grey background, soft even lighting`,
    expr: 'calm, smiling, sad, angry',
    states: (expr, g) => `state sheet of the same character, ${g ? `${g.text}, ` : ''}same angle, in order${g ? ` ${g.order}` : ''}: ${expr}, plain light grey background, soft even lighting`,
    master: 'scenery only, unoccupied, wide shot, eye level',
    prop: 'a single object centred in frame, plain light grey background, soft even lighting',
    propLayout: 'only the described props in the stated quantity, centred in frame, plain light grey background, soft even lighting',
    refDefault: 'image {n}',
    videoRefDefault: 'video {n}',
    audioRefDefault: 'audio {n}',
    refWho: (t, tag) => `${tag} from ${t}`,
    refTag: (t) => ` (${t})`,
    refPart: (t) => ` (colours and textures as in ${t})`,
    refShape: (t) => ` (silhouette as in ${t})`,
    refFace: (t) => ` (face as in ${t})`,
    refBg: (t, bg) => `background as in ${t}${bg ? `: ${bg}` : ''}`,
    refTone: (t) => ` (colour palette and materials as in ${t})`,
    refSee: (t) => ` (as in ${t})`,
    refBgTag: (t) => ` (background as in ${t})`,
    refExpr: (t) => ` (expression as in ${t})`,
    refFrame: (t) => `composition and lighting as in ${t}`,
    refFrameBg: (t, people) => `background and lighting as in ${t}${people ? ', with the people placed and moving as described here' : ''}`,
    refExtra: (t, label) => `also see ${t} (${label})`,
    firstImg: 'the first-frame image of this shot',
    firstImgRef: (t) => `${t} (the first-frame image of this shot)`,
  },
};
// 真人寫實：資產圖是攝影棚的定妝照與實景照片，不是插畫的設定圖；否則寫實的鏡頭會掛著一張插畫當參考
if (PHOTO) {
  Object.assign(T.zh, {
    sheet: (pose, person = true) => `${person ? '角色定妝照，同一位演員的' : '角色參考照，同一角色的'}${pose}，純灰色攝影棚背景，柔和均勻的棚拍光`,
    face: '同一位演員的頭像特寫照，正面與四分之三側面並排，表情平靜，純灰色攝影棚背景，柔和均勻的棚拍光',
    group: (n, pose) => `群體定妝照，${n} 位演員一組，${pose || `${n} 人並排站立的正面全身照，另附其中一人的側面與背面全身照，自然站姿`}，純灰色攝影棚背景，柔和均勻的棚拍光`,
    propEdit: (baseId, change, diff, tok) => `以 ${citeRef(tok, `${baseId} 的道具照`, 'zh')}為底圖做圖像編輯，${diff ? `只把「${diff[0]}」改成「${diff[1]}」` : '只改下面這句寫到的部位'}，其他部分（大小、形狀、材質、顏色與角度）保持不變。改完是：${change}`,
    variantEdit: (baseId, change, keepHair = true, tok) => `以 ${citeRef(tok, `${baseId} 的定妝照`, 'zh')}為底圖做圖像編輯，${keepHair ? '臉、髮型與體型' : '臉與體型'}保持不變，造型改成：${change}`,
    faces: (expr, g) => `同一位演員的胸像表情測試照，${g ? `${g.text}，` : ''}相同角度，表情${g ? g.order : ''}依序是：${expr}，純灰色攝影棚背景，柔和均勻的棚拍光`,
    states: (expr, g) => `同一角色的狀態參考照，${g ? `${g.text}，` : ''}相同角度，${g ? g.order : ''}依序是：${expr}，純灰色攝影棚背景，柔和均勻的棚拍光`,
    master: '實景勘景照，純場景空鏡，全景，平視',
    prop: '單一物件的靜物攝影，置於畫面中央，純灰色背景，柔和均勻的光',
    propLayout: '只拍上述道具的靜物照，保留所述數量，置於畫面中央，純灰色背景，柔和均勻的光',
  });
  Object.assign(T.en, {
    sheet: (pose, person = true) => `${person ? 'costume and makeup test photos of the same actor' : 'reference photos of the same character'}, ${pose}, plain grey studio backdrop, soft even studio lighting`,
    face: 'headshots of the same actor, front and three-quarter views side by side, neutral expression, plain grey studio backdrop, soft even studio lighting',
    group: (n, pose) => `group costume test photos of ${n} actors, ${pose || `the ${n} of them standing side by side in a front full-body shot, plus side and back full-body photos of one of them, natural standing pose`}, plain grey studio backdrop, soft even studio lighting`,
    propEdit: (baseId, change, diff, tok) => `Edit ${citeRef(tok, `the ${baseId} prop photo`, 'en')}: ${diff ? `change only "${diff[0]}" to "${diff[1]}"` : 'change only the parts this description mentions'} and keep everything else (size, shape, materials, colours and angle) unchanged. Result: ${change}`,
    variantEdit: (baseId, change, keepHair = true, tok) => `Edit ${citeRef(tok, `the ${baseId} costume test photos`, 'en')}: keep the ${keepHair ? 'face, hairstyle and build' : 'face and build'} unchanged; change the look to: ${change}`,
    faces: (expr, g) => `expression test photos of the same actor, head and shoulders, ${g ? `${g.text}, ` : ''}same angle, expressions in order${g ? ` ${g.order}` : ''}: ${expr}, plain grey studio backdrop, soft even studio lighting`,
    states: (expr, g) => `state reference photos of the same character, ${g ? `${g.text}, ` : ''}same angle, in order${g ? ` ${g.order}` : ''}: ${expr}, plain grey studio backdrop, soft even studio lighting`,
    master: 'location scouting photo, scenery only, unoccupied, wide shot, eye level',
    prop: 'still-life photo of a single object centred in frame, plain grey background, soft even lighting',
    propLayout: 'still-life photo of only the described props in the stated quantity, centred in frame, plain grey background, soft even lighting',
  });
}
// ---------- 用詞表（定義與用法見 shared/specifications/vocab.md） ----------
// 景別（size）只管取景範圍。「中景」「近景」這些詞各地用法不同，生成工具也各自解讀，
// 所以畫面裡有完整入鏡的人物時，腳本會把取景範圍一起寫進提示詞（zhBody／enBody）。
const SIZES = {
  大遠景: { en: 'extreme wide shot' },
  遠景: { en: 'wide shot' },
  全景: { en: 'full shot', zhBody: '人物全身入鏡', enBody: 'full body in frame' },
  中全景: { en: 'medium full shot', zhBody: '膝蓋以上入鏡', enBody: 'framed from the knees up' },
  中景: { en: 'medium shot', zhBody: '腰部以上入鏡', enBody: 'framed from the waist up' },
  近景: { en: 'medium close-up', zhBody: '胸部以上入鏡', enBody: 'framed from the chest up' },
  特寫: { en: 'close-up', zhBody: '肩部以上入鏡', enBody: 'framed from the shoulders up' },
  大特寫: { en: 'extreme close-up' },
};
const SIZE_ALIAS = { 中近景: '近景', 中特寫: '近景', 中遠景: '中全景' };
// 舊寫法把鏡頭類型寫在 size 裡；照樣能跑，腳本會拆回兩個欄位並提示
const LEGACY_SIZE = {
  過肩: { type: '過肩' }, 主觀: { type: '主觀' }, 背影: { type: '背後' },
  空鏡: { type: '空鏡' }, 物件特寫: { size: '特寫', type: '插入' },
};
// 鏡頭類型（type）：誰入鏡、從哪個關係拍。單人是預設，不會寫進提示詞
const TYPES = {
  單人: { zh: '', en: '' },
  雙人: { zh: '雙人鏡頭', en: 'two-shot' },
  群像: { zh: '多人群像', en: 'group shot' },
  過肩: { zh: '過肩鏡頭', en: 'over-the-shoulder shot' },
  主觀: { zh: '第一人稱主觀視角', en: 'first-person POV shot' },
  背後: { zh: '從人物背後拍攝', en: 'shot from behind' },
  空鏡: { zh: '純場景空鏡', en: 'scenery only, unoccupied' },
  插入: { zh: '細節鏡頭', en: 'detail shot' },
};
// 角度（angle）：鏡頭的高低與傾斜
const ANGLES = {
  平視: { zh: '平視角度', en: 'eye-level shot' },
  微俯: { zh: '略為俯視', en: 'slightly high angle' },
  俯拍: { zh: '俯拍角度', en: 'high-angle shot' },
  頂拍: { zh: '從正上方垂直俯視', en: 'top-down overhead shot' },
  微仰: { zh: '略為仰視', en: 'slightly low angle' },
  仰拍: { zh: '仰拍角度', en: 'low-angle shot' },
  傾斜: { zh: '畫面水平線傾斜', en: 'Dutch angle' },
};
// 運鏡（camera）：前面可加「緩慢」「輕微」。帶方向的動作一定要寫方向，否則生成工具只能猜
const MOVES = {
  固定: { zh: '固定', en: 'static camera' },
  推近: { zh: '推近', en: 'push-in' },
  拉遠: { zh: '拉遠', en: 'pull-out' },
  左搖: { zh: '向左搖', en: 'pan left' },
  右搖: { zh: '向右搖', en: 'pan right' },
  上搖: { zh: '向上搖', en: 'tilt up' },
  下搖: { zh: '向下搖', en: 'tilt down' },
  左移: { zh: '向左平移', en: 'truck left' },
  右移: { zh: '向右平移', en: 'truck right' },
  上升: { zh: '垂直上升', en: 'pedestal up' },
  下降: { zh: '垂直下降', en: 'pedestal down' },
  跟拍: { zh: '跟拍主體', en: 'follow shot' },
  左環繞: { zh: '向左環繞主體', en: 'arc shot to the left' },
  右環繞: { zh: '向右環繞主體', en: 'arc shot to the right' },
  變焦推近: { zh: '變焦推近', en: 'zoom in' },
  變焦拉遠: { zh: '變焦拉遠', en: 'zoom out' },
  手持: { zh: '手持晃動', en: 'handheld sway' },
  移焦到後景: { zh: '焦點從前景移到後景', en: 'rack focus from the foreground to the background' },
  移焦到前景: { zh: '焦點從後景移到前景', en: 'rack focus from the background to the foreground' },
  左甩: { zh: '向左甩鏡', en: 'whip pan left' },
  右甩: { zh: '向右甩鏡', en: 'whip pan right' },
  滑動變焦: { zh: '滑動變焦，主體大小不變、背景前後拉伸', en: 'dolly zoom' },
  搖臂上升: { zh: '搖臂上升', en: 'crane up' },
  搖臂下降: { zh: '搖臂下降', en: 'crane down' },
  航拍前進: { zh: '航拍鏡頭向前飛行', en: 'aerial drone shot flying forward' },
  航拍上升: { zh: '航拍鏡頭垂直上升', en: 'aerial drone shot rising straight up' },
};
const MOVE_VAGUE = {
  橫移: { zh: '橫移', en: 'lateral move', fix: '「左移」或「右移」' },
  平移: { zh: '平移', en: 'lateral move', fix: '「左移」或「右移」' },
  搖: { zh: '搖鏡', en: 'pan', fix: '「左搖」「右搖」「上搖」或「下搖」' },
  升降: { zh: '升降', en: 'pedestal move', fix: '「上升」或「下降」' },
  環繞: { zh: '環繞主體', en: 'arc shot', fix: '「左環繞」或「右環繞」' },
  移焦: { zh: '移焦', en: 'rack focus', fix: '「移焦到後景」「移焦到前景」，或寫成片段說清楚從什麼移到什麼' },
  甩鏡: { zh: '甩鏡', en: 'whip pan', fix: '「左甩」或「右甩」' },
  搖臂: { zh: '搖臂', en: 'crane shot', fix: '「搖臂上升」或「搖臂下降」' },
  航拍: { zh: '航拍', en: 'aerial drone shot', fix: '「航拍前進」或「航拍上升」' },
};
// 前綴可以疊在運鏡前面：「緩慢推近」「手持跟拍」「緩慢手持推近」。只寫「手持」是原地的手持晃動
const MOVE_PREFIX = { 緩慢: 'slow', 輕微: 'gentle', 手持: 'handheld' };
// 生成工具做不穩的運鏡：這一鏡沒寫 risk 時提示
const WHIP = '甩鏡很快，生成工具常糊成一片或停不下來；多半改成前後兩鏡各自固定、這一鏡的 transition 填「甩鏡」，剪接時加動態模糊接起來。保留就在 risk 寫備案';
const ARC = '環繞要整個背景跟著轉，人物和背景都容易變形；人物保持幾乎不動，在 risk 寫備案（例如改成緩慢推近），並多抽幾次';
const RISKY_MOVES = {
  左甩: WHIP, 右甩: WHIP, 左環繞: ARC, 右環繞: ARC,
  滑動變焦: '滑動變焦要同時移動攝影機與變焦，多數工具做不穩；在 risk 寫備案（例如改成緩慢推近），並多抽幾次',
};
// 機位高度（height）：攝影機離地多高。和角度（俯仰）是兩回事：低機位也可以平視，例如貼著桌面看過去
function heightWords(height) {
  const z=heightMeters(height);
  return z===null ? (Object.hasOwn(HEIGHTS,height) ? HEIGHTS[height] : null)
    : { zh: '鏡心離地'+z+'公尺', en: 'camera '+z+' m above the floor' };
}
const HEIGHTS = {
  // 用離地的高度寫，不用「腰部」「頭頂」：機位背景圖沒有人，寫到身體部位容易把人叫出來
  地面: { zh: '機位貼近地面', en: 'ground-level camera' },
  低機位: { zh: '低機位，離地約一公尺', en: 'low camera height, about one metre off the ground' },
  眼睛高度: { zh: '機位離地約一點六公尺', en: 'camera about 1.6 metres off the ground' },
  高機位: { zh: '高機位，離地約三公尺', en: 'high camera position, about three metres off the ground' },
};
// 焦段（lens）：廣角把空間拉開、長焦把前後景壓在一起。真人寫實最有用，動畫也可以用
const LENSES = {
  超廣角: { zh: '超廣角鏡頭，約 16mm', en: 'ultra-wide 16mm lens' },
  廣角: { zh: '廣角鏡頭，約 24mm', en: 'wide-angle 24mm lens' },
  小廣角: { zh: '35mm 鏡頭', en: '35mm lens' },
  標準: { zh: '標準鏡頭，約 50mm', en: 'standard 50mm lens' },
  中長焦: { zh: '中長焦鏡頭，約 85mm', en: '85mm lens' },
  長焦: { zh: '長焦鏡頭，約 135mm', en: '135mm telephoto lens' },
  微距: { zh: '微距鏡頭', en: 'macro lens' },
  魚眼: { zh: '魚眼鏡頭', en: 'fisheye lens' },
};
// Compare only focal lengths already stated by the lens vocabulary or the author.
// A macro/fisheye label alone does not determine millimetres.
function lensMm(lens) {
  const nominal = LENSES[lens]?.zh?.match(/(\d+)\s*mm\b/iu) ?? lens.match(/^(\d+)\s*mm$/iu);
  return nominal ? Number(nominal[1]) : null;
}
// 速度（speed）：前三種寫進影片提示詞；變速與定格是剪接時做的，只寫進後製備註
const SPEEDS = {
  升格: { zh: '慢動作', en: 'slow motion' },
  降格: { zh: '快動作', en: 'fast motion' },
  縮時: { zh: '縮時攝影', en: 'time-lapse' },
  變速: { post: '變速：照正常速度生成，剪接時在動作的關鍵處放慢再恢復' },
  定格: { post: '定格：最後一幀停住，停的時間算在成片秒數裡' },
};
// 人物朝向（cast[].facing）：身體與臉朝哪裡。左右指臉朝向畫面的哪一邊；正反打的兩個人方向相反
const FACINGS = {
  正面: { zh: '正面朝向鏡頭', en: 'facing the camera', dir: '' },
  半側朝左: { zh: '半側面朝畫面左', en: 'three-quarter view, facing frame left', dir: '左' },
  半側朝右: { zh: '半側面朝畫面右', en: 'three-quarter view, facing frame right', dir: '右' },
  側面朝左: { zh: '正側面朝畫面左', en: 'in profile, facing frame left', dir: '左' },
  側面朝右: { zh: '正側面朝畫面右', en: 'in profile, facing frame right', dir: '右' },
  背面: { zh: '背對鏡頭', en: 'seen from behind', dir: '' },
};
// face 只寫了一個情緒詞：工具會給一張標準的「難過臉」，寫成看得見的眉、眼、嘴才有表演
const ABSTRACT_FACE_RE = /^(神情|表情|臉色|面色|神色)?(很|非常|有點|有些|略微|略顯|十分|一臉)?(難過|悲傷|傷心|生氣|憤怒|開心|高興|快樂|害怕|恐懼|驚訝|吃驚|緊張|焦慮|尷尬|心虛|失望|絕望|平靜|溫柔|冷漠|害羞|疲憊|痛苦|興奮|得意|委屈)(的樣子|的表情|的神情)?$|^(very |a bit |slightly )?(sad|angry|happy|scared|afraid|surprised|nervous|anxious|embarrassed|calm|tired|shy|upset|worried)( expression| look| face)?$/i;
// 表情欄位裡夾著情緒詞：「神情恭敬」「一臉得意」「表情嚴肅」，英文是一開頭就寫 respectful、smug 這類形容詞
const MOODS = '難過|悲傷|傷心|生氣|憤怒|開心|高興|快樂|害怕|恐懼|驚訝|吃驚|緊張|焦慮|尷尬|心虛|失望|絕望|平靜|溫柔|冷漠|害羞|疲憊|痛苦|興奮|得意|委屈|恭敬|不屑|輕蔑|冷淡|嚴肅|堅定|專注|慌張|錯愕|無奈|欣慰|驕傲|輕鬆|認真|陰沉|和善|謙卑|淡定';
const FACE_MOOD_RE = new RegExp(`(神情|表情|神色|臉色|面色|一臉|滿臉)(很|非常|有點|有些|略微|略顯|十分)?(${MOODS})|^(very |slightly |a bit )?(respectful|smug|arrogant|serious|determined|confident|worried|nervous|calm|sad|angry|happy|proud|polite|stern|cold)(,|$| expression| look)`, 'i');
// 生成方式（render）：靜幀只出首幀圖、不跑影片；靜幀運鏡是剪接時在那張圖上推拉或搖移
const RENDERS = ['影片', '靜幀運鏡', '靜幀'];
// 轉場（transition）：剪接時做，不進提示詞。用詞後面可以補說明（「疊化，兩秒」）
// Shared by menu validation and the merge boundary writer.
const DEFAULT_CUT = /^(?:硬切|切|hard cut)$/iu;
const TRANSITIONS = ['動作剪輯', '視線剪輯', '匹配剪輯', '疊化', '淡入', '淡出', '黑場', '閃白', '聲音先入', '聲音延後', '甩鏡', '跳接'];
const STILL_MOVES = new Set(['固定', '推近', '拉遠', '左搖', '右搖', '上搖', '下搖', '左移', '右移', '變焦推近', '變焦拉遠', '手持']);
const SIZE_RANK = Object.fromEntries(Object.keys(SIZES).map((k, i) => [k, i])); // 越大越近
const CLOSE = new Set(['近景', '特寫', '大特寫']);
const UPPER_BODY = new Set(['中景', ...CLOSE]); // 腰部以上：看不到下半身的服裝
// 台詞類型：VO、OS 是舊檔的寫法，照收
const LINE_TYPES = ['對白', '畫外音', '旁白', '內心獨白', 'VO', 'OS'];
const CJK = /[㐀-鿿぀-ヿ]/;

// 道具與特效：片段裡寫 {P01}、{F01}，會換成設定檔裡的描述；{F01:上弦} 換成那個狀態的描述
const propDefs = new Map();
const fxDefs = new Map();
const PROP_RE = /\{([PF][0-9A-Za-z_-]*)(?:[:：]([^{}]+?))?\}/g;
for (const p of bible.props || []) {
  if (!p.id) { err('props', '有道具缺少 id'); continue; }
  if (propDefs.has(p.id)) err(p.id, '道具編號重複');
  propDefs.set(p.id, p);
}
const MAKES = ['生成', '後製', '生成加後製'];
const isPost = (d) => (d.make || '生成') === '後製';
for (const f of Array.isArray(bible.effects) ? bible.effects : []) {
  if (!f.id) { err('effects', '有特效缺少 id'); continue; }
  if (!/^F/.test(f.id)) warn(f.id, '特效編號請用 F 開頭（F01、F02…），片段裡才能用 {F01} 引用');
  if (fxDefs.has(f.id)) err(f.id, '特效編號重複');
  fxDefs.set(f.id, f);
}
const defOf = (id) => (id[0] === 'F' ? fxDefs.get(id) : propDefs.get(id));
const hasState = (d, st) => !!d && !!d.states && typeof d.states === 'object' && d.states[st] != null;

/** 欄位填 false（整個欄位，或某個語言）表示關掉：當成空字串，false 這個字不進提示詞。 */
function rawPick(v, l, allowFallback = false) {
  if (v == null || v === false) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'object') {
    const x = v[l] ?? (allowFallback ? v.zh ?? v.en : undefined);
    return x == null || x === false ? '' : String(x).trim();
  }
  return String(v);
}
// 原文台詞與人工查閱欄可保留原有語言。生成提示詞的片段只取指定語言。
const spokenText = line => rawPick(line?.text, langs[0], true);
/**
 * 取出某個語言的文字，並把 {P01}、{F01}、{F01:狀態} 換成描述。欄位可以是字串，或 {"zh": "…", "en": "…"}。
 * tok 是參考圖模式的指稱表（道具編號 → 「圖3」）：有的話在描述後面註明參照哪一張圖。
 */
function pick(v, l, tok = null, allowFallback = false) {
  return rawPick(v, l, allowFallback).replace(PROP_RE, (m, id, st) => {
    const d = defOf(id);
    if (!d) return m;
    const desc = !st ? rawPick(d.desc, l, allowFallback) : hasState(d, st.trim()) ? rawPick(d.states[st.trim()], l, allowFallback) : null;
    if (desc == null) return m;
    // A registered state is a different picture. If it is disabled, omitted or
    // over the optional limit, keep its description without citing the base.
    const key = st ? id+':'+st.trim() : id;
    return tok && tok.has(key) ? desc + T[l].refTag(tok.get(key)) : desc;
  });
}
/** 特效或道具在某個狀態下的描述；沒指定狀態就是 desc。 */
const looksOf = (d, st, l) => (st && hasState(d, st) ? pick(d.states[st], l) : pick(d.desc, l));
const strip = (s) => String(s || '').trim().replace(/[，,。.；;、\s]+$/u, '');
const joinC = (parts, l) => parts.map(strip).filter(Boolean).join(T[l].sep);
const joinS = (parts, l, keepVideoPunctuation = false) => parts.map(part => {
  const quoted = part?.quoted;
  const text = strip(quoted ?? part);
  if (!text) return '';
  const sentence = l === 'en' ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  // 卡字台詞保留引號內的句末標點，避免在閉引號外再補一次。
  if (quoted && (part.continues || /[，,。！？.!?…—][”"]$/u.test(sentence))) return sentence;
  if (keepVideoPunctuation && /[。！？.!?…][」』”"]$/u.test(sentence)) return sentence;
  if (keepVideoPunctuation && /[！？!?…]$/u.test(sentence)) return sentence;
  return sentence + T[l].stop.trim();
}).filter(Boolean).join(l === 'en' ? ' ' : '');
/** 表格顯示用：多語言時兩種都列出。 */
const displayText = (v, l) => pick(v, l, null, true);
const show = (v) => [...new Set(langs.map(l => displayText(v, l)).filter(Boolean))].join('<br>');
const zhOf = (v) => displayText(v, 'zh');
/** 分集表的 state 給人看：{P01:缺角} 寫成「玉佩（缺角）」，{P01} 寫成「玉佩」；不認得的編號照原樣。 */
const stateText = (v) => (typeof v === 'string' ? v : rawPick(v, 'zh', true)).replace(PROP_RE, (m, id, st) => {
  const d = defOf(id);
  if (!d) return m;
  const name = zhOf(d.name) || id;
  return st ? `${name}（${st.trim()}）` : name;
});

/** 把一鏡的景別、鏡頭類型、角度整理成標準用詞；舊寫法（類型寫在 size 裡）在這裡拆開。 */
function spec(shot) {
  let size = zhOf(shot.size);
  let type = zhOf(shot.type);
  let legacy = false;
  if (LEGACY_SIZE[size]) {
    type = type || LEGACY_SIZE[size].type;
    size = LEGACY_SIZE[size].size || '';
    legacy = true;
  }
  size = SIZE_ALIAS[size] || size;
  return { size, type: type || '單人', angle: zhOf(shot.angle), height: zhOf(shot.height), lens: zhOf(shot.lens), legacy };
}
const speedOf = (s) => (s.speed ? SPEEDS[zhOf(s.speed)] || null : null);
const speedTerm = (s, l) => speedOf(s)?.[l] || '';
const renderOf = (s) => (RENDERS.includes(s.render) ? s.render : '影片');
const isStill = (s) => renderOf(s) !== '影片';
const canUseSolidColor = (s) => renderOf(s) === '靜幀' && isStatic(s) && s.link !== '接續' &&
  !s.cast?.length && !s.props && !s.fx?.length && !s.extras && !s.refs?.length &&
  !s.first_edit && !s.video_inputs?.first?.file;
function solidColor(s) {
  if (!canUseSolidColor(s)) return '';
  if (typeof s.solid_color === 'string' && /^#[0-9a-f]{6}$/i.test(s.solid_color)) return s.solid_color.toUpperCase();
  // 兼容舊分鏡中明確以全幅純黑為底的靜幀。一般暗景與帶內容的靜幀仍走原流程。
  const pureBlack = /^(?:整幅|全幅)(?:均勻)?純黑[。.]?$/;
  return !s.solid_color && pureBlack.test(zhOf(s.bg)) && pureBlack.test(zhOf(s.light)) ? '#000000' : '';
}
/** 有沒有完整入鏡的人物（不是背影、前景虛焦或只露一部分）。 */
const hasFullCast = (shot) => (shot.cast || []).some((e) => !e.partial && e.enter_at === undefined);
/** 有完整入鏡、而且是人的身體（人或半人）的角色。 */
const hasBodyCast = (shot) => (shot.cast || []).some((e) => !e.partial && e.enter_at === undefined && isPerson(e));
const bodySize = (shot, sp = spec(shot)) => sp.type !== '插入' && hasBodyCast(shot) ? sp.size : '';
// 景別不是每個人的裁線。明寫了取景界線，或站、坐、蹲各佔一層，就沿用作者的構圖。
// 前景只露一角不應取消主體原有的景別提示。
function authoredCrop(shot) {
  const people=shot.cast.filter(e=>!e.partial && e.enter_at===undefined && isPerson(e));
  return langs.some(l=>{
    const frame=rawPick(shot.frame,l);
    if (/(?:下沿|下[緣缘]|下框)(?:在|到|止於|止于)(?:兩人|两人|人物|主[體体])?[膝胸腰肩腿]|(?:取到|取至|[從从])膝(?:[頭头蓋盖])?(?:下|上|向上)/u.test(frame)) return true;
    if (/(?:下沿|下[緣缘]|底[邊边框]|下框)[^。，；\n]{0,6}(?:裁|切|截|收在|[落停卡]在|到[膝胸腰肩])|(?:裁|切|截)(?:到|至|在)(?:[^。，；\n]{0,5})[腰胸膝肩腹腿]|(?:上半身|上身|半身)(?:入[鏡镜]|[構构][圖图]|[，。；]|$)|(?:[腰胸膝肩](?:部|[蓋盖])?以上)(?:入[鏡镜]|[，。；]|$)|\b(?:lower (?:edge|border) at|crop(?:ped)? (?:at|above|below)|framed from the|upper body only)\b/iu.test(frame)) return true;
    if (people.length<2) return false;
    const prose=[frame,...people.map(e=>rawPick(e.pos,l))].join('\n');
    return /(?:站[在着著立]|直立|立在|\bstanding\b)/iu.test(prose) &&
      /(?:坐[在着著]|蹲|[跪躺臥卧]在|\b(?:seated|sitting|crouching|kneeling|lying down)\b)/iu.test(prose);
  });
}
// 只略去可分離的鞋襪子句。連身衣物、過膝靴、手上拿的鞋與鞋印圖案仍照原文。
const footwear = /[鞋靴襪袜]|\b(?:shoes?|boots?|sneakers?|socks?|sandals?|heels?|slippers?)\b/iu;
function feetOutside(shot,entry) {
  const {size,type}=spec(shot);
  if ((!UPPER_BODY.has(size) && size!=='中全景') || type==='插入' || !isPerson(entry)) return false;
  const cam=parseCam(shot);
  if (cam.custom || FRAMING_MOVES.has(cam.base) || ['下搖','上搖'].includes(cam.base)) return false;
  // 構圖或人物位置能簡寫「全身」。動作裡的全身反應不表示看得到鞋腳。
  const visible=(x,layout=false)=>langs.some(lang=>{
    const s=rawPick(x,lang);
    return footwear.test(s) || fullFigure.test(s) || (layout && /[全整]身|\bfull[- ]body\b/iu.test(s)) ||
      /[腳脚](?:尖|跟|底|掌|背)|抬[腳脚]|[赤光]足|[頭头]到[腳脚]|\b(?:feet|foot|ankles?|toes?|head to toe)\b/iu.test(s);
  });
  if (visible(entry.pos,true) || visible(entry.partial,true)) return false;
  if ([entry.hands,shot.motion,...videoBeats(shot).map(t=>t.text)].some(v=>visible(v))) return false;
  // 構圖內另有明確的鞋腳局部時，不把那雙腳套到全體人物。
  const other=(shot.cast??[]).some(e=>e!==entry && isPartialText(e) && visible(e.partial,true));
  return other || !(visible(shot.frame,true) || visible(shot.end));
}
function framedOutfit(v, entry, shot, l) {
  const size=spec(shot).size, full=pick(v.outfit,l);
  if (UPPER_BODY.has(size) && pick(v.outfit_top,l)) return pick(v.outfit_top,l);
  if (size!=='中全景' || !footwear.test(full) || !feetOutside(shot,entry)) return full;
  const parts=full.split(l==='en'?/,\s*/u:/，/u);
  const onlyShoes=part=>/(?:[鞋靴襪袜]|\b(?:shoes?|boots?|sneakers?|socks?|sandals?|heels?|slippers?))$/iu.test(part.trim()) &&
    !/[手腿膝腰袖裙衣衫褲裤肩領领背胸帽兜袋巾袍衬襯外套拿抱提捧握拎掛挂披印繪绘、；]|(?<![系繫])[帶带]|\b(?:hand|held|holds?|carrying|wearing|knee|thigh|shirt|skirt|trousers|pants|coat|jacket|dress|belt|vest|scarf|hat|printed|embroidered)\b/iu.test(part);
  const kept=[];
  let omitted=false;
  for(const part of parts){
    const detail=omitted && /^(?:(?:每|左右|左|右|雙|双|兩|两|各)?[隻只雙双]?[鞋靴襪袜]|(?:(?:each|left|right|both|the) )?(?:shoes?|boots?|socks?)\b)/iu.test(part.trim()) &&
      !/[手袖腰膝褲裤衣帽袋、；]|印花|[圖图]案|\b(?:hands?|shirt|pattern|pocket|print)\b/iu.test(part);
    omitted=detail || onlyShoes(part);
    if(!omitted) kept.push(part);
  }
  return kept.length && kept.length!==parts.length ? kept.join(T[l].sep) : full;
}
/** 「平視」配上眼睛高度以外的機位高度：提示詞裡的 eye-level 會被讀成眼睛的高度，和「貼近地面」打架，所以不寫。 */
const levelWithHeight = (angle, height) => angle === '平視' && !!height && height !== '眼睛高度';
/** 景別＋取景範圍＋鏡頭類型＋角度＋構圖，組成提示詞裡的「怎麼拍」那一段。 */
function framing(shot, l, withFrame = true) {
  const sp = spec(shot);
  const parts = [];
  const def = SIZES[sp.size];
  if (def) {
    parts.push(l === 'en' ? def.en : sp.size);
    // 「腰部以上入鏡」這類範圍是照人的身體說的：畫面裡只有器物、動物或異獸時不寫
    const body = def[`${l}Body`];
    if (body && bodySize(shot, sp) && !authoredCrop(shot)) {
      // Local foreground occluders and characters revealed later must not inherit this crop.
      const mixed = shot.cast.some(e => e.partial || e.enter_at !== undefined);
      parts.push(!mixed ? body : l === 'en' ? 'main subject only: ' + body :
        '僅主體' + body.replace(/^人物/u, ''));
    }
  } else if (sp.size) parts.push(pick(shot.size, l)); // 用詞表以外的寫法原樣放
  if (TYPES[sp.type]) parts.push(TYPES[sp.type][l]);
  else parts.push(pick(shot.type, l));
  if (sp.angle && !levelWithHeight(sp.angle, sp.height)) parts.push(ANGLES[sp.angle] ? ANGLES[sp.angle][l] : pick(shot.angle, l));
  if (sp.height) parts.push(heightWords(sp.height)?.[l] || pick(shot.height, l));
  if (sp.lens) parts.push(LENSES[sp.lens] ? LENSES[sp.lens][l] : pick(shot.lens, l));
  if (withFrame) parts.push(pick(shot.frame, l));
  return joinC(parts, l);
}
/** 表格顯示用：「過肩・近景（低機位・微俯）」。 */
function sizeLabel(shot, withAngle = false) {
  const sp = spec(shot);
  const s = [sp.type !== '單人' ? sp.type : '', sp.size].filter(Boolean).join('・') || zhOf(shot.size);
  const extra = [sp.height && sp.height !== '眼睛高度' ? sp.height : '', sp.angle && sp.angle !== '平視' ? sp.angle : '', sp.lens].filter(Boolean).join('・');
  return withAngle && extra ? `${s}（${extra}）` : s;
}
/** 拆開運鏡：前綴（緩慢、輕微）＋動作。寫成 {"zh","en"} 或用詞表以外的字串時當成自訂片段。 */
function parseCam(shot) {
  const raw = zhOf(shot.camera);
  if (shot.camera && typeof shot.camera === 'object') return { raw, custom: true, pre: [] };
  let base = raw;
  const pre = [];
  for (;;) {
    const k = Object.keys(MOVE_PREFIX).find((p) => base.startsWith(p) && base.length > p.length);
    if (!k) break;
    pre.push(k);
    base = base.slice(k.length);
  }
  const def = MOVES[base] || MOVE_VAGUE[base];
  return { raw, pre, base, def, vague: !MOVES[base] && !!MOVE_VAGUE[base], custom: !def };
}
const isStatic = (shot) => !zhOf(shot.camera) || parseCam(shot).base === '固定';

const REF_RE = /同上|同前(?:一鏡|一張|一個|面|述)|如前(?:所述|一鏡|面)|跟上一鏡一樣|same as above|as before|as above/i;
const TEXT_RE = /寫著|寫有|字樣|上面的字|that (says|reads)|text reading|with the words/i;
const SCREEN_RE = /畫面(的)?[左右]|鏡頭(的)?[左右]|螢幕[左右]|screen[- ](left|right)|frame[- ](left|right)|(left|right) of (the )?(frame|screen)/i;
const FAST_RE = /快速|迅速|急速|猛烈|劇烈|猛地|猛然|瞬間|飛快|狂奔|飛撲|暴衝|大幅|爆發|炸開|爆炸|噴發|\b(rapid(ly)?|violent(ly)?|sudden(ly)?|quick(ly)?|fast|dramatic(ally)?|bursts?|lunges?|dash(es)?|sprints?|slams?|whips?|explod(e|es|ing)|explosions?|erupts?)\b/i;
// 看起來是文字或數字的特效：工具寫不好，應該後製
const FX_TEXT_RE = /數字|文字|字樣|[大小]字|篆|進度條|\b(digits?|numbers?|text|letters?|words?)\b/i;
const SLOW_RE = /緩慢|慢慢|緩緩|慢速|\bslow(ly)?\b/i;
// 替後製留位置時說出空白是給什麼的：「給後製的數字」寫進提示詞，工具會試著把數字畫出來
// 配樂是畫外聲，只有觀眾聽得到；寫進 sound，原生音訊時會被當成畫內的聲音生成出來
const MUSIC_RE = /配[樂乐]|背景音[樂乐]|\b(?:bgm|background music|score|soundtrack)\b/i;
// 提醒用，不能憑其中一種語言、或只提及配樂就算已排除。原文不改寫。
function excludesScore(text) {
  const ban = /(?:不要|禁止|[請请]?勿|[無无]|[沒没]有|[別别]|不(?:用|需|再|含|帶|带|加|放|要|生成|使用))(?:再|另外|任何|添加|加上|加入|生成|使用|播放|放|加|的|\s)*(?:字幕\s*(?:[和或及、]|[與与])\s*)?(?:配[樂乐]|(?:背景)?音[樂乐]|BGM)|\b(?:no|without|omit|avoid|do not (?:add|include|generate|play))\s+(?:any\s+)?(?:subtitles?\s+(?:and|or)\s+)?(?:background\s+)?(?:music|score|soundtrack|bgm)\b/gi;
  const rest = text.replace(ban, '');
  return rest !== text && !MUSIC_RE.test(rest) && !/(?:加[上入]?|播放|改用)音[樂乐]|\b(?:add|play|include) (?:some )?music\b/i.test(rest);
}
// 場景裡一直在動的東西：天氣、火、霓虹、水、人群。只寫在時間與光線裡，影片裡就是凍住的
const AMBIENT_RE = /雨|雪|(?<!屏)風(?!格)|霧|煙|燭|爐火|火光|篝火|霓虹|瀑布|海浪|浪花|河水|溪水|人群|車流|\b(rain\w*|snow\w*|wind(?!ows?)\w*|fog\w*|mist\w*|smoke|candle\w*|fire\w*|neon|waves?|river|stream|crowds?|traffic)\b/i;
// ambient 寫到背景的人（賓客、路人、人群）：影片裡要有人在動，首幀卻要先有這些人（extras），否則相鄰鏡頭一下空、一下滿
const EXTRAS_RE = /賓客|客人|人群|人潮|路人|行人|群眾|觀眾|顧客|食客|乘客|旅客|同事|(?<![沒無])有人|人來人往|\b(people|crowds?|passers?-?by|pedestrians?|guests?|customers?|onlookers?|diners?|patrons?|commuters?|shoppers?|bystanders?|someone|somebody)\b/i;
// 負面詞擋掉背景的人：和 extras 衝突，工具會把臨時演員擦掉，或讓他們忽有忽無
const NEG_PEOPLE_RE = /多餘的?(人|路人)|多出(來的)?人|路人|行人|人群|背景(裡的)?人|其他人|陌生人|\b(extra (people|persons?|figures?|characters?)|additional (people|persons?|figures?)|crowds?|bystanders?|passers?-?by|background (people|figures|characters))\b/i;
const PROP_MOVE_RE = /收走|收起|收[進进]|拿走|拿起|拿出|抽出|放回|放下|塞[進进]|[遞递][給给]|交[給给]|[帶带]走|移走|滑出|掉下|掉落|落地|[滾滚][入出到]|不[見见]了|\b(pocket(s|ed)?|put away|picks? up|taken away|hands? over|puts? down|passes? to|drop(s|ped)?|falls?|rolls? (under|into|out))\b/i;
const ELLIPSIS_RE = /省略|略去|略過|跳剪|\b(ellipsis|elided|skip(?:s|ped)? over)\b/i;
const SPEECH_CUE_RE = /(?:末|最後(?:一個|一)?)(?:音節|字音)|尾音(?:落下|結束|落定)|\b(?:last|final) (?:syllable|spoken word)\b/i;

// 物件與動作須出現在同一句；「看著桌上的信」無法解釋信被收走。
function propEvidence(p, fields, moving = false) {
  const name = zhOf(p.name);
  const id = new RegExp(`(^|[^A-Za-z0-9])${p.id}(?![A-Za-z0-9])`);
  return fields.some((field) => langs.some((l) => rawPick(field, l).split(/[。；;\n]|\.(?:\s|$)/)
    .some((clause) => (id.test(clause) || (name && clause.includes(name))) && (!moving || PROP_MOVE_RE.test(clause)))));
}
// 暖光配上以冷色為主的 palette：同一句提示詞裡會打架
const WARM_LIGHT_RE = /暖|燭|燈籠|爐火|火光|夕陽|鎢絲|琥珀|橘黃|\b(warm|amber|candle\w*|lantern\w*|firelight|tungsten|golden)\b/i;
// 暖色系的色相：光是哪一種暖色，palette 或場景的光裡有沒有同一種。
// 暗紅的燈籠光配「點綴色是暗紅」相容；暖橘的風燈光配「褪色紅漆點綴」就不相容，橘色在 palette 裡沒有位置
const WARM_FAMILIES = {
  warm: /暖|\bwarm\w*/i,
  red: /紅|\b(red|crimson|scarlet|vermilion)\b/i,
  orange: /橘|橙|琥珀|\b(orange|amber)\b/i,
  yellow: /黃|金|\b(yellow|gold\w*|honey)\b/i,
};
const warmFamilies = (text) => Object.keys(WARM_FAMILIES).filter((k) => WARM_FAMILIES[k].test(text));
const WARM_COLOR_LIGHT_RE = /(暖|紅|橘|橙|琥珀|黃|金)[色黃紅橘]?的?(燈|燭|火)?光|\b(warm|red|orange|amber|yellow|golden)(-\w+)?\s+(\w+\s+)?(light|glow)\b/i;
/** 光的第一句是主光：「天花板的日光燈照下，保溫架透出一小片暖黃」的主光是冷的，暖黃只是陪襯。 */
const keyLight = (text) => String(text || '').split(/[，,；;。]/)[0];
/** palette 說「以冷色為主」：說明主色的那一句只有冷色、沒有暖色（「暗紅與青黑為主」是混色，不算）。 */
function coolDominant(text) {
  for (const clause of String(text || '').split(/[，,。.;；]/)) {
    if (!/為主|主導|主色|^\s*以|dominat|mostly|predominant/i.test(clause)) continue;
    const cool = /冷|藍|青|\b(cool|cold|blue|teal|grey-blue|blue-grey|slate)\b/i.test(clause);
    const warm = /暖|紅|橘|橙|金|黃|琥珀|赭|\b(warm|red|orange|gold\w*|amber|ochre|vermilion|yellow)\b/i.test(clause);
    if (cool && !warm) return true;
  }
  return false;
}
const POST_WORD_RE = /後製|後期|字幕|花字|\b(post[- ]?production|in post|captions?|subtitles?)\b/i;
// 工具寫不好字時，連「數字」「文字」也不要寫：工具會試著畫出來，而且畫得亂
const TEXT_WORD_RE = /數字|文字|\b(on-screen text|digits?)\b/i;
// 冷暖與主色：寫在風格鎖定句裡會加到每一張圖，夜戲、回憶、換了光線的鏡頭就會和光線打架
const HUE_RE = /[暖冷](色|調|光|[黃橘紅棕藍白灰青])|偏[青藍橘黃紅綠紫金暖冷]|[紅橙橘黃綠青藍紫金棕褐]色?[調系]|為主的.{0,4}色調|\b(warm|cool|cold)(er)?\b|\b(teal|amber|orange|golden|blue|red|green|purple|pink|yellow)(-\w+)?\b[^,]{0,25}\b(tones?|palette|tints?|cast|shadows?|grading|accents?)\b/i;
// 人與人身上的東西：寫進場景或機位的描述，會跑進沒有人物的場景定稿圖與機位背景圖
// 用身體部位說位置（「頭頂一線夜空」「腰部高度」）：沒有人的場景圖裡，工具可能把它讀成人的頭頂、腰
const BODY_POS_RE = /頭頂|腰部|齊腰|及腰高/;
// 「人的」只認寫到人身上的用法（「打亮門框與人的正面」）：「驚人的」「宜人的」「無人的」不算
const PERSON_RE = /臉|人物|人影|他的|她的|頭髮|肩膀|眼睛|身上|身後|身前|女子|男子|女人|男人|老人|少女|少年|孩子|(?<=^|[與和及跟在把讓從向對，、\s])人的|人的(?:正面|側面|側臉|背|身|肩|頭|手|眼|影子|輪廓|半邊|上半身)|\b(face|faces|his|her|hair|shoulders?|eyes|figure|person|people|man|woman|girl|boy)\b/i;
// 字面上有人、其實是地方或東西的詞：男子宿舍、洗臉台、老人院、hair dryer
const PERSON_OK_RE = /(男子|女子)(宿舍|學校|學院|中學|高中|監獄|浴室|廁所|更衣室|會館|會所)|洗臉[台檯盆]?|臉盆|老人(院|中心|之家|會)|少年(宮|院|隊)|\bhair[- ]?(dryers?|salons?|dresser'?s?)\b/gi;
// motion 裡寫到臉上的變化：眉、眼、嘴、笑、表情
const MOTION_FACE_RE = /眉|眼|嘴|唇|笑|表情|神情|視線|目光|咬|瞪|瞇|吞嚥|淚|\b(face|brows?|eyes?|mouth|lips?|smil\w*|frown\w*|jaw|grin\w*|wince\w*|squint\w*|blink\w*|swallow\w*|tears?|gaze\w*|glanc\w*)\b/i;
// 表情本身的變化（眉、嘴、笑）；眨眼、吞嚥、視線移動是臉上的微動作，不會改變表情
const EXPR_RE = /眉|嘴|唇|笑|表情|神情|咬|瞪|瞇|淚|哭|皺|\b(brows?|mouth|lips?|smil\w*|frown\w*|jaw|grin\w*|wince\w*|squint\w*|tears?|expression|sneer\w*|scowl\w*)\b/i;
/**
 * 片段（motion、end）有沒有寫到臉上的變化：預設連微動作也算，re 給 EXPR_RE 只看表情本身。
 * 先拿掉短稱與名字（「戴細框眼鏡的男子」的「眼」不算），再拿掉「臉朝」這類方向。
 */
function faceCue(v, re = MOTION_FACE_RE) {
  return langs.some((l) => {
    const txt = charList.flatMap(({ c, vs }) => [pick(c.tag, l), c.name, ...vs.map((x) => pick(x.tag, l))]).filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .reduce((t, tg) => t.split(tg).join(' '), pick(v, l))
      .replace(/臉(朝|轉|向)|turn(s|ing)? (his|her|their) face/g, '');
    return re.test(txt);
  });
}
// 背對鏡頭的局部入鏡：背影、只露後腦或後背
const BACK_RE = /後腦|背影|背對|後背|背部|\b(back of (his|her|their|the) head|from behind|back to the camera|(his|her|their) back\b)/i;
// 背對鏡頭時看不到的部位：臉、五官、表情、前襟
const UNSEEN_RE = /臉|眼|嘴|唇|眉|鼻|下巴|表情|神情|淚|笑|前襟|胸前|胸口|前胸|\b(face|eyes?|mouth|lips?|brows?|nose|chin|expression|tears?|smil\w*|chest|front of (his|her|their|the) \w+)\b/i;
/**
 * motion、end 寫到這個人看不到的部位：從他的短稱（或名字）往後讀到句號、分號或下一個人的短稱為止。
 * 「潑向〔她的短稱〕，酒液在白色西裝前襟上濺開」算她的前襟；短稱裡的字（「戴細框眼鏡的男子」的「眼」）不算。
 */
function unseenCue(h, vals) {
  for (const l of langs) {
    // 空字串要濾掉：indexOf('') 永遠是 0，下面的迴圈會停不下來
    const own = [...new Set([tagOf(h.c, h.v, l), pick(h.c.tag, l), h.c.name].filter(Boolean))].map((t) => String(t).toLowerCase()).filter(Boolean);
    const others = charList.flatMap(({ c, vs }) => [pick(c.tag, l), c.name, ...vs.map((x) => pick(x.tag, l))])
      .filter(Boolean).map((t) => String(t).toLowerCase()).filter((t) => t && !own.includes(t));
    for (const v of vals) {
      for (const seg of pick(v, l).toLowerCase().split(/[。；;]|\.\s/)) {
        for (const t of own) {
          for (let at = seg.indexOf(t); at >= 0; at = seg.indexOf(t, at + t.length)) {
            const rest = seg.slice(at + t.length);
            const stop = Math.min(rest.length, ...others.map((o) => rest.indexOf(o)).filter((k) => k >= 0));
            const m = UNSEEN_RE.exec(rest.slice(0, stop).replace(/眼鏡|glasses/g, ''));
            if (m) return m[0];
          }
        }
      }
    }
  }
  return '';
}
// 41：說話的人臉沒朝鏡頭、嘴被擋住：後配口型時對不上嘴型
const TURNED_RE = /回頭|轉頭|轉身|低頭|垂下頭|鞠躬|彎腰|背對|埋頭|\b(turn(s|ing|ed)? (away|around|back)|bow(s|ing|ed)?|looks? down|head down|back to)\b/i;
// 42：end 寫的是和首幀一樣的狀態，尾幀和首幀就一樣
const END_SAME_RE = /仍然|仍舊|依舊|依然|保持不變|又放回|放回原處|回到原位|\b(remains?|unchanged|stays the same)\b/i;
// 43：首幀的欄位寫了先後兩個動作，靜態的一張圖畫不出來
const SEQ_RE = /先[^。；;]{1,16}再|然後|接著|隨後|動了一下|\b(then|before|twitch(es|ing)?)\b/i;
// 相鄰接續鏡逐字沿用時才查省寫的先後動作；「身後」「後方」不是時序。
const HAND_SEQUENCE_RE = /(?<![身背向往前頸颈腦脑])(?:[後后]|再)(?:[左右雙双兩两]手|伸手|伸向|收回|改[為为]|放下|放開|拿起|握住|交出|落在|搭在|提|抽|攤|接)/u;
// 44：光源的名詞。機位看不到它，光卻寫成從它照過來，工具會把它畫進背景
const LIGHT_SOURCES = ['窗', '門', '吊燈', '檯燈', '壁燈', '路燈', '燈籠', '燭', '爐', '螢幕', '電視', '招牌', '霓虹', '天窗', 'window', 'door', 'lamp', 'chandelier', 'candle', 'fireplace', 'screen', 'neon', 'streetlight', 'lantern'];
const sourcesIn = (text) => LIGHT_SOURCES.filter((w) => (/^[a-z]/.test(w) ? new RegExp(`\\b${w}`, 'i').test(text) : text.includes(w)));
// ambient 裡要看得見才動得起來的東西（窗外的雨絲、晃動的燈罩）。只寫燈的光（「吊燈的光在杯子上閃動」）不算：光可以從畫面外來
const VISIBLE_WINDOW = /窗|[簾帘]|\b(windows?|curtains?)\b/i;
const WINDOW_EAVES = /窗外(?:的)?屋[簷檐]|\beaves\s+(?:just\s+)?(?:outside|beyond)\s+(?:(?:the|a)\s+)?window\b|\b(?:outside|beyond)\s+(?:(?:the|a)\s+)?window,?\s+(?:the\s+)?eaves\b/gi;
const AMBIENT_THINGS = [
  { name: '窗', re: VISIBLE_WINDOW, bg: VISIBLE_WINDOW },
  { name: '屋簷', re: /屋[簷檐]|\beaves\b/i, bg: /屋[簷檐]|\beaves\b/i, windowView: WINDOW_EAVES },
  { name: '燈', re: /燈(?!的?光)|燭(?!的?光)|\b(lamps?|lanterns?|candles?|chandeliers?)\b(?!'s (?:light|glow)| (?:light|glow))/i, bg: /燈|燭|\b(lamps?|lanterns?|candles?|chandeliers?)\b/i },
  { name: '霓虹招牌', re: /霓虹(?!的?(?:倒影|光|燈光))|招牌|\bneon\b(?! (?:reflections?|light|glow))/i, bg: /霓虹|招牌|\b(neon|signs?)\b/i },
  { name: '樹', re: /樹|\b(trees?|branches)\b/i, bg: /樹|\b(trees?|branches|foliage)\b/i },
];
// 「窗外屋簷」可以從入畫的窗看到。另一處獨立屋簷仍需出現在可見背景描述裡。
const unseenAmbientThings = (text, visible) => AMBIENT_THINGS.filter(({ re, bg, windowView }) => {
  if (bg.test(visible)) return false;
  const cues = windowView && VISIBLE_WINDOW.test(visible) ? text.replace(windowView, '') : text;
  return re.test(cues);
});
// 光從畫面哪一邊來：寫在機位的 desc（給人看）卻沒寫進 light，提示詞裡就沒有方向，近景臉上的主光左右隨機
const LIGHT_WORD_RE = /光|照[亮進過在射下來]|\b(light\w*|lit|sun\w*|glow\w*)\b/i;
const SIDE_RE = /[左右]|\b(left|right)\b/i;
/** 寫到光、又寫了左右的那一句；沒有就回傳空字串。 */
const lightSide = (text) => String(text || '').split(/[，,。.；;：:（）()]/).map((c) => c.trim()).find((c) => LIGHT_WORD_RE.test(c) && SIDE_RE.test(c)) || '';
// 手不在畫面裡的寫法：這種鏡頭不用驗收手指
const NO_HANDS_RE = /不在畫面|看不到|看不見|畫面外|out of (the )?frame|not visible|below the frame|out of shot/i;
// 手上拿著東西：道具編號，或拿、握、端、捏這類動詞（握拳不算）
const HOLD_RE = /\{P|拿|握(?!拳|成拳|緊拳)|端|捏|提著|抓|捧|拎|攥|夾著|舉著|\b(hold\w*|grip\w*|clutch\w*|carr(?:y|ies|ying)|pinch\w*|grasp\w*|cradl\w*)\b/i;

function hasTextInAllLanguages(value) {
  const present = text => typeof text === 'string' && Boolean(text.trim());
  return present(value) || (isObj(value) && langs.every(l => present(value[l])));
}

/** 檢查一段提示詞片段：語言是否齊全、有沒有指代、未知道具或要求可讀文字。 */
function checkFrag(where, v, required = false) {
  const empty = v == null || (typeof v === 'string' ? !v.trim() : !langs.some(l => typeof v?.[l] === 'string' && v[l].trim()));
  if (empty) {
    if (required) {
      const translated = isObj(v) && ['zh', 'en'].some(k => typeof v[k] === 'string' && v[k].trim());
      err(where, translated ? `必填，缺少所選語言 ${langs.join('、')} 的寫法` : '必填，但目前是空的');
    }
    return;
  }
  for (const l of langs) {
    if (v?.[l] === false && !required) continue;
    if (typeof v === 'object' && (typeof v[l] !== 'string' || !v[l].trim())) {
      warn(where, `提示詞語言包含 ${l}，但這一段沒有 ${l} 的寫法`);
      continue;
    }
    const s = pick(v, l);
    if (l === 'en' && typeof v === 'string' && CJK.test(s)) {
      warn(where, '提示詞語言包含 en，但這一段只有中文；請寫成 {"zh": "…", "en": "…"}');
    }
    const unknown = s.match(PROP_RE);
    const stray = [...new Set([...s.matchAll(/\{[^{}\n]{0,40}\}/g)].map((m) => m[0]))]
      .filter((x) => !/^\{[PF][0-9A-Za-z_-]*(?:[:：][^{}]+?)?\}$/.test(x) && !/^\{(n|ar|dur)\}$/.test(x));
    if (stray.length) warn(where, `有沒換掉的 ${stray.join('、')}，會原樣進提示詞；道具寫成 {P01}、特效寫成 {F01}（大寫的 P 或 F 加編號），有狀態寫成 {P01:拆開}，冒號後面要有狀態名稱`);
    if (unknown) err(where, `用了設定檔裡沒有的道具或特效編號，或沒有登記的狀態：${[...new Set(unknown)].join('、')}`);
    for (const m of rawPick(v, l).matchAll(PROP_RE)) {
      if(l==='zh'){
        const prefix=rawPick(v,l).slice(0,m.index).trimEnd();
        const count=/[一二三四五六七八九十兩两百千\d]+[個个只隻條条件枚本張张塊块棵粒支根把桿杆片幅床卷束盞盏對对雙双位名輛辆艘台口面]/u;
        const before=prefix.match(new RegExp(count.source+'$','u'))?.[0];
        const after=pick(m[0],l).match(new RegExp('^'+count.source,'u'))?.[0];
        if(before&&after)hint(where,'量詞緊鄰資產 '+m[0]+'，展開為「'+before+after+'…」。核對單複數，保留一處數量或改用無量詞的狀態描述。');
      }
      const d = m[1][0] === 'F' ? fxDefs.get(m[1]) : null;
      if (d && isPost(d)) warn(where, `${m[1]}（${d.name || '特效'}）是後製做的特效，不要寫進提示詞；在畫面上替它留位置，並寫在 post`);
    }
    if (REF_RE.test(s)) warn(where, '用了「同上／如前」之類的指代；每一鏡都要能單獨看懂，請直接寫出內容');
    if (NO_TEXT && TEXT_RE.test(s)) warn(where, '看起來要求畫面出現可讀文字；選定的工具寫不好字（tool_limits.text 是 false），請改成後製加字');
  }
}

/** 片段裡有沒有寫到人：人稱、身體部位，或任何角色的短稱。回傳碰到的字，沒有就回傳空字串。 */
function mentionsPerson(v) {
  for (const l of langs) {
    const s = pick(v, l).replace(PERSON_OK_RE, '');
    if (!s) continue;
    const m = PERSON_RE.exec(s);
    if (m) return m[0];
    for (const { c, vs } of charList) {
      for (const t of [pick(c.tag, l), ...vs.map((x) => pick(x.tag, l))]) if (t && s.toLowerCase().includes(t.toLowerCase())) return t;
    }
  }
  return '';
}

// 標明在畫面外的子句（「畫外白素逼他簽」「off-screen, the woman says…」）：寫到的人不在畫面裡，不算入鏡
const OFFSCREEN_CLAUSE_RE = /[^，。；、,;.]*(?:畫外|画外|off[- ]?screen|voice[- ]?over)(?:\s*[,，:：]\s*)?[^，。；、,;.]*/gi;
/** 動作裡有沒有寫到某個角色的名字或短稱：cast 是空的鏡頭，提示詞不會寫出那個角色。標明畫外的子句不算。 */
function mentionsCharacter(vals) {
  for (const l of langs) {
    for (const v of vals) {
      const s = pick(v, l).replace(OFFSCREEN_CLAUSE_RE, '').toLowerCase();
      if (!s) continue;
      for (const { c, vs } of charList) {
        for (const tg of [c.name, pick(c.tag, l), ...vs.map((x) => pick(x.tag, l))]) if (tg && s.includes(String(tg).toLowerCase())) return tg;
      }
    }
  }
  return '';
}
// 分鏡檔各層認得的欄位。寫錯名字或放錯層的欄位腳本不會用，寫在裡面的內容也不會進提示詞
const EP_KEYS = ['tool_profile', 'asset_usage', 'action_direction', 'director_supervision', 'story_link', 'film_review', 'review_points', 'episode', 'source_title', 'changes', 'plan', 'setups', 'shots', 'merges', 'keyframe_review'];
const PLAN_KEYS = ['id', 'scene', 'purpose', 'pov', 'beats', 'peak', 'blocking', 'mood', 'source_scene', 'omit_reason', 'director_choice'];
const SETUP_KEYS = ['id', 'scene', 'grid_cell', 'desc', 'bg', 'light', 'detail', 'extras', 'ambient', 'ambient_sound'];
const SHOT_KEYS = ['id', 'scene', 'beat', 'source', 'duration', 'setup', 'size', 'type', 'angle', 'height', 'lens', 'camera', 'speed', 'render', 'solid_color', 'link', 'transition', 'action', 'line', 'sound', 'ambient', 'ambient_sound', 'music', 'cast', 'props', 'fx', 'bg', 'extras', 'light', 'palette', 'frame', 'frame_checks', 'end', 'last_frame', 'tail_reason', 'video_inputs', 'keyframes', 'motion', 'video_beats', 'first_edit', 'refs', 'ref_roles', 'negative', 'risk', 'separate_generation', 'continuity', 'physical_continuity', 'keyframe_review', 'take_review', 'post', 'cut'];
const CAST_KEYS = ['char', 'facing', 'pos', 'gaze', 'hands', 'face', 'partial', 'reveal_in_end', 'enter_at'];
/** 不認得的欄位。名稱以 _ 開頭的當成給人看的備註，不檢查。 */
function checkKeys(where, obj, known, level = 'shot') {
  for (const k of Object.keys(obj)) {
    if (level === 'shot' && k === 'blocking_plan') continue; // Legacy source data can be retained.
    if (known.includes(k) || /^(_|\/\/|\$)/.test(k)) continue;
    const near = closest(k, known);
    const misplaced = level === 'shot' && CAST_KEYS.includes(k) ? `；${k} 是 cast 裡每個人的欄位，要寫在 cast 的那個人底下` : near ? `（是不是「${near}」？）` : '';
    warn(where, `不認得「${k}」這個欄位${misplaced}；腳本不會用它，寫在裡面的內容不會進提示詞。給自己看的備註，欄位名稱前面加底線（_note）`);
  }
}

/** 道具描述會被代入句子中間（「右手握著{P01}」），要是短的名詞短語，不能有逗號。 */
function checkPropPhrase(where, v, isState) {
  for (const l of langs) {
    const s = pick(v, l);
    if (!s) continue;
    if (/[，,；;]/.test(s)) (isState ? hint : warn)(where, `道具描述（${l}）有逗號；它會被代入句子中間（「右手握著{P01}」），逗號會把句子切斷。改寫成一個名詞短語，例如「一個封口翻起的白色信封」`);
    const n = l === 'zh' ? [...s.replace(/[\s、，,。；;：:「」]/g, '')].length : (s.match(/\S+/g) || []).length;
    const max = l === 'zh' ? 15 : 10;
    if (n > max) hint(where, `道具描述（${l}）有 ${n} ${l === 'zh' ? '字' : '個詞'}，超過 ${max}；代入句子後容易斷句或讀不通（「a lantern with paper panels and a top handle glowing」）。留下兩三個最能辨認的特徵`);
    // 英文的 with 片語在句尾：代入後後面再接位置或動作，就會黏到 with 後面那個名詞上
    if (l === 'en' && /\bwith\b/i.test(s)) hint(where, `道具描述（en）用了 with 片語；代入句子後，後面接的位置或動作會黏到錯的名詞上（「a sword with a round guard by the hilt」讀起來是護手在劍柄旁）。把特徵改成放在名詞前面的形容詞（「a battered square biscuit tin」「a plain-guarded steel sword」）`);
  }
}

// ---------- 建立索引並檢查設定檔 ----------
if (!P.style_lock) err('project.style_lock', '缺少風格鎖定句');
else checkFrag('project.style_lock', P.style_lock, true);
if (langs.some((l) => HUE_RE.test(pick(P.style_lock, l)))) {
  warn('project.style_lock', '風格鎖定句寫了冷暖或主色（例如「暖色調」「偏青藍」「blue-grey shadows」）。它會加到每一張圖，夜戲、回憶和換了光線的鏡頭都會和自己的光線打架。冷暖與主色移到場景的 palette，風格鎖定句只留畫風、線條、上色方式、飽和度與對比、質感');
}
// 頭身比寫在風格鎖定句，會跟著進道具圖和空景背景圖；具體的比例寫在人類角色的 look
if (langs.some((l) => /頭身|heads?[- ]tall/i.test(pick(P.style_lock, l)))) {
  warn('project.style_lock', '風格鎖定句寫了頭身比（「約七頭身」）；它會加到道具圖和沒有人的背景圖。風格鎖定句只寫「寫實比例」「Q 版比例」這類說法，具體的頭身比寫在每個人類角色的 look');
}
// 皮膚、臉寫在風格鎖定句：它也會加到道具圖與沒有人的空景，工具可能因此多畫一個人
{
  const skin = langs.map((l) => /膚|毛孔|臉|五官|\b(skin|pores?|faces?|complexion)\b/i.exec(pick(P.style_lock, l))?.[0]).find(Boolean);
  if (skin) warn('project.style_lock', `風格鎖定句寫到了「${skin}」；它會加到道具圖和沒有人的背景圖，寫到皮膚或臉可能多出一個人。膚質寫在角色的 detail，風格鎖定句只留媒材、質感、顆粒與飽和度`);
}
checkFrag('project.ref_syntax', P.ref_syntax);
checkFrag('project.video_ref_syntax', P.video_ref_syntax);
checkFrag('project.video_ref_video_syntax', P.video_ref_video_syntax);
checkFrag('project.video_ref_audio_syntax', P.video_ref_audio_syntax);
checkFrag('project.negative_global', P.negative_global);
if (NO_NEGATIVE && langs.some((l) => pick(P.negative_global, l))) {
  warn('project.negative_global', '選定的工具沒有負面詞欄位（tool_limits.negative 是 false），通用負面詞用不到；清空它，要避開的東西改寫成正面描述（「空蕩的街道」，不寫「沒有人」）');
}
// 影片專用的負面詞：閃爍、變臉、畫面抖動是影片才有的毛病，貼進圖像工具沒有用
checkFrag('project.negative_video', P.negative_video);
if (NO_NEGATIVE && langs.some((l) => pick(P.negative_video, l))) {
  warn('project.negative_video', '選定的工具沒有負面詞欄位（tool_limits.negative 是 false），影片負面詞用不到；清空它，要避開的東西改寫成正面描述（「畫面穩定，臉和手的形狀前後一致」）');
} else if (!NO_NEGATIVE && P.negative_video !== false && langs.some((l) => pick(P.negative_global, l)) && !langs.some((l) => pick(P.negative_video, l))) {
  hint('project.negative_video', '填了通用負面詞，還沒有影片專用的；影片有自己的毛病（閃爍、畫面抖動、臉部變形、肢體扭曲、人物變臉），寫在 negative_video，只會加到影片的負面詞');
}
checkFrag('project.speech_lang', P.speech_lang);
checkFrag('project.audio_suffix', P.audio_suffix);
checkFrag('project.video_suffix', P.video_suffix);
if (P.audio_suffix != null && !NATIVE_SOUND && langs.some((l) => pick(P.audio_suffix, l))) {
  hint('project.audio_suffix', `audio_suffix 只在聲音方案是「原生音訊」或「原生音效」時用得到；目前是「${P.audio_plan || '未填'}」，它不會進提示詞`);
}
const scoreGaps = NATIVE_SOUND ? langs.filter((l) => {
  const text = pick(P.audio_suffix, l);
  return text && !excludesScore(text);
}) : [];
if (scoreGaps.length) {
  hint('project.audio_suffix', `audio_suffix 沒有擋掉配樂的明確指令或另有衝突（${scoreGaps.join('、')}）。逐語言核對「不要背景音樂」或「no background music」；若有意保留配樂，確認跨鏡銜接`);
}
if (AUTO_CUT && langs.some((l) => pick(P.video_suffix, l)) && !langs.some((l) => /單一連續|一鏡到底|不切換鏡頭|single continuous|no (scene )?cuts|one continuous/i.test(pick(P.video_suffix, l)))) {
  hint('project.video_suffix', `${P.video_tool} 會自己把一段影片切成好幾個鏡頭，video_suffix 卻沒寫「單一連續鏡頭」；這份分鏡是一鏡一段生成，關掉工具的多鏡頭，或在 video_suffix 加上「單一連續鏡頭」`);
}
for (const p of propDefs.values()) {
  checkFrag(`${p.id}.desc`, p.desc, true);
  checkPropPhrase(`${p.id}.desc`, p.desc, false);
  checkFrag(`${p.id}.detail`, p.detail); // 只進道具圖，不代入句子，所以沒有逗號與長度限制
  for (const [k, sv] of Object.entries(p.states && typeof p.states === 'object' ? p.states : {})) {
    checkFrag(`${p.id}.states.${k}`, sv, true);
    checkPropPhrase(`${p.id}.states.${k}`, sv, true);
  }
}
for (const f of fxDefs.values()) {
  checkFrag(`${f.id}.desc`, f.desc, true);
  checkFrag(`${f.id}.motion`, f.motion);
  checkFrag(`${f.id}.light`, f.light);
  checkFrag(`${f.id}.detail`, f.detail); // 只進特效參考圖，不進鏡頭
  for (const [k, sv] of Object.entries(f.states && typeof f.states === 'object' ? f.states : {})) checkFrag(`${f.id}.states.${k}`, sv, true);
  const stNames = Object.keys(f.states && typeof f.states === 'object' ? f.states : {});
  for (const key of ['light', 'motion']) {
    const bySt = f[`${key}_states`];
    if (bySt == null) continue;
    if (typeof bySt !== 'object' || Array.isArray(bySt)) { err(f.id, `${key}_states 要寫成 {"狀態名稱": "描述"}`); continue; }
    for (const [k, sv] of Object.entries(bySt)) {
      if (!stNames.includes(k)) err(f.id, `${key}_states 的「${k}」不在 states 裡（有：${stNames.join('、') || '沒有分狀態'}）`);
      if (sv !== '') checkFrag(`${f.id}.${key}_states.${k}`, sv);
    }
  }
  // 有分狀態的發光特效：每個階段的亮度不一樣（淡痕不會照亮周圍），一段 light 套在所有狀態上，暗的那幾鏡也會被寫成在發光
  if (f.light && stNames.length > 1 && f.light_states == null && !isPost(f)) {
    hint(f.id, `有 ${stNames.length} 個狀態（${stNames.join('、')}），light 卻只有一段，每個狀態都會被寫成照亮周圍；不發光或比較暗的狀態在 light_states 另外寫（不發光寫空字串）`);
  }
  if (f.make && !MAKES.includes(f.make)) hint(f.id, `make 請填 ${MAKES.join('、')} 其中一個；目前當成「生成」`);
  if (NO_FAST && langs.some((l) => FAST_RE.test(pick(f.motion, l)))) {
    warn(`${f.id}.motion`, '特效的動態用了「爆發／炸開／瞬間」這類字眼，選定的工具做不好快速的動作（tool_limits.fast_motion 是 false）；寫成慢慢擴散、漂浮、明暗起伏，快速的爆發留給後製，或用閃白和反應鏡頭代替');
  }
  const texts = [f.desc, ...Object.values(f.states || {})];
  if (NO_TEXT && !isPost(f) && langs.some((l) => texts.some((t) => FX_TEXT_RE.test(pick(t, l))))) {
    warn(f.id, '這個特效看起來包含數字或文字，選定的工具寫不好字（tool_limits.text 是 false）；make 改成「後製」，或把文字的部分拆成另一個後製特效');
  }
}

// 角色類型：非人角色不一定穿衣服，也不一定有人的表情
const KINDS = ['人', '半人', '動物', '器物', '異獸'];
const NONHUMAN = new Set(['動物', '器物', '異獸']);
const kindOf = (c) => (KINDS.includes(c.kind) ? c.kind : '人');
// 形態的類型：半人的原形是一隻狐狸，取景、手、嘴唇、表情都要照狐狸處理。形態填了 kind 就用它，否則跟著角色
const kindOfForm = (c, v) => (KINDS.includes(v?.kind) ? v.kind : kindOf(c));
const PERSON_KINDS = new Set(['人', '半人']);
// 形態（造型變體）可以有自己的 look 與 tag：人形與原形長得完全不一樣
const lookOf = (c, v, l) => pick(v?.look, l) || pick(c.look, l);
const tagOf = (c, v, l) => pick(v?.tag, l) || pick(c.tag, l);
// 聲線：形態可以有自己的（狐妖的原形和人形聲音不同），沒有就用角色的
const voiceOf = (c, v, l) => pick(v?.voice, l) || pick(c.voice, l);
// 身高：形態自己的 stature → 角色的。有自己 look、或類型和角色不同的形態（半人的原形是異獸）不帶角色的身高，那是另一個身體
const statureOf = (c, v, l) => pick(v?.stature, l) || (pick(v?.look, l) || kindOfForm(c, v) !== kindOf(c) ? '' : pick(c.stature, l));
// 群體角色：一個編號代表一群長得差不多的人（「兩個蒙面黑衣人」），group 是人數。設定圖要畫成一群，不是「同一角色」
const groupOf = (c) => (Number.isInteger(Number(c.group)) && Number(c.group) >= 2 ? Number(c.group) : 0);
const PLURAL_RE = /^(兩|二|三|四|五|六|七|八|九|十|幾|數)(個|名|位)|^一(群|隊|排|夥)|^(two|three|four|five|six|several|a (group|pair|crowd|gang) of)\b/i;
// 頭像：人與半人的臉部特寫參考。全身設定圖裡臉太小，近景以內的鏡頭靠這一張
const hasFace = (c, v) => PERSON_KINDS.has(kindOfForm(c, v)) && !groupOf(c) && !rawPick(v?.look, langs[0]);

const chars = new Map(); // 角色編號或造型變體編號 -> { c, v }
const charList = [];
for (const c of bible.characters || []) {
  if (!c.id) { err('characters', '有角色缺少 id'); continue; }
  if (chars.has(c.id)) err(c.id, '角色編號重複');
  // name 是顯示用的文字；寫成清單或物件時，比對台詞說話者、動作裡的人名都會出錯（空字串還會讓比對停不下來）
  if (c.name != null && typeof c.name !== 'string' && typeof c.name !== 'number') {
    err(`${c.id}.name`, `name 是顯示用的角色名，要寫成文字（例如 "林晚"），目前是 ${JSON.stringify(c.name)}`);
    c.name = '';
  } else if (typeof c.name === 'number') {
    c.name = String(c.name);
  }
  if (c.kind != null && !KINDS.includes(c.kind)) hint(c.id, `kind「${c.kind}」不在分類裡（${KINDS.join('、')}），當成「人」處理`);
  const kind = kindOf(c);
  const vs = Array.isArray(c.variants) && c.variants.length
    ? c.variants
    : [{ id: c.id, label: '', outfit: c.outfit || '', state: '' }];
  charList.push({ c, vs });
  chars.set(c.id, { c, v: vs[0] });
  for (const v of vs) {
    if (!v.id) { err(c.id, '有造型變體缺少 id'); continue; }
    if (v.id !== c.id && chars.has(v.id)) err(v.id, '造型變體編號重複');
    chars.set(v.id, { c, v });
    if (v.kind != null && !KINDS.includes(v.kind)) hint(v.id, `kind「${v.kind}」不在分類裡（${KINDS.join('、')}），這個形態照角色的「${kind}」處理`);
    // 人與半人一定要寫服裝；動物、器物、異獸，或有自己 look 的形態，可以沒有
    checkFrag(`${v.id}.outfit`, v.outfit, !v.look && !NONHUMAN.has(kindOfForm(c, v)));
    checkFrag(`${v.id}.outfit_top`, v.outfit_top);
    checkFrag(`${v.id}.state`, v.state);
    checkFrag(`${v.id}.sheet`, v.sheet);
    checkFrag(`${v.id}.sheet_views`, v.sheet_views);
    checkFrag(`${v.id}.look`, v.look);
    checkFrag(`${v.id}.tag`, v.tag);
    checkFrag(`${v.id}.voice`, v.voice);
    checkFrag(`${v.id}.stature`, v.stature);
    checkFrag(`${v.id}.detail`, v.detail);
    if (v.look && !v.tag) warn(v.id, '這個形態有自己的 look，卻沒有自己的 tag；影片提示詞會用第一個形態的短稱指它，指到的樣子不對');
  }
  checkFrag(`${c.id}.look`, c.look, true);
  checkFrag(`${c.id}.marks`, c.marks);
  checkFrag(`${c.id}.expressions`, c.expressions);
  checkFrag(`${c.id}.voice`, c.voice);
  checkFrag(`${c.id}.stature`, c.stature);
  checkFrag(`${c.id}.detail`, c.detail);
  if (!c.tag) warn(`${c.id}.tag`, '缺少短稱（tag）；影片提示詞要用它來指這個角色');
  else checkFrag(`${c.id}.tag`, c.tag);
  if (c.group != null && !groupOf(c)) hint(c.id, `group 是這一群的人數，要填 2 以上的整數；目前的「${c.group}」當成單一角色處理`);
  if (!groupOf(c) && langs.some((l) => PLURAL_RE.test(pick(c.tag, l)))) {
    hint(c.id, `短稱「${zhOf(c.tag)}」是一群人，卻沒有填 group（人數）；設定圖會畫成「同一角色」的一個人。填 "group": 2 這樣的人數`);
  }
  if (NONHUMAN.has(kind) && !c.minor && !c.expressions) {
    hint(c.id, `${kind}角色沒有寫 expressions，預設的「平靜、微笑、難過、生氣」不適用，所以不產出表情組圖；寫成這個角色會用到的狀態（耳朵往後貼、尾巴膨起、燈光變亮），或設 minor`);
  }
}
// look 以「一隻」「一頭」「a cat」開頭，看起來不是人，kind 卻沒填：腳本照人處理，
// 鏡頭會要它的手和眉眼嘴，取景寫「胸部以上入鏡」，表情組圖畫成人的半身
// 「一頭蓬亂的短髮」「一隻眼睛蒙著眼罩」「一把年紀」是人
const NOT_HUMAN_LOOK_RE = /^\s*(?!一頭[^，,。；;]{0,8}?髮|[一兩]隻眼|一把年紀)(?:一|兩|三|幾)(?:隻|只|頭|條|匹|尾|把|盞|座|台|顆)|^\s*(?:an?|one)\s+(?:(?!with\b|and\b|in\b|of\b|holding\b|wearing\b)[\w'-]+\s+){0,3}?(?:cat|kitten|dog|puppy|fox|wolf|bird|crow|raven|owl|horse|snake|serpent|dragon|tiger|lion|bear|rabbit|mouse|rat|animal|creature|beast|monster|fish|deer|teapot|lantern|puppet|doll)s?\b/i;
for (const { c, vs } of charList) {
  const forms = [...(c.kind == null ? [{ v: null, id: c.id }] : []), ...vs.filter((v) => v.look && v.kind == null && PERSON_KINDS.has(kindOf(c))).map((v) => ({ v, id: v.id }))];
  for (const { v, id } of forms) {
    const m = langs.map((l) => NOT_HUMAN_LOOK_RE.exec(pick((v || c).look, l))?.[0].trim()).find(Boolean);
    if (!m) continue;
    hint(id, `${v ? '這個形態有自己的 look，' : ''}look 以「${m}」開頭，看起來不是人，卻沒有填 kind，${v ? `照角色的「${kindOf(c)}」處理` : '腳本當成「人」'}：鏡頭會要它的手和眉眼嘴，取景寫「胸部以上入鏡」${v ? '' : '，表情組圖畫成人的半身'}。${v ? '在這個形態填 kind（動物或異獸）' : '填 kind（動物、異獸、器物或半人）'}，見 skills/novel-to-storyboard/references/creatures-and-effects.md`);
  }
}
// 身高寫成相對的（比某某高一個頭）：設定圖和沒有那個人的鏡頭也會寫到他，工具可能多畫一個人
for (const { c, vs } of charList) {
  for (const [id, x] of [[c.id, c], ...vs.filter((v) => v.stature).map((v) => [v.id, v])]) {
    for (const l of langs) {
      const st = pick(x.stature, l);
      if (!st) continue;
      const other = charList.map((y) => y.c).filter((o) => o.id !== c.id).flatMap((o) => [tagOf(o, null, l), ...(o.variants || []).map((v) => pick(v.tag, l))]).find((t) => t && st.includes(t));
      if (other) { warn(`${id}.stature`, `身高提到了「${other}」；角色設定圖和沒有那個人的鏡頭也會寫到他，工具可能多畫一個人。只寫絕對身高（「身高約一百八十公分」），同框時腳本會把每個人的身高一起寫進去`); break; }
    }
  }
}
// 不同角色用了同一個短稱：影片提示詞與參考圖模式都靠短稱分辨人，兩個人會被當成同一個
for (const l of langs) {
  const byTag = new Map();
  for (const { c, vs } of charList) {
    for (const t of new Set([tagOf(c, null, l), ...vs.map((v) => tagOf(c, v, l))].filter(Boolean))) {
      if (!byTag.has(t)) byTag.set(t, new Set());
      byTag.get(t).add(c.id);
    }
  }
  for (const [t, ids] of byTag) {
    if (ids.size > 1) warn([...ids].join('、'), `短稱（${l}）都是「${t}」；提示詞靠短稱分辨人，兩個角色會被當成同一個。給每個人一個看得出差別的短稱（「左臉有疤的黑衣人」「矮壯的黑衣人」）`);
  }
}

function shotRefRole(shot, name) {
  const override = shot.ref_roles?.[name];
  if (override !== undefined) return override;
  const suffix = ' 設定圖';
  const variant = typeof name === 'string' && name.endsWith(suffix) ? chars.get(name.slice(0, -suffix.length))?.v : undefined;
  if (variant && langs.every((lang) => !rawPick(variant.sheet, lang))) return CHARACTER_SHEET_ROLE;
}
const CHARACTER_SHEET_ROLE = {
  use: { zh: '該造型的外貌、比例與衣著', en: 'the character’s appearance, proportions and outfit' },
  ignore: { zh: '設定圖的分格、比例線、色票、背景與站姿', en: 'the panel layout, alignment guides, colour swatches, backdrop and static pose' },
};
const scenes = new Map();
for (const s of bible.scenes || []) {
  if (!s.id) { err('scenes', '有場景缺少 id'); continue; }
  if (scenes.has(s.id)) err(s.id, '場景編號重複');
  scenes.set(s.id, s);
  checkFrag(`${s.id}.space`, s.space, true);
  checkFrag(`${s.id}.light`, s.light, true);
  checkFrag(`${s.id}.time`, s.time);
  checkFrag(`${s.id}.palette`, s.palette);
  checkFrag(`${s.id}.detail`, s.detail);
  checkFrag(`${s.id}.ambient`, s.ambient);
  checkFrag(`${s.id}.ambient_sound`, s.ambient_sound);
  // 環境的動態：時間、天氣、光源寫在首幀裡，影片提示詞卻沒寫它們在動，生成出來雨停在半空、燭火凍住
  const filmed = (Array.isArray(ep?.shots) ? ep.shots : []).some((x) => x && x.scene === s.id && !isStill(x));
  // 填 false 是刻意關掉，不算沒寫
  if (filmed && s.ambient !== false && !langs.some((l) => pick(s.ambient, l))) {
    const moving = langs.map((l) => AMBIENT_RE.exec(joinC([pick(s.time, l), pick(s.light, l), pick(s.space, l)], l))?.[0]).find(Boolean);
    if (moving) hint(`${s.id}.ambient`, `場景寫了「${moving}」，卻沒有 ambient；影片提示詞不會寫它在動，生成出來會凍住，背景像一張貼圖。寫一句這個場景一直在動的東西（「窗外的雨絲斜斜落下，竹燈罩輕輕晃動」），會接在這個場景每一鏡的影片提示詞裡（插入鏡頭與特寫除外）`);
  }
  if (filmed && NATIVE_SOUND && s.ambient_sound !== false && !langs.some((l) => pick(s.ambient_sound, l))) {
    hint(`${s.id}.ambient_sound`, '影片工具會生成聲音，場景卻沒寫 ambient_sound（一直都在的環境聲，例如「細雨打在屋簷上，遠處偶爾有車聲」）；每一鏡要自己在 sound 重寫，漏寫的那一鏡環境聲就斷了');
  }
  for (const k of ['space', 'light']) {
    const hit = mentionsPerson(s[k]);
    if (hit) warn(`${s.id}.${k}`, `場景的 ${k} 寫到了人（「${hit}」）；它會進到沒有人物的場景定稿圖，也會進每一鏡。人身上的光寫在各鏡的 light，人在哪裡寫在 pos，背景的路人與賓客寫在機位或鏡頭的 extras`);
  }
  {
    const w = langs.map((l) => [s.space, s.light, s.detail].map((v) => BODY_POS_RE.exec(pick(v, l))?.[0]).find(Boolean)).find(Boolean);
    if (w) hint(s.id, `場景描述用「${w}」說位置；場景定稿圖和每一鏡的背景都沒有固定的人，工具可能讀成人的${w}而多畫一個人。改寫成「上方」「天花板」「屋簷下」「離地約一公尺」`);
  }
  const detailHit = mentionsPerson(s.detail);
  if (detailHit) warn(`${s.id}.detail`, `場景的 detail 寫到了人（「${detailHit}」）；它會進到沒有人物的場景定稿圖，工具會多畫一個人。detail 只寫陳設、材質與磨損`);
  if (langs.some((l) => WARM_LIGHT_RE.test(pick(s.light, l)) && coolDominant(pick(s.palette, l)))) {
    hint(`${s.id}.palette`, '場景的光是暖光，palette 卻以冷色為主，這個場景每一鏡的提示詞都會打架；palette 改成只寫暗部偏什麼色、點綴色是什麼，和所有光都相容');
  }
  if (langs.some((l) => SCREEN_RE.test(pick(s.space, l)))) {
    warn(`${s.id}.space`, '場景描述用了「畫面左／右」；換個角度拍就會錯，請改寫成空間關係（例如「窗在沙發對面」），畫面位置留給每一鏡的 pos');
  }
}
// 同一個空間：space 一字不差的場景（同一地點換了時段，S01 傍晚、S02 深夜）。
// 後面的場景定稿圖拿第一個的定稿圖改光線與時間，日戲和夜戲的格局、窗型、家具才對得上
const spaceKey = (s) => rawPick(s.space, langs[0]).replace(/\s+/g, ' ').replace(/[，,。.；;\s]+$/u, '');
const sameSpaceBase = new Map(); // 場景編號 → 同一個空間裡排第一的場景
{
  const first = new Map();
  for (const s of scenes.values()) {
    const k = spaceKey(s);
    if (!k) continue;
    if (first.has(k)) { sameSpaceBase.set(s.id, first.get(k)); continue; }
    // 開頭一樣、後面不一樣：多半是同一個地方，但腳本認不出來
    const head = k.split(/[，,]/)[0];
    const near = head.length >= 4 && [...first.values()].find((o) => spaceKey(o).split(/[，,]/)[0] === head);
    if (near) hint(`${s.id}.space`, `space 的開頭和 ${near.id} 一樣（「${head}」），後面卻不一樣。同一個地方換了時段的話，space 要一字不差，腳本才會拿 ${near.id} 的場景定稿圖改光線與時間，兩張的格局與陳設才對得上；是不同的地方就不用管`);
    first.set(k, s);
  }
}

// 機位（分鏡檔的 setups）：同一場戲裡反覆使用的拍攝位置。背景寫一次，同機位的鏡頭共用
const setups = new Map();
for (const u of (ep && Array.isArray(ep.setups) ? ep.setups : [])) {
  checkKeys(u.id || '機位', u, SETUP_KEYS, 'setup');
  if (!u.id) { err('setups', '有機位缺少 id'); continue; }
  if (setups.has(u.id)) err(u.id, '機位編號重複');
  setups.set(u.id, u);
  if (!scenes.has(u.scene)) err(u.id, `機位的場景編號 ${u.scene ?? '（空）'} 不在設定檔裡`);
  if (!u.desc) warn(u.id, '機位缺少 desc（鏡頭在哪裡、朝哪裡拍、拍到誰的正面）；沒有它就看不出軸線有沒有守住');
  checkFrag(`${u.id}.bg`, u.bg, true);
  checkFrag(`${u.id}.light`, u.light);
  checkFrag(`${u.id}.detail`, u.detail);
  if (u.extras !== false) checkFrag(`${u.id}.extras`, u.extras);
  if (u.ambient !== false) checkFrag(`${u.id}.ambient`, u.ambient);
  if (u.ambient_sound !== false) checkFrag(`${u.id}.ambient_sound`, u.ambient_sound);
  if (!u.light && scenes.has(u.scene)) {
    const sc = scenes.get(u.scene);
    const unseen = langs.flatMap((l) => sourcesIn(pick(sc.light, l)).filter((w) => !new RegExp(w, 'i').test(`${pick(u.bg, l)} ${pick(u.detail, l)}`)));
    if (unseen.length) hint(u.id, `這個機位的背景看不到「${[...new Set(unseen)].join('、')}」，用的卻是場景的光（「${zhOf(sc.light)}」）；機位背景圖和這個機位的鏡頭都會照這句畫，工具可能在背景補出它。替這個機位寫自己的 light：只寫看得到的光，或寫成光從畫面外照進來`);
  }
  // 光從畫面哪一邊來只寫在 desc：desc 不進提示詞，近景臉上的主光左右隨機，相鄰鏡頭不連戲
  {
    const side = langs.map((l) => lightSide(pick(u.desc, l))).find(Boolean);
    if (side && !langs.some((l) => SIDE_RE.test(pick(u.light, l)))) {
      hint(u.id, `desc 寫了光從畫面哪一邊來（「${side}」），light 卻沒有寫方向；desc 只給人看，不進提示詞，臉上的主光會左右隨機，相鄰鏡頭接不上。把方向寫進這個機位的 light（「下午的陽光從畫面右側的落地窗斜照進來」），反打的機位寫相反的一邊`);
    }
  }
  for (const k of ['bg', 'light', 'detail']) {
    const hit = mentionsPerson(u[k]);
    if (hit) warn(`${u.id}.${k}`, `機位的 ${k} 寫到了人（「${hit}」）；它會進到沒有人物的機位背景圖。機位只寫從這個位置看到的空間與光，人身上的光寫在各鏡的 light，背景的路人與賓客寫在 extras`);
    const w = langs.map((l) => BODY_POS_RE.exec(pick(u[k], l))?.[0]).find(Boolean);
    if (w && !hit) hint(`${u.id}.${k}`, `機位的 ${k} 用「${w}」說位置；機位背景圖沒有人，工具可能讀成人的${w}而多畫一個人。改寫成「上方」「天花板」「離地約一公尺」`);
  }
}

// ---------- 提示詞組合 ----------
const isPartialText = (e) => e.partial && e.partial !== true;
/** 這一鏡要不要寫身高：兩個以上完整入鏡的角色，而且景別寬到看得到身體（中景以外）。 */
/**
 * 這個人在這一鏡看得到身體：完整入鏡的人；或是中全景以上的寬鏡頭裡，用 partial 寫的背影與局部人物。
 * 群像的遠景常把配角寫成 partial（「矮壯的蒙面人跨進門」），他們其實全身入鏡，身高一樣要寫。
 */
const bodyShown = (entry, shot) => chars.has(entry.char) && (!entry.partial || (entry.partial === true && (SIZE_RANK[spec(shot).size] ?? Infinity) <= SIZE_RANK['中全景']));
const showStature = (shot) => (shot.cast || []).filter((e) => bodyShown(e, shot)).length >= 2
  && (SIZE_RANK[spec(shot).size] ?? Infinity) <= SIZE_RANK['中景'];
/** 片段拆成子句（中文的逗號、頓號、分號；英文的逗號、分號）。 */
const clausesOf = (text, l) => String(text || '').split(l === 'en' ? /\s*[,;]\s*/ : /[，、；]/).map((x) => x.trim()).filter(Boolean);
// 臉和頭上的部位：記號寫在這裡、又分左右時，朝向會讓它看不到
const SIDE_PART_RE = /耳|頰|臉|眉|眼|鬢|額|太陽穴|下巴|顎|頸|脖|嘴角|唇|鼻|\b(ears?|cheeks?|face|brows?|eyebrows?|eyes?|temples?|jaw|chin|neck|lips?|nose|mouth)\b/i;
/**
 * 這一鏡看不到的記號（marks 的子句）：臉朝畫面右（半側或正側）時看到的是右側，左邊的記號在另一側；朝左相反；
 * 背對鏡頭時臉上的記號都看不到。寫進提示詞，工具會把它畫到看得見的那一側，鏡頭之間左右亂跳。
 */
const BACK_PART_RE = /後頸|後腦|背|肩胛|\b(nape|back of (?:his|her|their|the) (?:neck|head)|shoulder ?blades?|(?:his|her|their|the) back)\b/i;
function hiddenMarks(c, entry, l) {
  const f = zhOf(entry.facing);
  const dir = FACINGS[f]?.dir;
  if (!dir && f !== '背面') return [];
  const far = dir === '右' ? '左' : '右';
  const sideOf = (x) => {
    const left = l === 'en' ? /\bleft\b/i.test(x) : x.includes('左');
    const right = l === 'en' ? /\bright\b/i.test(x) : x.includes('右');
    return left && !right ? '左' : right && !left ? '右' : '';
  };
  // 背對鏡頭只拿掉臉前方的記號；後頸、後腦、背上、肩胛的記號正好看得到
  return clausesOf(pick(c.marks, l), l).filter((x) => SIDE_PART_RE.test(x) && (dir ? sideOf(x) === far : !BACK_PART_RE.test(x)));
}
/** 這一鏡寫進提示詞的記號：看不到的那一側拿掉。 */
function marksFor(c, entry, l) {
  const all = pick(c.marks, l);
  const hidden = hiddenMarks(c, entry, l);
  return hidden.length ? clausesOf(all, l).filter((x) => !hidden.includes(x)).join(T[l].sep) : all;
}
/**
 * 參照編號標在哪裡（混合模式的外貌、局部入鏡的片段）：第一個說出「是誰、是什麼」的子句後面。
 * 標在第一個逗號後面，遇到「二十五歲左右，戴著細框眼鏡的男性」「a tall, thin man」會像只在說前半；標在最後又像只在說最後一句。
 * 規則：用逗號切開，前面只有年齡、身材或形容詞的片段（「二十五歲左右」「身材高大」「a tall」）併進下一段，最多看三段；
 * 英文的主體後面直接接 in、with 這類介系詞時（「a large hand in a raincoat sleeve」），標在介系詞前面。
 */
const ZH_LEAD_RE = /(歲|左右|上下|出頭)$|^(身材|個子|身形|體型)/;
const EN_LEAD_RE = /^(?:(?:a|an|the)\s+)?(?:\S+\s+)?(?:tall|short|thin|slim|slender|lean|stocky|plump|heavyset|wiry|small|little|big|large|huge|giant|tiny|old|young|elderly|pale|dark|fair|sleek|frail|stout|burly|petite|gaunt|lanky|muscular|chubby|skinny|middle-aged|handsome|pretty|beautiful|weathered|black|white|grey|gray|brown|red|blond|blonde|[a-z]+-(?:haired|eyed|skinned|shouldered|aged|built|faced))$/i;
const EN_HEAD_RE = /^((?:a|an|the|one|two|three|four|five|six|several|some|\d+)\s.*?)(?=\s(?:in|with|wearing|holding|gripping|carrying|reaching|on|at|from|under|behind|beside|near|by|against)\s)/i;
const clauses = (text, l) => String(text || '').split(l === 'en' ? /,\s*/ : '，');
function subjectEnd(parts, l) {
  const lead = l === 'en' ? EN_LEAD_RE : ZH_LEAD_RE;
  let k = 0;
  while (k < Math.min(parts.length, 3) - 1 && lead.test(parts[k].trim())) k++;
  return lead.test(parts[k].trim()) ? 0 : k;
}
function refAfterSubject(text, l, tag) {
  const parts = clauses(text, l);
  if (tag) {
    const k = subjectEnd(parts, l);
    const m = l === 'en' ? EN_HEAD_RE.exec(parts[k]) : null;
    parts[k] = m ? `${m[1]}${tag}${parts[k].slice(m[1].length)}` : parts[k] + tag;
  }
  return parts.join(T[l].sep);
}
// 局部入鏡的是影子或剪影：沒有顏色與質感可以借，只借輪廓
const SHADOW_RE = /影子|剪影|黑影|silhouette|shadow/i;
const isShadow = (entry) => langs.some((l) => {
  const parts = clauses(strip(pick(entry.partial, l)), l);
  return SHADOW_RE.test(parts.slice(0, subjectEnd(parts, l) + 1).join(' '));
});
// gaze 在場記有欄名，併入人物描述後，裸露的目標會被讀成另一個主體或道具。
// 保留來源的動詞、閉眼、朝向與不可見狀態，只替單獨的中文落點補動詞。
function gazePrompt(entry,l,tok) {
  const text=pick(entry.gaze,l,tok);
  if (!text || l!=='zh' || entry.partial) return text;
  const raw=strip(rawPick(entry.gaze,l));
  if (!raw || /[，,。；;：:！？\n]|視|视|目光|眼|瞳|眸|看|望|盯|瞥|瞟|瞧|瞪|瞄|凝|掃|扫|追|找|搜尋|搜寻|失焦|聚焦|放空|[閉闭]合|睜|睁|[沒没無无不未別别勿]|[臉脸]埋|抬頭|抬头|低頭|低头|轉頭|转头/u.test(raw)) return text;
  if (/^(?:仍|稍|略|正|背|側|侧|垂)?(?:向|朝|迎|斜向|落在|落到|指向|移向|轉向|转向)|^(?:[臉脸頭头]|下巴|鼻尖|背部).{0,5}[向朝]/u.test(raw)) return text;
  if (/^(?:[左右上下][移轉转偏斜翻]|[左右]顧|[左右]顾|[遠远近]眺|[側侧]身|背[對对]|[轉转]身|[正微略]?[仰俯]|停在|定在|對準|对准|游移|遊移|避開|避开|移開|移开)|[躲閃闪]|茫然|渙散|涣散|呆滯|呆滞/u.test(raw)) return text;
  const target=/^(?:[畫画]面?|[鏡镜框場场][內内外]|[左右上下]|[遠远近]方|面前|身[旁前後后]|[手懷怀][中裡里]|前[景排方]|中[景間间央]|[後后][景排方])|的[\p{Script=Han}]{1,6}$|(?:同伴|同事|男子|女子|男人|女人|老人|孩子|[隊队]友|[對对]手|[門门]口|空[處处位]|[側侧方邊边]|[內内裡里]|之[間间]|掌心|胸口|肩頭|肩头|[左右]肩|手腕|[檯台]面)$|^\{[CPF]\d+/u;
  if (/^[左右上下](?:挑|抬|揚|扬|滑|垂|收|落|壓|压|挪|浮|沉)|^(?:垂下|垂著|垂着|斂下|敛下|上翻|下垂)/u.test(raw)) return text;
  if (target.test(raw)) return '目光投向'+text;
  // 短語既可能是未識別的物件，也可能是靜止狀態。保留視線欄的語義，不補一個轉眼動作。
  return /^[\p{Script=Han}]{1,12}$/u.test(raw)?'視線：'+text:text;
}

/**
 * 一個入鏡角色：外貌與造型 ＋ 走位。
 * 參考圖模式（tok 有這個造型的設定圖）：外貌改成「圖1中的＋短稱」，長相交給參考圖，文字不再重複，免得兩邊互相拉扯。
 */
function subject(entry, shot, l, withBlocking = true, tok = null, fit = null, identity = '') {
  const hit = chars.get(entry.char);
  if (!hit) return '';
  const { c, v } = hit;
  const outfit = framedOutfit(v, entry, shot, l);
  const t = tok && tok.get(v.id);
  // 兩個人以上同框、而且看得到身體時才寫身高，生成工具才不會把所有人畫得一樣高
  const tall = bodyShown(entry, shot) && showStature(shot) ? statureOf(c, v, l) : '';
  let base;
  // 只入鏡一部分：直接寫看得到的那一部分。參考圖只借顏色與質感（影子、剪影只借輪廓），免得工具照整張設定圖畫出整個人；
  // 編號標在第一個子句後面，不黏在片段最後的道具上
  const ft = tok && !entry.partial ? tok.get(`face:${c.id}`) : null;
  if (isPartialText(entry)) base = [refAfterSubject(strip(pick(entry.partial, l, tok)), l, t ? (isShadow(entry) ? T[l].refShape(t) : T[l].refPart(t)) : ''), tall];
  else if (identity && !entry.partial) base = [identity, pick(v.state, l), marksFor(c, entry, l)];
  else if (t && REF_MODE) base = [T[l].refWho(t, tagOf(c, v, l) || lookOf(c, v, l)) + (ft ? T[l].refFace(ft) : ''), tall];
  else if (entry.partial === true) base = [tagOf(c, v, l) + (t ? T[l].refSee(t) : ''), tall, outfit]; // 背影、前景虛焦：不寫臉部細節與狀態
  else {
    // 混合模式：參照標在外貌說出是誰的那一句後面（「五十歲左右的男性（參照圖2），國字臉⋯」），一看就知道整個人對應哪一張，不會像只在說最後那一句
    base = [refAfterSubject(strip(lookOf(c, v, l)), l, (t ? T[l].refSee(t) : '') + (ft ? T[l].refFace(ft) : '')), tall, outfit, pick(v.state, l), marksFor(c, entry, l)];
  }
  const facing = isPartialText(entry) ? '' : (FACINGS[zhOf(entry.facing)]?.[l] || pick(entry.facing, l));
  // 表情：有表情組圖的指稱就接在後面；中景以內看得清楚臉，表情提前到朝向後面，排在最後容易被工具忽略
  const et = tok && !entry.partial ? tok.get(`expr:${c.id}`) : null;
  // 文字生影片的影片提示詞（fit）：和嘴唇那一句、motion 寫的眼睛變化打架的子句拿掉（faceFit）
  const own = strip(pick(entry.face, l, tok));
  const fitted = fit ? faceFit(entry, own, l, fit.mp, fit.eyes, fit.gazes) : own;
  const face = fit && !fitted ? '' : joinC([fitted + (et ? T[l].refExpr(et) : '')], l);
  const faceFirst = UPPER_BODY.has(spec(shot).size);
  const block = withBlocking
    ? (faceFirst
      ? [facing, face, pick(entry.pos, l, tok), gazePrompt(entry, l, tok), pick(entry.hands, l, tok)]
      : [facing, pick(entry.pos, l, tok), gazePrompt(entry, l, tok), pick(entry.hands, l, tok), face])
    : [];
  return joinC([...base, ...block], l);
}
const setupOf = (shot) => (shot.setup ? setups.get(shot.setup) : null) || {};
/** 這一鏡有機位背景圖可以掛（機位編號在 setups 裡）；沒有就掛場景定稿圖。 */
const hasPlate = (shot) => !!(shot.setup && setups.has(shot.setup));
/**
 * 光線：這一鏡的 light → 機位的 light → 場景的光線；場景的時間與天氣（time）不管光有沒有覆寫都接在後面，熄了燈還是深夜、還在下雨。
 * 插入、特寫、大特寫看不到環境：場景的光只帶第一句（主光），「門外的走廊較暗」這類遠處的描述不帶，工具才不會為了它把取景拉遠。
 */
const sceneLight = (shot, sc, l) => (isTight(shot) ? strip(keyLight(pick(sc.light, l))) : pick(sc.light, l));
const lightOf = (shot, sc, l) => joinC([pick(shot.light, l) || pick(setupOf(shot).light, l) || sceneLight(shot, sc, l), pick(sc.time, l)], l);
/** 色彩：這一鏡的 palette → 場景的 palette。冷暖與主色放這裡，不放風格鎖定句。 */
const paletteOf = (shot, sc, l) => pick(shot.palette, l) || pick(sc.palette, l);
const videoPaletteOf = (shot, sc, l) => compactVideoView(shot) ? pick(shot.palette, l) : paletteOf(shot, sc, l);
/** 背景：這一鏡的 bg → 機位的 bg → 整段場景描述（只適合全景以上）。參考圖模式下註明參照哪一張背景圖。 */
function bgOf(shot, sc, l, tok = null) {
  const own = pick(shot.bg, l, tok);
  const b = own || pick(setupOf(shot).bg, l, tok) || pick(sc.space, l, tok);
  if (!tok || !tok.has('bg')) return b;
  // 沒有機位、這一鏡自己寫了 bg：掛的是場景定稿圖，那是另一個取景的全景，照抄它的構圖會在反打、近景背後補出不該有的牆。只借色調與材質
  if (own && !hasPlate(shot)) return strip(b) + T[l].refTone(tok.get('bg'));
  return REF_MODE ? T[l].refBg(tok.get('bg'), strip(b)) : strip(b) + T[l].refBgTag(tok.get('bg'));
}
/**
 * 背景的臨時演員（賓客、路人、人群）：這一鏡的 extras → 機位的 extras；填 false 表示這裡沒有。
 * 只進首幀（文字生影片時進影片提示詞），不進機位背景圖與場景定稿圖：背景圖要能給沒有路人的鏡頭共用。
 */
function extrasOf(shot, l, tok = null) {
  for (const o of [shot, setupOf(shot)]) {
    if (o.extras === false) return '';
    const v = pick(o.extras, l, tok);
    if (v) return v;
  }
  return '';
}
// 這一鏡的特效（shot.fx）：後製的特效不進提示詞，只列在備註裡
const fxIn = (shot) => (Array.isArray(shot.fx) ? shot.fx : []).map((e) => ({ e, d: fxDefs.get(e?.id) })).filter((x) => x.d);
const fxGen = (shot) => fxIn(shot).filter((x) => !isPost(x.d));
/** 特效參考圖的指稱鍵：有登記的狀態用那個狀態的圖（F02:半開），和道具一樣；同一個特效的兩個狀態是兩張圖。 */
const fxKey = (e, d) => (e.state && hasState(d, e.state) ? `${d.id}:${e.state}` : d.id);
/** 特效的樣子：外觀（或那個狀態的外觀）＋ 在畫面哪裡。 */
const fxLooks = (shot, l, tok = null) => fxGen(shot).map(({ e, d }) => joinC([
  strip(looksOf(d, e.state, l)) + (tok && tok.has(fxKey(e, d)) ? T[l].refTag(tok.get(fxKey(e, d))) : ''),
  pick(e.pos, l, tok),
], l));
/**
 * 特效在某個狀態下的某個欄位（light 或 motion）：這一鏡的 fx[] 覆寫 → 設定檔的 <欄位>_states[狀態] → 設定檔的欄位。
 * 這一鏡寫 false、或 <欄位>_states 裡那個狀態寫空字串，表示這個狀態不發光／不動（印記還是淡痕時不會照亮周圍）。
 */
function fxField(e, d, key, l) {
  if (e[key] === false) return '';
  if (e[key]) return pick(e[key], l);
  const byState = d[`${key}_states`];
  if (e.state && byState && typeof byState === 'object' && Object.prototype.hasOwnProperty.call(byState, e.state)) return pick(byState[e.state], l);
  return pick(d[key], l);
}
/** 會發光的特效照亮周圍：接在這一鏡的光線後面。 */
const fxLights = (shot, l) => fxGen(shot).map(({ e, d }) => fxField(e, d, 'light', l));
/** 特效怎麼動：接在這一鏡的 motion 後面。會動又會發光的特效，光也要跟著動，否則照在臉上的光是死的；motion 已經寫到光就不重複。 */
const fxMotions = (shot, l) => fxGen(shot).map(({ e, d }) => {
  const m = fxField(e, d, 'motion', l);
  const glow = m && fxField(e, d, 'light', l) && !/光|light|glow/i.test(m) ? T[l].fxGlow : '';
  return joinC([m, glow], l);
});
/** 一層一層找：這一鏡 → 機位 → 場景。這一鏡或機位填 false 表示這裡沒有。 */
function layered(shot, key, l, withScene = true) {
  for (const o of [shot, setupOf(shot), withScene ? scenes.get(shot.scene) || {} : {}]) {
    if (o[key] === false) return '';
    const v = pick(o[key], l);
    if (v) return v;
  }
  return '';
}
/** 插入鏡頭、特寫與大特寫：通常看不到環境。 */
const isTight = (shot) => spec(shot).type === '插入' || ['特寫', '大特寫'].includes(spec(shot).size);
const compactVideoView = shot => videoBeats(shot).length > 0 && (isTight(shot) || spec(shot).size === '近景');
/**
 * 環境的動態（雨絲、燭火、霓虹、人群）：接在影片提示詞裡，背景才不會凍住。
 * 插入鏡頭與特寫不套用場景這一層，免得工具為了畫出雨絲多加一扇窗；機位或這一鏡寫了才用。
 */
const ambientOf = (shot, l) => layered(shot, 'ambient', l, !isTight(shot) && !compactVideoView(shot));
/** 這一鏡聽得到的聲音：一直都在的環境聲＋這一鏡自己的音效。 */
const soundOf = (shot, l) => joinC([layered(shot, 'ambient_sound', l), pick(shot.sound, l)], l);
/** 人或半人的身體：看這一鏡入鏡的形態（半人的原形是動物時不算）。編號不在設定檔裡的不算。 */
const isPerson = (e) => { const h = chars.get(e.char); return !!h && PERSON_KINDS.has(kindOfForm(h.c, h.v)); };
// 表情延續句裡和這一鏡其他句子打架的子句：
// 嘴唇的樣子（原生音訊說話的人要開口；後配口型與不說話的人另有一句要嘴唇閉合），以及 motion、end 寫了變化的眼睛
const MOUTH_PART_RE = /唇|嘴(?!角)|齒|牙|\b(mouth|lips?|teeth)\b/i;
const MOUTH_CORNER_RE = /嘴角|\bcorners? of (?:his|her|their|the) mouth\b/gi; // 嘴角上揚是笑，不是嘴唇開合
const LIPS_OPEN_RE = /張|開|露出|咧|\b(parted|open\w*|agape|gaping|bared)\b/i;
const EYE_PART_RE = /眼(?!鏡)|睛|瞳|眸|睫|\b(eyes?|eyelids?|lashes|pupils?|gaze|stare|staring)\b/i;
// motion、end 寫到眼睛本身的變化（睜眼、閉眼、眼眶紅了、眼神暗下來）；眨眼、抬眼、眼神放低、「看了一眼」只是視線，眼睛的樣子沒有變
// 「閉」前面是關、封、倒、密時是門窗或店，不是眼睛（「身後的門慢慢關閉」）
const EYE_CHANGE_RE = /睜|(?<![關封倒密])閉(?!嘴|唇|合|上嘴)|眼(?:睛|皮|眶|角|圈)?[^，。；;、]{0,4}?(?:紅|濕|泛|湧|含淚|垂下|半闔|合上|張大|撐大)|眼神[^，。；;、]{0,3}(?:暗|亮|冷|軟|空|變|沉|狠|銳|柔)|\b(?:open\w*|clos\w*|shut\w*|narrow\w*|widen\w*|squeez\w*)\b[^,.;]{0,24}\beyes?\b|\beyes?\b[^,.;]{0,24}\b(?:open\w*|clos\w*|shut\w*|narrow\w*|widen\w*|well\w*|water\w*|fill\w*)/i;
const NOT_EYE_CHANGE_RE = /眨[^，。,.；;眼]{0,4}眼(?:睛)?|[看瞥瞄望掃瞧][^，。,.；;]{0,8}?一眼|\bblink\w*(?: (?:his|her|their) eyes)?/gi;
const eyeChange = (s) => EYE_CHANGE_RE.test(s.replace(/眼鏡|glasses/g, '').replace(NOT_EYE_CHANGE_RE, ''));
/**
 * motion、end 寫了誰的眼睛變化（角色編號的 Set）：每一段歸給前面最近寫到的那個人（短稱或名字），
 * 跨句延續，英文的「…at 〔她的短稱〕; the tall slim woman shuts her eyes」也算她的。
 * 開頭還沒寫到任何人的那一段算每個人的（'*'）。
 */
const gazeChange = (s) => /(?:眼神|視線|目光|瞳孔)[^，。；;]{0,10}(?:轉|移|改|換|挪|落向|落到|離開)|\b(?:shift|move|turn|avert|redirect)\w*\b[^,.;]{0,20}\b(?:gaze|eyes)\b/i.test(s);
const STATIC_GAZE_RE = /兩眼看同一點|(?:目光|視線|眼神)[^，。；;]{0,8}(?:不動|不變|定住|固定)|\b(?:steady|fixed|unchanging) (?:gaze|eyeline)\b|\b(?:gaze|eyeline) (?:stays|remains) fixed\b/i;
const lineCues = shot => Array.isArray(shot.line?.cues) ? shot.line.cues : [];
const cueAction = cue => NATIVE_AUDIO ? cue?.action : cue?.dub_action ?? cue?.action;
const videoBeats = shot => Array.isArray(shot.video_beats) ? shot.video_beats : [];
const motionTextValues = shot => videoBeats(shot).length ? videoBeats(shot).map(beat => beat?.text) : [shot.motion];
const motionTextParts = shot => [...motionTextValues(shot), ...lineCues(shot).map(cueAction), shot.end];
function openingMotion(shot) {
  const [first] = videoBeats(shot);
  return first ? (first.at == null || first.at === 0 ? first.text : undefined) : shot.motion;
}
function eyeChangers(shot, changes = eyeChange) {
  const out = new Set();
  for (const l of langs) {
    const names = charList.flatMap(({ c, vs }) => [pick(c.tag, l), c.name, ...vs.map((x) => pick(x.tag, l))]
      .filter(Boolean).map((t) => [String(t).toLowerCase(), c.id]).filter(([t]) => t)) // 空字串會讓 indexOf 停不下來
      .sort((a, b) => b[0].length - a[0].length);
    for (const v of motionTextParts(shot)) {
      const txt = pick(v, l).toLowerCase();
      const hits = [];
      for (const [t, id] of names) {
        for (let at = txt.indexOf(t); at >= 0; at = txt.indexOf(t, at + t.length)) {
          if (!hits.some((h) => at < h.end && at + t.length > h.at)) hits.push({ at, end: at + t.length, id });
        }
      }
      hits.sort((a, b) => a.at - b.at);
      if (changes(txt.slice(0, hits.length ? hits[0].at : txt.length))) out.add('*');
      hits.forEach((h, k) => { if (changes(txt.slice(h.end, k + 1 < hits.length ? hits[k + 1].at : txt.length))) out.add(h.id); });
    }
  }
  return out;
}
/**
 * 表情（face）裡和這一鏡其他句子打架的子句拿掉：說話的人的嘴唇（原生音訊要開口）、要閉嘴的人張開的嘴、
 * motion 或 end 寫了這個人的眼睛變化時的眼睛。圖生影片的表情延續句與文字生影片的影片提示詞共用；首幀圖照舊寫完整的 face。
 */
function faceFit(e, text, l, mp, eyes, gazes) {
  const parts = clausesOf(text, l);
  const id = chars.get(e.char)?.c.id;
  const eyed = eyes.has('*') || eyes.has(id);
  const keep = parts.filter((x) => {
    const lips = x.replace(MOUTH_CORNER_RE, '');
    if (eyed && EYE_PART_RE.test(x)) return false;
    if ((gazes?.has('*') || gazes?.has(id)) && STATIC_GAZE_RE.test(x)) return false;
    if (mp.talking.includes(e) && MOUTH_PART_RE.test(lips)) return false;
    return !(mp.closed.includes(e) && MOUTH_PART_RE.test(lips) && LIPS_OPEN_RE.test(lips));
  });
  return keep.length === parts.length ? text : keep.join(T[l].sep);
}
function videoPersonLabel(shot, cast, l) {
  const { c, v } = chars.get(cast.char);
  const tag = tagOf(c, v, l);
  const opening = pick(openingMotion(shot), l);
  // 圖生影片由首幀定外貌，motion 已點名就沿用名字。純文字仍先交代是哪個人。
  if (c.name && opening.includes(c.name) && (videoKind(shot) === 'i2v' || (tag && opening.includes(tag)))) return c.name;
  return tag || c.name;
}
/**
 * 表情延續：表情只畫在首幀上，影片提示詞只寫身體的動作時，工具常讓臉凍住，或慢慢變回沒有表情。
 * 中景以內看得清楚臉，motion 與 end 都沒寫表情本身的變化（眨眼、吞嚥、視線移動不算）時，帶上首幀的表情。
 * 和這一鏡其他句子打架的子句不延續（faceFit）。
 */
function faceHolds(shot, l) {
  const sp = spec(shot);
  if ((SIZE_RANK[sp.size] ?? -1) < SIZE_RANK['中景'] || sp.type === '插入') return [];
  if (motionTextParts(shot).some(part => faceCue(part, EXPR_RE))) return [];
  const eyes = eyeChangers(shot);
  const gazes = eyeChangers(shot, gazeChange);
  const mp = mouthPlan(shot);
  return (shot.cast || [])
    .filter((e) => !e.partial && e.face && zhOf(e.facing) !== '背面' && isPerson(e))
    .map((e) => {
      const face = faceFit(e, strip(pick(e.face, l)), l, mp, eyes, gazes);
      return face ? T[l].faceHold(videoPersonLabel(shot, e, l), face) : '';
    })
    .filter(Boolean);
}
// 只有局部入鏡時，一致性提醒照看得到的東西寫：手、影子不是「人物的長相」
const IMAGE_ONLY_RE = /影子|人影|剪影|倒影|\b(shadows?|silhouettes?|reflections?)\b/i;
const HAND_PART_RE = /手|掌|指|腕|臂|\b(hands?|palms?|fingers?|wrists?|arms?)\b/i;
/** 一致性提醒要提到什麼：完整入鏡或背影的人（people）、只有手（hands）、只有其他的身體局部（part）、沒有人（''）。 */
function keepKind(shot) {
  const ps = (shot.cast || []).filter(isPerson);
  if (ps.some((e) => !isPartialText(e))) return 'people';
  const parts = ps.map((e) => langs.map((l) => pick(e.partial, l)).join(' ')).filter((x) => !IMAGE_ONLY_RE.test(x));
  if (!parts.length) return '';
  if (!parts.some((x) => HAND_PART_RE.test(x))) return 'part';
  return changesVisibleHand(physicalByShot.get(shot)) ? 'sleeves' : 'hands';
}
/** 一致性提醒：圖生影片時，工具越往後越容易改掉長相、服裝與背景。project.consistency_line 填 false 關掉。 */
const keepLine = (shot, l) => (P.consistency_line === false ? '' : T[l].keep(keepKind(shot)));
/** video_suffix 的 {ar} 換成畫幅、{dur} 換成這一鏡的建議生成秒數（沒填工具秒數就用成片秒數）。 */
const videoSuffix = (shot, l) => pick(VIDEO_SUFFIX, l)
  .replace(/\{ar\}/g, AR_PARAM)
  .replace(/\{dur\}/g, () => String(genLength(shot) ?? shot.duration ?? ''));
/**
 * video_suffix 從「--」開始的部分是工具參數（--ar 9:16 --duration 5）：不補標點、不改大寫，
 * 放在聲音後面原樣附加，和 image_suffix 一樣；前面的文字（單一連續鏡頭）照樣是一句。
 */
function videoSuffixParts(shot, l) {
  const s = videoSuffix(shot, l);
  const at = s.search(/(^|\s)--[A-Za-z]/);
  return at < 0 ? { text: s, param: '' } : { text: s.slice(0, at).trim(), param: s.slice(at).trim() };
}

function standaloneCamera(shot, l) {
  const suffix = videoSuffixParts(shot, l);
  const move = camTerm(shot, l);
  const take = strip(suffix.text).toLowerCase();
  const oneTake = l === 'zh' ? ['單一連續鏡頭', '一鏡到底', '中間不切換鏡頭'] :
    ['a single continuous shot', 'one continuous shot', 'no scene cuts'];
  const compact = move === MOVES['固定'][l] && (take === ONE_TAKE[l] || oneTake.includes(take));
  const label = compact ? (l === 'zh' ? '固定鏡頭，一鏡到底' : 'locked camera, single continuous shot') : T[l].cam(move);
  return { camera: joinC([label, speedTerm(shot, l)], l), text: compact ? '' : suffix.text, param: suffix.param };
}

/**
 * 片段裡的 {P01}、{P01:空}、{F02:半開} 指向哪一張圖：{ key, label }。
 * 有登記的狀態有自己的圖（道具由原圖改出來；特效每個狀態一張）；後製的特效、有分狀態卻沒寫狀態的特效沒有圖可以掛，回傳 null。
 */
function refOfToken(id, raw) {
  const st = String(raw || '').trim();
  if (id[0] === 'P') {
    if (!propDefs.has(id)) return null;
    return st && hasState(propDefs.get(id), st) ? { key: `${id}:${st}`, label: `${id} 道具圖・${st}` } : { key: id, label: `${id} 道具圖` };
  }
  const d = fxDefs.get(id);
  if (!d || isPost(d)) return null;
  if (st && hasState(d, st)) return { key: `${id}:${st}`, label: `${id} 特效參考圖・${st}` };
  return d.states && typeof d.states === 'object' && Object.keys(d.states).length ? null : { key: id, label: `${id} 特效參考圖` };
}
/**
 * end 寫到、首幀的參考圖裡沒有的道具圖與狀態圖（{P01:空}、{F02:半開}）：結束時的樣子要參照它。
 * 它不放進首幀（首幀畫的是開始的樣子）；圖生影片列在尾幀底下，文字生影片排在這一鏡參考圖的最後。
 */
function endRefPlan(s, have) {
  const out = [];
  if (isStill(s)) return out;
  const ending = [s.end, ...physicalFragments(s, 'end')].map(value => rawPick(value, langs[0])).join(' ');
  for (const m of ending.matchAll(PROP_RE)) {
    const r = refOfToken(m[1], m[2]);
    if (r && shotReferenceEnabled(s, r.label) && !have.some((x) => x.key === r.key) && !out.some((x) => x.key === r.key)) out.push(r);
  }
  // 拉遠、搖移露出來的人：照他的設定圖畫，不然擴出來的那一塊會是另一個人
  for (const { v, hit } of revealedChars(s)) {
    const r = { key: v.id, label: `${v.id} 設定圖`, hit };
    if (shotReferenceEnabled(s, r.label) && (videoKind(s) === 'i2v' && castReveal(s, v.id) || !have.some((x) => x.key === r.key))
        && !out.some((x) => x.key === r.key)) out.push(r);
  }
  return out;
}
const castReveal = (s, id) => (s.cast || []).find(e => e.char === id && e.partial && e.reveal_in_end === true);
/**
 * 拉遠、搖移會露出首幀以外的地方：end 寫到的新角色，或首幀只露局部後才露臉的角色。
 * 回傳 [{ v: 用哪個造型（這一集前面最後一次入鏡的造型，沒有就用第一個）, hit: { 語言: end 裡寫到他的那幾個字 } }]。
 */
function revealedChars(s) {
  const cam = parseCam(s);
  if (cam.custom || !(END_WIDEN.has(cam.base) || END_SHIFT[cam.base])) return [];
  const inCast = new Set((s.cast || []).map((e) => chars.get(e.char)?.c.id).filter(Boolean));
  const list = ep && Array.isArray(ep.shots) ? ep.shots.filter(Boolean) : [];
  const at = list.indexOf(s);
  const out = [];
  for (const { c, vs } of charList) {
    const revealed = vs.find(v => castReveal(s, v.id));
    if ((!revealed && inCast.has(c.id)) || !vs.length) continue;
    const hit = {};
    for (const l of langs) {
      const end = pick(s.end, l).toLowerCase();
      const name = [pick(c.tag, l), c.name, ...vs.map((v) => pick(v.tag, l))].filter(Boolean).map(String).find((x) => end.includes(x.toLowerCase()));
      if (name) hit[l] = name;
    }
    if (!Object.keys(hit).length) continue;
    let v = revealed || vs[0];
    for (let k = revealed ? -1 : (at < 0 ? list.length : at) - 1; k >= 0; k--) {
      const e = (list[k].cast || []).find((x) => chars.get(x.char)?.c.id === c.id);
      if (e) { v = chars.get(e.char).v; break; }
    }
    out.push({ v, hit });
  }
  return out;
}
/** end 裡露出來的人後面標上參考圖編號（「周經理（參照圖3）」）。tok 是 key → 「圖3」。 */
function markRevealed(text, refs, tok, l) {
  if (!tok) return text;
  for (const r of refs) {
    const name = r.hit?.[l];
    const n = name && tok.get(r.key);
    if (!n) continue;
    const i = text.toLowerCase().indexOf(name.toLowerCase());
    if (i >= 0) text = text.slice(0, i + name.length) + T[l].refSee(n) + text.slice(i + name.length);
  }
  return text;
}
/**
 * 這一鏡要掛哪些參考圖、依什麼順序：角色的造型設定圖 → 背景（機位背景圖，沒有機位就用場景定稿圖）→ 道具圖 → 特效參考圖 → refs 裡額外寫的
 * （→ 文字生影片時，end 才用到的狀態圖）。
 * key 是提示詞裡要代換的東西（造型編號、'bg'、道具或特效編號），label 是資產名稱。清單上的每一張都要在提示詞裡被指到。
 */
function shotReferenceEnabled(s, label) {
  const view = label === s.setup + ' 機位背景圖' && setupViews.get(s.setup);
  const mode = assetUsage['asset:' + (view?.label || label)];
  return (!mode || mode === 'image') && s.ref_roles?.[label] !== false;
}
// References introduced only by movement belong to the clip, never to a
// prepared opening still. Use the same cue version as the submitted text.
function motionRefPlan(s,have) {
  if (!generatesVideo(s)||videoKind(s)!=='t2v'||textOnly(s)) return [];
  const out=new Map();
  const values=[...motionTextValues(s),...lineCues(s).map(cueAction)];
  for (const value of values) for (const m of rawPick(value,langs[0]).matchAll(PROP_RE)) {
    const r=refOfToken(m[1],m[2]);
    if(r && shotReferenceEnabled(s,r.label) && !have.some(v=>v.key===r.key||v.label===r.label))
      out.set(r.label,r);
  }
  return [...out.values()];
}
function videoGuideRole(s,ref) {
  const role=shotRefRole(s,ref.label);
  if (!ref.during) {
    if (role?.use) return role;
    const use=Object.fromEntries(langs.map(l=>[l,ref.end ?
      (l==='zh' ? '收尾時的樣子' : 'the appearance at the end') : defaultVideoReferenceUse(ref.label,l)]));
    return {...role,use};
  }
  return {
    use:role?.use??{zh:'形狀與材質，出現時機及位置依本鏡動作',en:'shape and surface only, timing and placement follow the action'},
    ignore:role?.ignore??{zh:'參考圖的構圖、背景與靜止位置',en:'reference framing, background and static position'}
  };
}
function refCandidates(s) {
  const out = [];
  // 同一張圖只掛一次：圖名一樣，或指向同一個東西（「C01 頭像」和「C01-a 頭像」都是 C01 的頭像）
  const add = (key, label, end = false, during = false) => {
    if (!shotReferenceEnabled(s, label)) return;
    if (out.some((r) => r.label === label || (!key.startsWith('extra:') && r.key === key))) return;
    out.push({ key, label, end, ...(during?{during:true}:{}) });
  };
  // 近景以內臉夠大，再掛這個角色的頭像：全身設定圖裡的臉太小，撐不起特寫
  const close = CLOSE.has(spec(s).size) && spec(s).type !== '插入';
  for (const e of s.cast || []) {
    const h = chars.get(e.char);
    if (!h) continue;
    add(h.v.id, `${h.v.id} 設定圖`);
    if (close && !e.partial && hasFace(h.c, h.v)) add(`face:${h.c.id}`, `${h.c.id} 頭像`);
  }
  if (s.setup && setups.has(s.setup)) add('bg', `${s.setup} 機位背景圖`);
  else if (scenes.has(s.scene)) add('bg', `${s.scene} 場景定稿圖`);
  const frags = [s.props, s.bg, ...physicalFragments(s, 'start'), ...(s.cast || []).flatMap((e) => [e.pos, e.gaze, e.hands, e.face, isPartialText(e) ? e.partial : null])];
  for (const f of frags) {
    for (const m of rawPick(f, langs[0]).matchAll(PROP_RE)) {
      // 有登記的狀態有自己的道具圖（由原圖改出來的）
      const r = m[1][0] === 'P' ? refOfToken(m[1], m[2]) : null;
      if (r) add(r.key, r.label);
    }
  }
  // frame 是構圖說明，裡面的道具不代入編號：只在 frame 出現的道具照「另外參照」寫
  for (const m of rawPick(s.frame, langs[0]).matchAll(PROP_RE)) {
    const r = m[1][0] === 'P' ? refOfToken(m[1], m[2]) : null;
    if (r && !out.some((x) => x.key === r.key)) add(`extra:${r.label}`, r.label);
  }
  for (const { e, d } of fxGen(s)) {
    const ref = refOfToken(d.id, e.state);
    if (ref) add(ref.key, ref.label);
  }
  const during = motionRefPlan(s,out);
  const end = endRefPlan(s,[...out,...during]);
  for (const r of userRefs(s)) {
    let key = userRefKey(r, s);
    if (key === 'frame' && s.first_edit && shotNamed(r, s)?.id === s.first_edit.from &&
        (s.first_edit.frame === 'tail' ? /尾幀|tail frame/i : /首幀|first frame/i).test(r)) continue;
    if ([...during,...end].some((x) => x.key === key || x.label === r)) continue; // 鏡內或結束才用，不放進首幀
    // 指不到的照「另外參照」寫：第二張前一鏡的畫面、這一鏡的片段沒有用到的道具或特效
    if ((key === 'frame' && out.some((x) => x.key === 'frame')) || (/^[PF]/.test(key) && !out.some((x) => x.key === key))) key = `extra:${r}`;
    add(key, r);
  }
  for (const x of during) add(x.key,x.label,false,true);
  // 文字生影片沒有尾幀：結束時的狀態圖排在最後，影片提示詞的「結束時」指向它
  if (videoKind(s) === 't2v' && !textOnly(s)) for (const x of end) add(x.key, x.label, true);
  return out;
}
// Frame creation and video submission can use different models, file slots and numbering.
function frameRefsFor(s, candidates = refCandidates(s)) {
  const limit = REF_MAX ? REF_MAX - (s.first_edit ? 1 : 0) : null;
  const later = new Set();
  for (const e of s.cast || []) {
    if (e.enter_at === undefined || !chars.has(e.char)) continue;
    const {c,v} = chars.get(e.char);
    later.add(v.id);
    later.add('face:'+c.id);
    later.add('expr:'+c.id);
  }
  return selectReferences(candidates.filter(r => !r.end && !r.during && !later.has(r.key)), s.ref_roles, limit);
}
function videoRefsFor(s, candidates = refCandidates(s)) {
  const limit = VIDEO_REF_MAX == null ? null : Math.max(0, VIDEO_REF_MAX - namedKeyframes(s).length);
  return selectReferences(candidates, s.ref_roles, limit);
}
/** 圖生影片的 end 另外要參照的圖（尾幀底下列出）；文字生影片已經併進影片參考。 */
const endRefs = (s) => (videoKind(s) === 't2v' && !hasEndFrame(s) || reuseClip(s) ? [] :
  selectReferences(endRefPlan(s, frameRefsFor(s)), s.ref_roles, REF_MAX ? REF_MAX - 1 : null));
/**
 * refs 裡使用者自己寫的圖要怎麼在提示詞裡指稱。只有提示詞裡真的會用到的才給鍵：
 * 頭像要那個人正面入鏡（不是背影、局部），表情組圖還要寫了 face；設定圖要是這一鏡的造型。其他的照「另外參照」寫。
 */
function userRefKey(label, s) {
  const cast = (s.cast || []).filter((e) => chars.has(e.char));
  const m = /^(C\d+)(?:-[0-9A-Za-z]+)?\s*(表情組圖|頭像)/.exec(label);
  if (m) {
    const e = cast.find((x) => chars.get(x.char).c.id === m[1] && !x.partial);
    if (e && (m[2] === '頭像' || langs.some((l) => pick(e.face, l)))) return `${m[2] === '頭像' ? 'face' : 'expr'}:${m[1]}`;
  }
  const v = /^(C\d+-[0-9A-Za-z]+)\s*設定圖/.exec(label);
  if (v && cast.some((e) => chars.get(e.char).v.id === v[1])) return v[1];
  // 道具圖與特效參考圖：和腳本列的同一張就不重複，end 用到的放到結束時
  const pf = /^([PF][0-9A-Za-z_-]*)\s*(?:道具圖|道具照|特效參考圖)(?:\s*[・·]\s*(.+))?$/.exec(label.trim());
  const r = pf && (!pf[2] || hasState(defOf(pf[1]), pf[2].trim())) ? refOfToken(pf[1], pf[2]) : null;
  if (r) return r.key;
  if (/首幀|尾幀|最後一幀|last frame|first frame/i.test(label)) return 'frame';
  return `extra:${label}`;
}
/** refs 寫成一個字串時當成一筆（檢查時會提示要寫成清單）。 */
const refsOf = (s) => (Array.isArray(s.refs) ? s.refs : typeof s.refs === 'string' && s.refs.trim() ? [s.refs.trim()] : []).map(String);
/** refs 裡使用者自己寫的圖。有機位時，場景定稿圖由機位背景圖取代，不重複掛。 */
function userRefs(s) {
  const plate = hasPlate(s);
  return refsOf(s).filter((r) => !(plate && r === `${s.scene} 場景定稿圖`));
}
/** 第 n 張參考圖在提示詞裡怎麼稱呼：照 ref_syntax（文字生影片的影片提示詞照 video_ref_syntax，例如 "@图片{n}"），沒填就是「圖1」「image 1」。 */
function refToken(n, l) {
  const pat = MARK_REFS ? REF_MARK : pick(REF_SYNTAX, l) || T[l].refDefault;
  return pat.includes('{n}') ? pat.replace(/\{n\}/g, String(n)) : `${pat}${n}`;
}
/**
 * 製作清單的 referenceTemplates：同一段提示詞，圖號換成 {{ref:N}}，N 對應該筆 inputs 清單的第 N 個任務 ID。
 * LibTV 這類平台用它換成畫布節點引用；也用來核對每張掛上的素材在提示詞裡都被指到。
 */
function templated(fn) {
  const keep = MARK_REFS;
  MARK_REFS = true;
  try { return fn(); } finally { MARK_REFS = keep; }
}
/** 由另一張資產改出或參照另一張資產時，那張唯一的來源圖是第 1 張。 */
function srcTok(l) {
  return REF_NUM ? refToken(1, l) : undefined;
}
/** 資產提示詞與它的 {{ref:N}} 模板（有圖號時才有模板）。 */
function assetPrompt(build) {
  return { prompt: build(), ...(REF_NUM ? { template: templated(build) } : {}) };
}
/** 模板裡沒有被指到的編號素材（1 起算），以及越界的編號。 */
function uncitedRefs(template, count) {
  const cited = new Set([...String(template).matchAll(/\{\{ref:(\d+)\}\}/g)].map((m) => Number(m[1])));
  return {
    missing: Array.from({ length: count }, (_, i) => i + 1).filter((n) => !cited.has(n)),
    extra: [...cited].filter((n) => n < 1 || n > count),
  };
}
/** 參考圖的指稱表：key → 「圖2」。文字模式回傳 null，提示詞不標編號。 */
function refTokens(entries, l, offset = 0) {
  if (!REF_NUM) return null;
  const tok = new Map();
  entries.forEach((r, i) => { if (r.key && !tok.has(r.key)) tok.set(r.key, refToken(i + 1 + offset, l)); });
  return tok;
}
/**
 * 給人看的參考圖清單。兩種模式都由腳本列出角色設定圖、背景圖、道具圖、特效參考圖，refs 只寫額外的；
 * 參考圖模式要照這個順序上傳，文字模式是一份不要漏掛的清單。
 */
function referenceLists(s) {
  const source = s.first_edit ? [`${s.first_edit.from} 的已確認${s.first_edit.frame === 'tail' ? '尾' : '首'}幀（編輯底圖）`] : [];
  const frame = generatesFirst(s) ? [...source, ...frameRefsFor(s).map(r => r.label)] : [];
  if (s.video_inputs) return { frame }; // 明填的影片輸入和用途一起列在影片欄。
  const video = videoReferenceEntries(s).map(r => r.keyframe ? keyframeLabel(s, r.keyframe) :
    r.ref?.end ? r.asset + '（結束時的樣子）' : r.asset);
  return { frame, ...(video.length ? { video } : {}) };
}
function uploadList(labels, numbered) {
  if (!labels.length) return '無';
  return numbered ? labels.map((label, i) => (i + 1) + '. ' + label).join('；') : labels.join('＋');
}
// 數字是工具的掛圖順序，use / ignore 則是每張圖能影響的畫面範圍。
function referenceDirections(shot, refs, l, tokens) {
  return refs.flatMap(({ key, label }) => {
    const role = shotRefRole(shot, label);
    const use = pick(role?.use, l), ignore = pick(role?.ignore, l);
    if (!use) return [];
    const name = tokens?.get(key) || label;
    return l === 'en'
      ? [`Use ${name} for ${strip(use)} only${ignore ? `; do not inherit ${strip(ignore)}` : ''}`]
      : [`${name}只用於${strip(use)}${ignore ? `，不沿用${strip(ignore)}` : ''}`];
  });
}
/**
 * 「接續」的首幀沿用上一鏡的最後一幀，不另外生成，也不列參考圖。
 * 參考生影片或純文字模式用動作與人物描述交代起點。
 */
const VIDEO_INPUT_MODES = {
  first_frame: '單首幀',
  first_last: '首尾幀',
  reference: '文字＋參考素材',
  text: '純文字',
  still: '靜幀後製',
  reuse: '回用片段',
};
const videoKind = (s) => s.video_inputs
  ? (['reference', 'text'].includes(s.video_inputs.mode) ? 't2v' : 'i2v')
  : MODE;
/** 純文字生影片：影片提示詞照 t2v 寫完整，但不掛任何參考素材、不標圖號。 */
function textOnly(s) {
  return s?.video_inputs ? s.video_inputs.mode === 'text' : TEXT_ONLY;
}
const videoUsesTail = (s) => wantsTail(s) && hasEndFrame(s);
const reuseClip = (s) => s.video_inputs?.mode === 'reuse';
const reusesLast = (s) => s.link === '接續' && videoKind(s) === 'i2v' && !reuseClip(s);
const namedKeyframes = (s) => Array.isArray(s.keyframes) ? s.keyframes.filter(isObj) : [];
const keyframeLabel = (s, id) => `${s.id} 關鍵幀 ${id}`;
const keyframeTask = (s, id) => `${s.id}:keyframe:${id}`;
const keyframePrompt = (frame, l) => withSuffix(pick(frame.prompt, l), IMAGE_SUFFIX);
const generatesVideo = (s) => !isStill(s) && !reuseClip(s);
const wantsTail = (s) => generatesVideo(s) && (s.video_inputs ? s.video_inputs.mode === 'first_last' : USE_LAST && s.last_frame !== false);
const generatesFirst = (s) => neededFirst.has(s) && !reusesLast(s) && !s.video_inputs?.first?.file && !solidColor(s);

// Read only a camera height with a distance-to-ground marker, never the
// dimensions of furniture. A grid plate can still supply light and landmarks.
function cropHeightConflict(s) {
  const setup=setupOf(s),cell=setup.grid_cell,kind=spec(s).height;
  if (!Number.isInteger(cell) || !heightWords(kind)) return false;
  const view=(scenes.get(s.scene)?.grid_views??sameSpaceBase.get(s.scene)?.grid_views)?.[cell-1];
  const exact=heightMeters(kind);
  const range=exact!==null?[exact-1e-9,exact+1e-9]:{'地面':[0,.45],'低機位':[.6,1.35],'眼睛高度':[1.35,1.9],'高機位':[2,4]}[kind];
  if (!range) return false;
  for(const lang of langs) {
    const desc=pick(view,lang)||'';
    const m=/(?:[距離离]地(?:面)?|[鏡镜]心(?:高(?:度)?)?|機位高|机位高)\s*[約约]?\s*(\d+(?:\.\d+)?|[一二三四五六七八九兩两]?十[一二三四五六七八九]?|[一二三四五六七八九兩两])\s*(厘米|公分|公尺|米|cm|m\b)/iu.exec(desc) ||
      /(?:camera|lens)(?:\s+(?:height|at|about|approx\.?))*\s*(\d+(?:\.\d+)?)\s*(cm|centimet(?:er|re)s?|m|met(?:er|re)s?)\s+(?:above|off) (?:the )?(?:floor|ground)/i.exec(desc);
    if (!m) continue;
    const v=m[1].replace(/[兩两]/g,'二'),digit=c=>'零一二三四五六七八九'.indexOf(c);
    const [tens,ones]=v.split('十');
    const n=/^\d/.test(v)?Number(v):ones===undefined?digit(tens):10*digit(tens||'一')+digit(ones||'零');
    const z=/^(?:公分|厘米|c)/i.test(m[2])?n/100:n;
    if (z<range[0] || z>range[1]) return true;
  }
  return false;
}

function cameraCropReference(s) {
  const cell = setupOf(s).grid_cell;
  const asset = `${s.setup} 機位背景圖`;
  if (textOnly(s) || !Number.isInteger(cell) || cell < 1 || cell > 9 || !shotReferenceEnabled(s, asset)) return null;
  const role = shotRefRole(s, asset);
  return {
    asset,
    name: { zh: `${s.setup} 取景裁圖`, en: `${s.setup} camera crop` },
    ...(cropHeightConflict(s) || role?.inherit_framing===false ?
      { use: role?.use || {zh:'地標、材質與光向，透視以本鏡機位為準',en:'landmarks, materials and light only. Use the current camera height for perspective'},
        ignore: role?.ignore || {zh:'原圖視平線與機位高度',en:'the source horizon and camera height'} } :
      { use: role?.use || { zh: '本鏡的背景透視、地標位置與光向', en: 'the shot’s background perspective, landmark placement and light direction' },
        ...(role?.ignore ? { ignore: role.ignore } : {}) }),
  };
}

function videoReferences(s) {
  const refs = Array.isArray(s.video_inputs?.references) ? s.video_inputs.references.filter(isObj) : [];
  const frames = namedKeyframes(s);
  const entries = refs.map(r => r.keyframe ? { use: frames.find(f => f.id === r.keyframe)?.use, ...r } : r);
  if (s.video_inputs?.references === undefined && generatesVideo(s) && !textOnly(s)) {
    for (const f of frames) entries.push({ keyframe: f.id, use: f.use });
  }
  if (s.video_inputs?.mode === 'reference') {
    const crop = cameraCropReference(s);
    if (crop && !entries.some(r => typeof r.asset === 'string' && r.asset.trim() === crop.asset)) entries.push(crop);
    // Keep explicit slots and the camera in place. Effects are visual guides, never timing cues.
    const guides = fxGen(s).map(({ e, d }) => refOfToken(d.id, e.state)).filter(Boolean);
    const ending = endRefPlan(s, guides).filter(r => r.key.startsWith('F'));
    const missing = new Map();
    for (const ref of [...guides, ...ending]) {
      if (shotReferenceEnabled(s, ref.label) &&
          !entries.some(r => typeof r.asset === 'string' && r.asset.trim() === ref.label)) {
        missing.set(ref.label, ref);
      }
    }
    const used = entries.filter(r => mediaOf(r) === 'image').length;
    const slots = VIDEO_REF_MAX == null ? null : Math.max(0, VIDEO_REF_MAX - used);
    for (const ref of selectReferences([...missing.values()], s.ref_roles, slots)) {
      const role = shotRefRole(s, ref.label);
      entries.push({
        asset: ref.label, name: ref.label,
        use: role?.use || { zh: '特效的形狀、顏色與質感，出現時機及位置依本鏡動作',
          en: 'effect shape, color and texture at the time and position specified in this shot' },
        ignore: role?.ignore || { zh: '黑底、圖中構圖與靜止姿勢', en: 'black backdrop, layout and static pose' },
      });
    }
  }
  return entries;
}
const referenceSubjects = reference => mediaOf(reference) === 'image' && Array.isArray(reference.subjects) ? reference.subjects : [];
function referenceSubjectNote(reference, l) {
  const names = [...new Set(referenceSubjects(reference).map(id => {
    const hit = chars.get(id);
    return hit && (tagOf(hit.c, hit.v, l) || hit.c.name);
  }).filter(Boolean))];
  return names.length ? (l === 'zh' ? '可見的角色參照 ' : 'visible character reference for ') + names.join(l === 'zh' ? '、' : ' and ') : '';
}
/**
 * 逐鏡加掛的第 k 張影片參考在提示詞裡怎麼稱呼。專用首尾幀走自己的欄位、不編號，加掛的圖依序從 1 起，
 * 照 video_ref_syntax（例如 @图片1）；文字模式不編號，用 name，沒填才用資產名稱。
 */
function videoRefName(shot, k, l) {
  const list = videoReferences(shot);
  if (VRM !== '文字') return mediaToken(list, k, l);
  return pick(list[k].name, l) || refSource(list[k]);
}
/** 明填參考模式的圖號表：加掛的設定圖、頭像、背景、道具圖，在人物與背景描述裡也標同一個圖號。 */
function videoInputTokens(shot, l) {
  if (VRM === '文字') return null;
  const plan = refCandidates(shot), tok = new Map();
  videoReferences(shot).forEach((ref, k) => {
    if (typeof ref.asset !== 'string') return; // 素材檔不是清單裡的資產，人物與背景不標它的號
    const r = plan.find((x) => x.label === ref.asset.trim());
    if (r && r.key !== 'frame' && !r.key.startsWith('extra:') && !tok.has(r.key)) tok.set(r.key, videoRefName(shot, k, l));
  });
  return tok;
}

function videoReferenceEntries(s) {
  if (textOnly(s) || !generatesVideo(s)) return [];
  if (s.video_inputs) return videoReferences(s);
  const inferred = videoKind(s) === 't2v' ? videoRefsFor(s).map(ref => ({
    asset: ref.label, ref, ...videoGuideRole(s,ref),
  })) : [];
  return [...inferred, ...videoReferences(s)];
}

function videoAssetName(asset, l) {
  return l === 'zh' ? asset : asset.replace(/ 的首幀圖$/, ' first frame')
    .replace(/ 關鍵幀 /, ' keyframe ')
    .replace(/ 的尾幀圖$/, ' planned end frame').replace(/ 的最後一幀$/, ' last video frame')
    .replace(/ 設定圖$/, ' character sheet').replace(/ 機位背景圖$/, ' camera background')
    .replace(/ 場景定稿圖$/, ' scene reference');
}

function videoAssetLine(name, use, ignore, l, token = '') {
  const label = token ? (l === 'zh' ? `${token}（${name}）` : `${token} (${name})`) : name;
  return l === 'zh' ? `${label}只用於${strip(use)}${ignore ? `，忽略${strip(ignore)}` : ''}`
    : `Use ${label} for ${strip(use)} only${ignore ? `, ignoring ${strip(ignore)}` : ''}`;
}

function videoAssetBlock(lines, l) {
  return lines.length ? [l === 'zh' ? '素材引用（依輸入順序）' : 'Media references (in input order)',
    ...lines.map((line, i) => `${i + 1}. ${line}`)].join('\n') : '';
}

function shotVideoAssetBlock(shot, l) {
  const cn = l === 'zh';
  const frame = (name, source, use, fallback) => cn ? `${name}（${source}）控制${strip(pick(use, l) || fallback)}`
    : `The ${name} (${source}) anchors ${strip(pick(use, l) || fallback)}`;
  const lines = [];
  if (videoKind(shot) === 'i2v') {
    const previous = reusesLast(shot) && shots[shots.indexOf(shot) - 1];
    const first = shot.video_inputs?.first;
    const source = typeof first?.file === 'string' && first.file.trim() ? path.win32.basename(first.file.trim()) : previous
      ? videoAssetName(previous.id + ' 的最後一幀', l) : videoAssetName(shot.id + ' 的首幀圖', l);
    lines.push(frame(cn ? '首幀' : 'first frame', source, first?.use, cn ? '起始畫面' : 'the opening image'));
  }
  if (videoUsesTail(shot)) {
    const last = shot.video_inputs?.last;
    const source = typeof last?.file === 'string' && last.file.trim()
      ? path.win32.basename(last.file.trim()) : videoAssetName(shot.id + ' 的尾幀圖', l);
    lines.push(frame(cn ? '尾幀' : 'last frame', source, last?.use, cn ? '收尾畫面' : 'the closing image'));
  }
  const references = videoReferenceEntries(shot);
  for (const [i, entry] of references.entries()) {
    const asset = entry.keyframe ? keyframeLabel(shot, entry.keyframe) : refSource(entry);
    if (!asset) continue;
    const name = joinC([...new Set([videoAssetName(asset, l), pick(entry.name, l)])], l);
    const use = pick(entry.use, l) || (entry.ref?.end ? (cn ? '收尾時的樣子' : 'the appearance at the end') : defaultVideoReferenceUse(asset, l));
    const token = VRM === '文字' ? '' : mediaToken(references, i, l);
    lines.push(videoAssetLine(name, joinC([use, referenceSubjectNote(entry, l)], l), pick(entry.ignore, l), l, token));
  }
  return videoAssetBlock(lines, l);
}

function videoInputText(s) {
  const v = s.video_inputs;
  if (v.mode === 'reuse') return `等待 ${v.from} 的影片驗收後回用。操作：${zhOf(v.use)}`;
  const frame = (label, info) => info
    ? `${label}${info.file ? `（${info.file}）` : ''} · ${zhOf(info.use)}` : '';
  // 加掛的圖依序上傳；有圖號時標出提示詞用哪個圖號指它
  const refs = videoReferences(s).map((ref, k) =>
    `${VRM !== '文字' ? videoRefName(s, k, langs[0]) + '＝' : ''}${ref.keyframe ? keyframeLabel(s, ref.keyframe) : ref.asset || ref.file} · ${zhOf(ref.use)}${ref.ignore ? `（忽略${zhOf(ref.ignore)}）` : ''}`);
  return [frame('首幀', v.first), frame('尾幀', v.last),
    refs.length ? `加掛參考 ${refs.join('、')}` : '',
    v.model ? `模型 ${v.model}` : '', zhOf(v.reason)].filter(Boolean).join('；');
}

function checkKeyframes(s) {
  if (s.keyframes === undefined) return;
  if (!Array.isArray(s.keyframes)) { err(s.id, 'keyframes 請填本鏡實際要用的關鍵幀清單'); return; }
  const ids = new Set();
  for (const [i, f] of s.keyframes.entries()) {
    const where = s.id + '.keyframes[' + i + ']';
    if (!isObj(f)) { err(where, '關鍵幀需填 id、用途 use，以及 prompt 或已定稿圖檔 file'); continue; }
    checkKeys(where, f, ['id', 'use', 'prompt', 'file']);
    if (typeof f.id !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(f.id) || ids.has(f.id)) {
      err(where, 'id 需在本鏡唯一，可用文字、數字、底線或連字號');
    }
    ids.add(f.id);
    if (!hasTextInAllLanguages(f.use)) err(where, 'use 需說明這張關鍵幀在本鏡的具體用途');
    checkFrag(where + '.use', f.use);
    if (f.file !== undefined) {
      if (f.prompt !== undefined || typeof f.file !== 'string' || mediaOf(f) !== 'image') err(where, '已定稿關鍵幀只填圖檔 file；新製圖片只填 prompt');
    } else if (!hasTextInAllLanguages(f.prompt)) err(where, 'prompt 需以所選語言描述這張關鍵幀的具體畫面，或以 file 指定已定稿圖檔');
    else checkFrag(where + '.prompt', f.prompt, true);
  }
}

function checkVideoInputs(s, earlier) {
  const v = s.video_inputs;
  const id = s.id;
  if (!isObj(v) || !Object.prototype.hasOwnProperty.call(VIDEO_INPUT_MODES, v.mode)) {
    err(id, 'video_inputs.mode 請填 first_frame、first_last、reference、text、still 或 reuse');
    return;
  }
  const hasText = (value) => langs.some((l) => rawPick(value, l));
  const first = ['first_frame', 'first_last', 'still'].includes(v.mode);
  const last = v.mode === 'first_last';
  for (const [key, needed] of [['first', first], ['last', last]]) {
    const frame = v[key];
    if (needed ? !isObj(frame) || !hasText(frame.use) : frame != null) {
      err(id, `video_inputs.${key} ${needed ? '需填物件及 use，交代這張圖控制什麼' : '與這一鏡的模式不相符'}`);
    }
    if (frame?.file != null && (typeof frame.file !== 'string' || !frame.file.trim())) {
      err(id, `video_inputs.${key}.file 請填已定稿圖檔的路徑`);
    }
  }
  if (v.first?.file && reusesLast(s)) err(id, '接續鏡的首幀來自上一鏡實際末幀，請省略 first.file');
  const raw = v.references ?? [];
  const refs = videoReferences(s);
  const oneSource = (r) => [r.asset, r.file, r.keyframe].filter(x => x != null).length === 1 &&
    [r.asset, r.file, r.keyframe].some(x => typeof x === 'string' && x.trim());
  if (!Array.isArray(raw) || raw.some(r => !isObj(r)) || refs.some((r) => !oneSource(r) || !hasText(r.use))) {
    err(id, 'video_inputs.references 每項需填用途 use，並在資產 asset、素材檔 file 與本鏡 keyframe 之中只選一個；關鍵幀可沿用已填的用途');
  } else if (refs.some(r => r.name !== undefined && !(typeof r.name === 'string' && r.name.trim() ||
    isObj(r.name) && ['zh', 'en'].some(l => typeof r.name[l] === 'string' && r.name[l].trim())))) {
    err(id, 'video_inputs.references 的 name 選填，要填就寫文字');
  } else if (refs.some(r => r.keyframe && !namedKeyframes(s).some(f => f.id === r.keyframe))) {
    err(id, 'video_inputs.references 的 keyframe 需對應本鏡 keyframes 的 id');
  } else if (refs.some((r) => !mediaOf(r))) {
    err(id, `video_inputs.references 的 file 請用 ${MEDIA_FILES}：${refs.filter((r) => !mediaOf(r)).map((r) => r.file.trim()).join('、')}`);
  } else {
    const castVariants = new Set((s.cast || []).map(entry => chars.get(entry.char)?.v.id).filter(Boolean));
    if (refs.some(r => r.subjects !== undefined && (mediaOf(r) !== 'image' || !Array.isArray(r.subjects) ||
        !r.subjects.length || new Set(r.subjects).size !== r.subjects.length || r.subjects.some(subject => !castVariants.has(subject))))) {
      err(id, 'video_inputs.references 的 subjects 請填圖像可辨識且在本鏡 cast 的造型 ID（不得重複）');
    }
    // 文字模式不編號，提示詞用 name 指這份素材；沒填就只剩資產編號或檔名，影片工具對不上是哪個附件
    if (VRM === '文字') {
      const unnamed = refs.filter((r) => !r.keyframe && !hasText(r.name)).map(refSource);
      if (unnamed.length) hint(id, `影片參考圖模式是「文字」，提示詞不寫圖號，改用 name 指稱加掛的素材；${unnamed.join('、')} 沒填 name，提示詞只能寫資產名稱或檔名，工具看不懂。用看得見（聽得見）的特徵命名，例如「穿米白毛衣的女子正面照」`);
    }
    if (new Set(refs.map((r) => (r.keyframe ? 'keyframe:' + r.keyframe : r.asset ?? r.file).trim())).size !== refs.length) err(id, 'video_inputs.references 不可重複掛同一資產');
    if (v.mode === 'reference' && !refs.length) err(id, 'reference 模式至少需掛一份參考素材');
    if (v.mode === 'text' && refs.length) err(id, 'text（純文字）模式不掛參考素材；要掛圖、影片或聲音就改用 reference');
    if (['still', 'reuse'].includes(v.mode) && refs.length) err(id, '後製鏡的素材用途請寫在 post');
    if (['first_frame', 'first_last', 'reference'].includes(v.mode)) {
      for (const o of mediaOverLimit(refs)) {
        err(id, o.kind === 'image'
          ? 'video_inputs.references 要掛 ' + o.n + ' 張，超過影片 ' + o.field + ' ' + o.max + '；請刪減加掛圖。專用首尾幀不計入'
          : `video_inputs.references 要掛 ${o.n} 段${MEDIA_NAME[o.kind]}，超過 ${o.field} ${o.max}；請刪減`);
      }
    }
  }
  if (isStill(s) !== (v.mode === 'still')) err(id, 'video_inputs.mode 與 render 的靜幀設定不相容');
  if (v.mode === 'first_last' && !hasEndFrame(s)) err(id, '首尾幀模式需要可製作的 end 或已定稿的 last.file');
  if (v.mode === 'reuse' && (!earlier.some((candidate) => candidate.id === v.from && !isStill(candidate)) || !hasText(v.use))) {
    err(id, 'reuse 模式需填較早的影片鏡號 from 與要回用的片段 use');
  }
  if (v.model != null && (!concreteModel(v.model) || ['still', 'reuse'].includes(v.mode))) {
    err(id, 'video_inputs.model 只填待生成影片所用的模型名稱或識別碼');
  }
}
/** 尾幀的參考圖（給人看）：第 1 張是這一鏡的首幀圖（圖像編輯的底圖），接著是 end 寫到的狀態圖。沒有狀態圖就不列。 */
function tailRefLabels(s) {
  const er = endRefs(s);
  return er.length && hasEndFrame(s) ? [T.zh.firstImg, ...er.map((r) => r.label)] : [];
}
/** 入鏡的人數（含背影與局部入鏡）。 */
const castCount = (s) => (s.cast || []).filter((e) => chars.has(e.char)).length;
/** 完整入鏡幾個人、背影或局部入鏡幾個：「一個人加一隻伸進來的手」和「兩個人」不是同一種取景。 */
const castShape = (s) => { const c = (s.cast || []).filter((e) => chars.has(e.char)); return `${c.filter((e) => !e.partial).length}+${c.filter((e) => e.partial).length}`; };
/** 候選構圖只按景別、類型與入鏡組成篩選。落位、遮擋與留白須另對實圖確認。 */
const sameFraming = (a, b) => !!a && !!b && spec(a).size === spec(b).size && spec(a).type === spec(b).type && castShape(a) === castShape(b);
/**
 * refs 裡前一鏡的畫面（「EP01-004 的首幀圖」）：取景一樣才寫「構圖與光線參照」；
 * 景別或人數不一樣（或找不到是哪一鏡）只借背景與光線，人物照這一鏡的文字，免得工具照抄那一鏡的取景與動作。
 */
function frameRefText(shot, l, tok, refs) {
  if (!tok || !tok.has('frame')) return '';
  const label = refs.find(r => r.key === 'frame')?.label;
  // The shot may borrow an ankle or wrist from a different camera setup.
  // Its explicit attachment direction already cites this frame in the prompt.
  const role = label && shotRefRole(shot, label);
  if (role?.inherit_framing === false && pick(role.use, l)) return '';
  const src = shotNamed(label, shot);
  return sameFraming(src, shot) ? T[l].refFrame(tok.get('frame')) : T[l].refFrameBg(tok.get('frame'), castCount(shot) > 0);
}
/** 圖名裡寫到的是哪一鏡（「EP01-004 的首幀圖」）：最長的鏡號優先，找不到回傳 undefined。 */
const shotNamed = (label, self) => shots.filter((x) => x !== self && x.id && String(label || '').includes(x.id)).sort((a, b) => b.id.length - a.id.length)[0];
/** refs 裡其他額外的圖：「另外參照圖6（…）」。 */
const extraRefText = (l, tok) => joinC(tok ? [...tok].filter(([k]) => k.startsWith('extra:')).map(([k, v]) => T[l].refExtra(v, k.slice(6))) : [], l);

/** 入鏡的人排序：完整入鏡的主體在前，背影、前景虛焦、局部入鏡的在後；工具先讀到的才是這一鏡的主角。 */
const castInOrder = (shot) => (shot.cast || []).filter(e => e.enter_at === undefined).sort((a, b) => (a.partial ? 1 : 0) - (b.partial ? 1 : 0));
/** 過肩鏡頭先寫景別與鏡頭類型：不然第一句是前景虛焦的後腦勺，工具會把它當成主體。 */
const framingFirst = (shot) => spec(shot).type === '過肩';
function physicalFragments(shot, stage) {
  return (physicalByShot.get(shot) || []).flatMap(entry => {
    const keys = physicalPromptKeys(entry, stage, { endProse: !!pick(shot.end, langs[0]) });
    if (!keys.length) return [];
    const values = keys.map(key => entry[stage][key]);
    if (entry.kind === 'prop') values.push('{' + entry.subject + '}');
    return values;
  });
}
function physicalText(shot, stage, l, tok = null, coverage = {}) {
  const nameOf = (id) => {
    const actor = chars.get(id);
    return actor ? tagOf(actor.c, actor.v, l) || actor.c.name || id : id;
  };
  return visiblePhysicalFacts(physicalByShot.get(shot), stage, l, {
    ...coverage,
    subjectName: entry => {
      if (entry.kind === 'character') return nameOf(entry.displayId);
      const name = pick(propDefs.get(entry.subject)?.name, l) || entry.subject;
      return tok?.get(entry.subject) ? name + T[l].refTag(tok.get(entry.subject)) : name;
    },
    render: (value, key) => {
      const ids = key === 'holder' && holderIds(rawPick(value, l), chars);
      if (!ids) return pick(value, l, tok);
      // A plain actor ID may default to the first costume. Prefer the one in this shot.
      const labels = [];
      const seen = new Set();
      for (const id of ids) {
        const actor = chars.get(id).c.id;
        if (seen.has(actor)) continue;
        seen.add(actor);
        const present = (shot.cast || []).filter(x => chars.get(x.char)?.c.id === actor);
        labels.push(nameOf(present.length === 1 ? present[0].char : id));
      }
      if (l !== 'en' || labels.length === 1) return labels.join('、');
      return labels.slice(0,-1).join(', ') + ' and ' + labels.at(-1);
    },
  });
}
function physicalMoment(shot, stage, l, tok = null, coverage = {}) {
  const description = physicalText(shot, stage, l, tok, coverage);
  if (!description) return '';
  if (stage === 'end') return T[l].endsWith(description);
  return (l === 'zh' ? '起始時，' : 'At the start, ') + description;
}
function videoEnding(shot, l, prose, tok = null, endCovered = !!prose) {
  const description = joinC([prose, physicalText(shot, 'end', l, tok, { endProse: endCovered })], l);
  return description ? T[l].endsWith(description) : '';
}
function videoEndProse(shot, l, tok = null) {
  const end = pick(shot.end, l, tok);
  if (!end) return '';
  const revealed = revealedChars(shot).map(({ v, hit }) => ({ key: v.id, hit }));
  return joinC([markRevealed(strip(end), revealed, tok, l), ...endGlows(shot, l)], l);
}
function imagePrompt(shot, l) {
  if (solidColor(shot)) return '';
  const sc = scenes.get(shot.scene) || {};
  const edit = shot.first_edit;
  const refs = frameRefsFor(shot);
  const tok = refTokens(refs, l, edit ? 1 : 0);
  const subs = castInOrder(shot).map((e) => subject(e, shot, l, true, tok));
  const lead = edit || framingFirst(shot);
  const base = REF_NUM ? refToken(1, l) : l === 'en' ? 'the supplied base image' : '提供的底圖';
  return withSuffix(joinS([
    edit ? l === 'en' ? `Edit ${base}. ${pick(edit.change, l)}` : `以${base}編輯：${pick(edit.change, l)}` : '',
    lead ? framing(shot, l) : '',
    ...subs,
    physicalText(shot, 'start', l, tok),
    pick(shot.props, l, tok),
    ...fxLooks(shot, l, tok),
    bgOf(shot, sc, l, tok),
    extrasOf(shot, l, tok),
    joinC([lightOf(shot, sc, l), ...fxLights(shot, l), paletteOf(shot, sc, l)], l),
    frameRefText(shot, l, tok, refs),
    lead ? '' : framing(shot, l),
    extraRefText(l, tok),
    ...referenceDirections(shot, refs, l, tok),
    pick(P.style_lock, l),
  ], l), IMAGE_SUFFIX);
}
function camTerm(shot, l) {
  const c = parseCam(shot);
  if (c.custom) return pick(shot.camera, l);
  if (l === 'en') return [...c.pre.map((p) => MOVE_PREFIX[p]), c.def.en].join(' ');
  return c.pre.join('') + c.def.zh;
}
// 運鏡改變取景時，尾幀不能只靠圖像編輯「調整構圖」：編輯模型保持原本的畫布
const END_CROP = new Set(['推近', '變焦推近']);
const END_WIDEN = new Set(['拉遠', '變焦拉遠']);
const END_SHIFT = { 左搖: '左', 左移: '左', 右搖: '右', 右移: '右', 上搖: '上', 下搖: '下' };
const END_NONE = new Set(['上升', '下降', '跟拍', '左環繞', '右環繞', '滑動變焦', '搖臂上升', '搖臂下降', '航拍前進', '航拍上升', '左甩', '右甩', '升降', '環繞', '搖臂', '航拍', '甩鏡']);
// 會改變取景的運鏡：end 要寫出運鏡之後的取景（推到多近、拉到多寬、升到多高、繞到哪一側），否則工具不知道停在哪裡
const FRAMING_MOVES = new Set([...END_CROP, ...END_WIDEN, '上升', '下降', '左環繞', '右環繞', '搖臂上升', '搖臂下降', '航拍前進', '航拍上升', '升降', '環繞', '搖臂', '航拍']);
const FRAMING_RE = /取景|景別|畫面|鏡頭|機位|視角|特寫|近景|中景|全景|遠景|拉寬|推到|俯瞰|\b(framing|frame|camera|close-up|wide|wider|tighter|closer|medium|view|overhead)\b/i;
/** 這一鏡的尾幀怎麼做：off＝不用尾幀；none＝運鏡改變透視、做不出來；crop／widen／shift＝先裁切或擴圖；edit＝直接圖像編輯。 */
function endMode(shot) {
  if (!neededTail.has(shot)) return 'off';
  if (shot.video_inputs?.last?.file) return 'existing';
  if (!rawPick(shot.end, langs[0])) return 'off';
  if (isStatic(shot)) return 'edit';
  const c = parseCam(shot);
  if (c.custom) return 'edit';
  if (END_NONE.has(c.base)) return 'none';
  if (END_CROP.has(c.base)) return 'crop';
  if (END_WIDEN.has(c.base)) return 'widen';
  if (END_SHIFT[c.base]) return 'shift';
  return 'edit';
}
const hasEndFrame = (shot) => ['edit', 'crop', 'widen', 'shift', 'existing'].includes(endMode(shot));
const noEndNote = (shot, l) => (endMode(shot) === 'none' ? T[l].noEnd(camTerm(shot, l)) : '');
/** end 把特效換到另一個狀態（{F02:半開}）時，那個狀態的發光：尾幀與影片提示詞的「結束時」都要寫，否則下一鏡的首幀會突然亮起來。 */
function endGlows(shot, l) {
  const glow = [];
  for (const m of rawPick(shot.end, langs[0]).matchAll(PROP_RE)) {
    const d = m[1][0] === 'F' ? fxDefs.get(m[1]) : null;
    if (!d || isPost(d) || !m[2]) continue;
    const g = fxField({ state: m[2].trim() }, d, 'light', l);
    const now = fxIn(shot).find((x) => x.d.id === d.id);
    if (g && g !== (now ? fxField(now.e, d, 'light', l) : '')) glow.push(g);
  }
  return glow;
}
function lastFramePrompt(shot, l) {
  if (!hasEndFrame(shot) || endMode(shot) === 'existing') return '';
  // end 寫到的狀態圖（{F02:半開}）另外掛在尾幀：第 1 張是首幀圖（底圖），狀態圖從第 2 張起，編號標在那個東西後面
  const er = endRefs(shot);
  const etok = REF_NUM && er.length ? new Map(er.map((r, k) => [r.key, refToken(k + 2, l)])) : null;
  let end = markRevealed(strip(pick(shot.end, l, etok)), er, etok, l);
  const glow = endGlows(shot, l);
  const mode = endMode(shot);
  // 拉遠、搖移要先擴圖：擴出來的那一塊沒有首幀可以照，背景的臨時演員要再寫一次，否則那一塊是空的
  end = joinC([end, physicalText(shot, 'end', l, etok, { endProse: !!end }), ...glow, mode === 'widen' || mode === 'shift' ? extrasOf(shot, l) : ''], l);
  const cam = isStatic(shot) ? '' : camTerm(shot, l);
  let text = mode === 'crop' ? T[l].lastFrameCrop(end, cam)
    : mode === 'widen' ? T[l].lastFrameWiden(end, cam)
      : mode === 'shift' ? T[l].lastFrameShift(end, cam, END_SHIFT[parseCam(shot).base])
        : T[l].lastFrame(end, cam);
  // 底圖（本鏡首幀）也是附件，有圖號時一律標成圖1，即使沒有另外掛狀態圖
  if (REF_NUM) text = text.replace(T[l].firstImg, T[l].firstImgRef(refToken(1, l)));
  const roles = referenceDirections(shot, er, l, etok);
  return withSuffix(roles.length ? joinS([text, ...roles], l) : text + T[l].stop.trim(), IMAGE_SUFFIX);
}
/**
 * 原生音訊替他生成聲音的「對白」：說話的人在這一鏡入鏡，而且不是只有背影或局部（和「沒有正面入鏡」的提示同一個標準）。
 * 回傳他在 cast 裡的那一筆；說話的人不在畫面裡時台詞照樣進表格與字幕，剪接時鋪。
 */
function onScreenSpeaker(shot) {
  const ln = isObj(shot.line) && shot.line.text && shot.line.type === '對白' ? shot.line : null;
  const id = ln ? chars.get(ln.who)?.c.id : null;
  return (id && (shot.cast || []).find((e) => !e.partial && chars.get(e.char)?.c.id === id)) || null;
}

// 電影同一句台詞可按字詞卡動作；分段時保留原字、空白和標點。
function splitDialogue(line) {
  const text = spokenText(line);
  const parts = [];
  let start = 0;
  for (const [index, cue] of line.cues.entries()) {
    const anchor = typeof cue?.after === 'string' ? cue.after.trim() : '';
    const at = anchor ? text.indexOf(anchor, start) : -1;
    if (at < 0 || text.indexOf(anchor, at + 1) >= 0) return { invalidAnchor: index };
    const end = at + anchor.length;
    parts.push({ text: text.slice(start, end), action: cue.action, tone: cue.tone });
    start = end;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return { parts };
}

// Reuse the actual line split and the selected audio mode for editorial locks.
function cueContext(shot) {
  const cues = lineCues(shot);
  const parts = cues.length ? splitDialogue(shot.line).parts : [];
  const lang = langs[0];
  return {
    speech: storyLink?.speech.get(shot.id),
    parts: parts.map(({text}, i) => ({
      after: cues[i]?.after.trim(),
      action: pick(cueAction(cues[i]), lang),
      quote: NATIVE_AUDIO ? (lang === 'zh' ? `“${text}”` : `"${text}"`) : ''
    }))
  };
}

// Reveal subtitles on authored beats only. Speech and performance cues remain intact.
const subtitleParts = new Map();
function checkSubtitleBreaks(shot) {
  const list = shot.line?.subtitle_breaks;
  if (list === undefined) return;
  const where = shot.id + '.line.subtitle_breaks';
  const timing = storyLink?.speech.get(shot.id);
  const deferred = storyLink?.deferredSpeech.has(shot.id);
  // A failed or blocked story connection already failed the build. Keep
  // checking each local split without manufacturing a missing-window error.
  const blocked = !storyLink && ep.story_link !== undefined && issues.some(x => x.level === '錯誤');
  if (!Array.isArray(list) || !list.length || typeof spokenText(shot.line) !== 'string') {
    err(where, '需要完整台詞和非空的 {after, at} 清單。');
    return;
  }
  if (!timing && !deferred && !blocked) {
    err(where, '需要已對時的完整台詞。');
    return;
  }
  const { parts } = splitDialogue({ ...shot.line, cues: list });
  if (!parts || parts.length !== list.length + 1 || parts.some(p => !p.text.trim())) {
    err(where, '請按原話順序逐字引用唯一的分界，每段都要有文字。');
    return;
  }
  const offset = timing ? timing.start - timing.at : 0;
  const start = [timing?.start ?? 0, ...list.map(item => Number.isFinite(item?.at) ? offset + item.at : NaN),
    timing?.end ?? Number(shot.duration)];
  if (start.some((x,i) => !Number.isFinite(x) || (i && Math.round(x*1000) <= Math.round(start[i-1]*1000)))) {
    err(where, 'at 是下段出字的鏡內秒數，須在話窗內遞增，取至毫秒後每段都有時長。');
    return;
  }
  if (blocked) return;
  if (deferred) {
    hint(where, '分批只驗鏡內次序和原文，揭詞時刻待整集核對，草稿字幕暫不輸出這句。');
    return;
  }
  subtitleParts.set(shot.id, parts.map(({text},i) => ({id:shot.id, text, a:start[i], b:start[i+1]})));
}

// A subtitle change says nothing about the mouth. Prefer a structured
// restart. Also recognise an isolated absolute time directly naming the
// next phrase, never a duration ("等 2 秒…") or a number in dialogue.
const inlineResume = /([，,。；;｜|][ \t]*)(\d+(?:\.\d+)?)(?=[ \t]*秒[ \t]*(?:才|再)接(?:下半句|下一句)(?=[，,。；;！!、 \t]|$))/gu;
function resumeInfo(cue) {
  const spoken = langs.flatMap(l=>[...rawPick(cue?.action,l).matchAll(inlineResume)].map(m=>Number(m[2])));
  return {at:cue?.resume_at !== undefined ? cue.resume_at : spoken[0], spoken};
}
function checkResumes(shot, parts, where) {
  const speech = storyLink?.speech.get(shot.id);
  const deferred = storyLink?.deferredSpeech.has(shot.id);
  const blocked = !storyLink && ep.story_link !== undefined && issues.some(x=>x.level==='錯誤');
  const cues = lineCues(shot);
  let last = null;
  for (const [i,cue] of cues.entries()) {
    const {at,spoken} = resumeInfo(cue);
    const path = where+'['+i+'].resume_at';
    const labels = langs.map(l=>videoTimeLabel.exec(normaliseShotClock(rawPick(cue?.action,l))));
    // An anchored word between the restart and this cue needs nonzero time.
    const intervening=/[\p{L}\p{N}]/u.test(parts[i]?.text??'');
    if (last && labels.some(label=>label && (Number(label[1])<last.at || (intervening&&Number(label[1])===last.at)))) {
      err(last.path,'續聲至下一個定時卡字動作之間要留出原話的時間。');
    }
    if (at===undefined) continue;
    const start = speech?.at ?? 0, end = speech?.until ?? Number(shot.duration);
    if (!speech && !deferred && !blocked) err(path,'續聲需先對好整句話窗。');
    if (!parts?.[i+1]?.text.trim()) err(path,'續聲之後須有未說的原話。');
    if (!Number.isFinite(at) || at<=start || at>=end || spoken.some(x=>x!==at) ||
        labels.some(label=>!label || Number(label[1])<start || Number(label[1])>=at || Number(label[2]??label[1])>at)) {
      err(path,'須在整句話窗內，晚於各語言段首卡字時點、不早於動作段末，並與明示續聲一致。');
    }
    if (deferred) hint(path,'分批先查鏡內次序，續聲與整句話窗待整集核對。');
    last={at,path};
  }
}
function continuedQuote(cue,who,text,lead,l,segment) {
  const {at}=resumeInfo(cue);
  if (!Number.isFinite(at)) return T[l].continues(who,text,lead);
  const local=roundVideoSeconds(at+(segment?.start??0));
  return l==='zh' ? `${who}，${segment ? '合併段' : '本鏡'}起算 ${local} 秒續說：“${text}”` :
    `${who} resumes (${segment ? 'group' : 'shot'}-local ${local}s): "${text}"`;
}

function checkDialogueCues(shot) {
  const line = shot.line;
  if (line?.cues === undefined) return;
  const where = `${shot.id}.line.cues`;
  if (!lineCues(shot).length) { err(where, '要填非空的 {after, action} 清單。沒有卡字動作時省略欄位'); return; }
  if (isStill(shot) || reuseClip(shot) || !onScreenSpeaker(shot)) {
    err(where, '卡字動作用於需要生成影片且說話者入鏡的對白');
    return;
  }
  const { invalidAnchor, parts } = splitDialogue(line);
  if (parts) checkResumes(shot,parts,where);
  if (invalidAnchor !== undefined) {
    err(`${where}[${invalidAnchor}].after`, '必須按台詞順序逐字引用 line.text，且在尚未分段的台詞中只出現一次');
  }
  for (const [index, cue] of line.cues.entries()) {
    const action = cue?.action;
    if (!hasTextInAllLanguages(action)) {
      err(`${where}[${index}].action`, '須提供各提示詞語言的可見動作');
    } else checkFrag(`${where}[${index}].action`, action, true);
    if (cue?.dub_action !== undefined && !hasTextInAllLanguages(cue.dub_action)) {
      err(`${where}[${index}].dub_action`, '須提供各提示詞語言的後配可見動作');
    }
    checkFrag(`${where}[${index}].tone`, cue?.tone);
  }
}

// 合併段的第一鏡也用組內時鐘；時窗只管整句，卡字動作不另猜秒數。
function deliveryTone(shot, l, segment) {
  const t = storyLink?.speech.get(shot.id);
  const tone = pick(shot.line?.tone, l);
  if (!t) return tone;
  const offset = segment?.start ?? 0;
  const range = `${roundVideoSeconds(offset + t.at)}–${roundVideoSeconds(offset + t.until)}`;
  const time = l === 'zh' ? `${segment ? '合併段' : '本鏡'}起算 ${range} 秒` : `${segment ? 'group' : 'shot'}-local ${range}s`;
  // The first quote is only part of the timed line. A cue may leave silence
  // before resumption. Do not invent a stop time or use the subtitle clock.
  const cues=lineCues(shot);
  const split=cues.length && splitDialogue(shot.line).parts?.length>1;
  const pause=split && cues.some(c=>resumeInfo(c).at!==undefined ||
    /(?:停口|[閉闭]嘴|收[聲声]|停[頓顿])|\b(?:pauses?|lips close)\b/iu.test(pick(c?.action,l)));
  let scope='';
  if(split) scope=l==='zh'?(pause?'整句含停頓':'整句時窗'):(pause?'whole line including pauses':'whole line');
  return joinC([scope, time, tone], l);
}
function dialogueParts(shot, l, tok = null, segment) {
  const spk = onScreenSpeaker(shot);
  if (!spk) return [];
  const cues = lineCues(shot);
  if (!NATIVE_AUDIO) return cues.map(cue => [cueText(cueAction(cue), l, tok, segment)]);
  const line = shot.line;
  const { c, v } = chars.get(spk.char);
  const language = pick(P.speech_lang, l);
  const overallTone = strip(deliveryTone(shot, l, segment));
  if (!cues.length) {
    const who = tagOf(c, v, l) || c.name;
    // Keep the author's punctuation even when a linked project is still missing this speech window.
    if (storyLink || (isObj(line.text) && line.text[langs[0]] == null)) {
      return [[{ quoted: T[l].says(who, spokenText(line), language, overallTone) }]];
    }
    return [[T[l].says(who, strip(pick(line.text, langs[0])), language, overallTone)]];
  }
  const { parts } = splitDialogue(line);
  if (!parts) return [];
  const who = videoPersonLabel(shot, spk, l);
  let lead = '';
  return parts.flatMap(({ text, action, tone }, index) => {
    const localTone = strip(pick(tone, l));
    const quoted = index === 0 ? T[l].says(who, text, language, joinC([overallTone, localTone], l)) :
      continuedQuote(cues[index-1],who,text,lead,l,segment);
    const local = cueText(action, l, tok, segment);
    const motion = segment?.start ? local.replace(inlineResume, (_,space,n)=>space+roundVideoSeconds(segment.start+Number(n))) : local;
    // 既有卡字動作若已寫「她才接下一句」，直接接上引號，保留觸發動作和主語。
    const hasSpeechLead = l === 'zh' && index < parts.length - 1 && resumeInfo(cues[index]).at===undefined &&
      /才(?:接下一句[。.]?|說[：:])$/u.test(motion);
    lead = hasSpeechLead ? motion.replace(/(?:接下一句[。.]?|說[：:])$/u, '說：') : '';
    return [[{ quoted, continues: index < parts.length-1 }], [index > 0 ? localTone : '', hasSpeechLead ? '' : motion]];
  });
}

const lineWords = text => text.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
function soundQuotesLine(shot, l) {
  const line = lineWords(spokenText(shot.line));
  return line.length >= 4 && lineWords(pick(shot.sound, l)).includes(line);
}
function quotedSpeechInEffect(shot, l) {
  const line = lineWords(spokenText(shot.line));
  for (const match of pick(shot.sound, l).matchAll(/“([^”\r\n]+)”|「([^」\r\n]+)」|"([^"\r\n]+)"/gu)) {
    const words = lineWords(match[1] ?? match[2] ?? match[3]);
    if (words && line.includes(words) && (words.length >= 2 || words === line)) return true;
  }
  return false;
}
function audibleEffects(shot, l) {
  // 混寫的舊稿須拆回 line 及 sound。音效模式保留環境底，避免要求念出台詞。
  return NATIVE_SFX && soundQuotesLine(shot, l) ? '' : pick(shot.sound, l);
}
function offscreenNativeLine(shot, l, segment) {
  const line = shot.line;
  if (!NATIVE_AUDIO || !line?.native_audio || !line.text || line.type === '對白') return [];
  const role = chars.get(line.who);
  const label = role ? pick(role.c.name, l) || tagOf(role.c, role.v, l) : l === 'zh' ? '旁白' : 'The narrator';
  const internal = line.type === '內心獨白';
  const speaker = l === 'zh' ? internal ? `${label}的內心聲` : `畫外的${label}` :
    internal ? `${label}'s inner voice` : `${label} (off screen)`;
  const entry = cueText(line.native_audio.entry, l, null, segment);
  const text = spokenText(line);
  const language = pick(P.speech_lang, l);
  const tone = deliveryTone(shot, l, segment);
  const spoken = joinC([speaker + (language ? `以${language}發聲` : '發聲'), tone], l);
  const quote = l === 'zh' ? `${spoken}：“${text}”` : T[l].says(speaker, text, language, tone);
  const voice = strip(role ? voiceOf(role.c, role.v, l) : pick(P.narrator_voice, l));
  return [entry, { quoted: quote }, voice && T[l].voiceNote(label, voice)];
}
function audioParts(shot, l, segment, includeOffscreen = true) {
  if (!NATIVE_SOUND) return [];
  const effects = audibleEffects(shot, l);
  const sound = segment ? effects : joinC([layered(shot, 'ambient_sound', l), effects], l);
  const out = [];
  const spk = NATIVE_AUDIO ? onScreenSpeaker(shot) : null;
  if (spk) {
    const { c, v } = chars.get(spk.char);
    const voice = strip(voiceOf(c, v, l));
    const who = lineCues(shot).length ? videoPersonLabel(shot, spk, l) : tagOf(c, v, l) || c.name;
    if (voice) out.push(T[l].voiceNote(who, voice));
  }
  if (sound) out.push(T[l].sound(sound));
  if (includeOffscreen) out.push(...offscreenNativeLine(shot, l, segment));
  // 合併段在共用說明交代聲音方案與後綴，不在各鏡重複。
  if (!segment && NATIVE_SFX) out.push(T[l].noVoice);
  if (!segment && pick(AUDIO_SUFFIX, l)) out.push(pick(AUDIO_SUFFIX, l));
  return out;
}
/** 靜幀鏡頭不跑影片：剪接時怎麼處理那張首幀圖。 */
function stillNote(shot) {
  const d = Number(shot.duration) || 0;
  const color = solidColor(shot);
  if (color) return `剪輯色底 ${color}，${d} 秒，使用剪輯器或本機渲染`;
  if (renderOf(shot) === '靜幀運鏡' && !isStatic(shot)) return `靜幀運鏡：只出首幀圖，剪接時在圖上做${camTerm(shot, 'zh')}，${d} 秒`;
  return `靜幀：只出首幀圖，畫面停 ${d} 秒`;
}
/**
 * 嘴由哪一句管。people 是那一句說到的人，talking 是會開口的人，closed 是要嘴唇閉合的人（表情延續句據此拿掉打架的子句）。
 * - 原生音訊：工具連人聲一起生成。說這句對白的人照常開口；畫面裡其他的人寫明沒有說話（others），
 *   沒有人在畫面裡說話（沒有台詞、畫外音、旁白，或說對白的人不在畫面裡、只有背影）就是畫面裡的人都沒有說話（quiet）
 * - 沒有原生音訊、這一鏡又有台詞時，影片工具常讓畫面裡的人自己開口。後配口型而說話的人正面入鏡：
 *   他的嘴唇保持閉合，口型之後用對口型工具做（dub）；其他情況（旁白、畫外音、說話的人背對鏡頭）：畫面裡的人都不說話（shut）
 */
function mouthPlan(shot) {
  const none = { mode: '', people: [], talking: [], closed: [] };
  const people = (shot.cast || []).filter((e) => !e.partial && isPerson(e));
  const ln = isObj(shot.line) && shot.line.text ? shot.line : null;
  const speakerId = ln && ln.type === '對白' ? chars.get(ln.who)?.c.id : null;
  const sp = speakerId ? people.find((e) => chars.get(e.char)?.c.id === speakerId) : null;
  if (NATIVE_AUDIO) {
    // 說話的人也可能是動物或器物：他不在 people 裡，但其他人一樣要寫明不開口。
    // 不在畫面裡或只有背影的人不生成聲音（onScreenSpeaker），畫面裡的人都沒有說話
    const speaker = onScreenSpeaker(shot);
    const quiet = people.filter((e) => e !== speaker);
    const talking = speaker && people.includes(speaker) ? [speaker] : [];
    if (!quiet.length) return { ...none, talking };
    return { mode: speaker ? 'others' : 'quiet', speaker, people: quiet, talking, closed: [] };
  }
  if (!ln || !people.length) return none;
  if (sp && DUB_LIPS) return { mode: 'dub', speaker: sp, people: [sp], talking: [], closed: [sp] };
  return { mode: 'shut', people, talking: [], closed: people };
}
function mouthNote(shot, l) {
  const mp = mouthPlan(shot);
  const tagE = (e) => { const h = chars.get(e.char); return tagOf(h.c, h.v, l) || h.c.name; };
  if (mp.mode === 'dub') return T[l].lipsDub(tagE(mp.speaker));
  if (mp.mode === 'shut') return T[l].lipsShut(mp.people.length);
  // 背景有臨時演員：不說「畫面裡的人都沒有說話」，和他們的交談聲打架；點名入鏡的角色
  if (mp.people.length && extrasOf(shot, l)) return T[l].quietNamed([...new Set(mp.people.map(tagE))]);
  if (mp.mode === 'others') return T[l].quietOthers(tagE(mp.speaker));
  if (mp.mode === 'quiet') return T[l].quiet(mp.people.length);
  return '';
}
/** 文字生影片的影片提示詞給影片工具：參考圖的指稱照 video_ref_mode、video_ref_syntax 寫。 */
function videoPrompt(shot, l) {
  if (isStill(shot) || reuseClip(shot)) return '';
  if (textOnly(shot)) return asTextRefs(() => videoPromptOf(shot, l));
  const body = videoKind(shot) === 't2v' ? asVideoRefs(() => videoPromptOf(shot, l)) : videoPromptOf(shot, l);
  return [shotVideoAssetBlock(shot, l), body].filter(Boolean).join('\n\n');
}
/** 純文字生影片：不掛圖，外貌與場景照文字完整寫，不標任何編號。 */
function asTextRefs(fn) {
  const keep = [REF_MODE, REF_NUM];
  [REF_MODE, REF_NUM] = [false, false];
  try { return fn(); } finally { [REF_MODE, REF_NUM] = keep; }
}

const videoTimeLabel = /^[^\S\r\n]*(\d+(?:\.\d+)?)[^\S\r\n]*(?:[-–—][^\S\r\n]*(\d+(?:\.\d+)?)[^\S\r\n]*)?(?:秒|s)[^\S\r\n]*[｜|]/iu;
const cueTimeLabels = new RegExp(videoTimeLabel.source+String.raw`[^\S\r\n]*`, 'gimu');

// Only a paragraph-leading local clock is a label. Durations, signs and speech
// elsewhere in the paragraph are content. Normalise before validation, ordering
// and conversion so the same cue cannot mean two times in a merged prompt.
const writtenShotClock = /^([^\S\r\n]*)(本[鏡镜]起算|shot-local)[^\S\r\n]*(\d+(?:\.\d+)?)[^\S\r\n]*(?:[-–—至到][^\S\r\n]*(\d+(?:\.\d+)?)[^\S\r\n]*)?(?:秒|s)[^\S\r\n]*[，,｜|][^\S\r\n]*/gimu;
function normaliseShotClock(text) {
  return text.replace(writtenShotClock, (_, space, prefix, from, to) =>
    space + from + (to == null ? '' : '–' + to) + 's | ');
}
const videoSentences = new Map(langs.map(l => [l, new Intl.Segmenter(l, { granularity: 'sentence' })]));
const openingQuotes = /[「『“‘（(【《]+$/u;
const roundVideoSeconds = n => Math.round(n * 1e6) / 1e6;
// 只在比較時排除累計秒數的浮點尾差，不逐鏡捨入或放寬到一幀。
const longerThan = (seconds, limit) => seconds > limit + 1e-9;

// 只換算段首的明示時間；台詞原文和動作中的停頓長度不改。
function cueText(value, l, tok, segment) {
  const text = pick(value, l, tok);
  const local = normaliseShotClock(text);
  const stamp=n=>roundVideoSeconds((segment?.start??0)+Number(n));
  return local.replace(cueTimeLabels,
    (_,from,to)=>stamp(from)+(to==null?'':'–'+stamp(to))+'s | ');
}

// A speech window belongs to the whole line. Only an explicit cue can split its
// clock. Keep quotes and their reactions in authored order, including untimed ones.
function videoPerformance(shot, l, tok, segment, motion = []) {
  const dialogue = dialogueParts(shot, l, tok, segment);
  const beats = videoBeats(shot);
  const ordinary = action => ({ action, dialogue, audio: audioParts(shot, l, segment) });
  if (!beats.length) return ordinary(motion.map(part => [part]));
  const speech = storyLink?.speech.get(shot.id);
  const off = NATIVE_AUDIO && speech && !dialogue.length ? offscreenNativeLine(shot, l, segment) : [];
  const voice = off.length ? [off] : dialogue;
  const entries = [];
  if (voice.length && NATIVE_AUDIO && speech) entries.push({ at: speech.at, row: 0 });
  if (dialogue.length && (!NATIVE_AUDIO || speech)) {
    for (const [i, cue] of lineCues(shot).entries()) {
      const label = videoTimeLabel.exec(cueText(cueAction(cue), l, tok));
      if (!label) continue;
      // For native speech the rows alternate quote, action. In dub mode only
      // actions survive. Never move a cue before the line that triggers it.
      const at = Number(label[1]);
      const row = NATIVE_AUDIO ? i * 2 + 1 : i;
      if (row < voice.length && at >= (entries.at(-1)?.at ?? 0)) {
        entries.push({at,row});
        const resume=NATIVE_AUDIO ? resumeInfo(cue).at : null;
        if (Number.isFinite(resume) && resume>at && row+1<voice.length) entries.push({at:resume,row:row+1});
      }
    }
  }
  // A cue with no clock stays with the preceding phrase. Leave the old layout
  // intact if nothing needs to move, including untimed FX and audio notes.
  const offset = segment?.start ?? 0;
  if (entries.length) entries[0].row = 0; // Keep undated lead-in with the first timed dub action.
  let next = 0;
  const action = videoBeatParagraphs(shot, l, tok, offset, (at, paragraphs) => {
    while (next < entries.length && entries[next].at < at) {
      const start = entries[next++].row;
      paragraphs.push(...voice.slice(start, entries[next]?.row));
    }
  });
  if (!next) return ordinary(action);
  return { action, dialogue: next < entries.length ? voice.slice(entries[next].row) : [],
    audio: audioParts(shot, l, segment, !off.length) };
}

function videoBeatParagraphs(shot, l, tok = null, offset = 0, insertBefore) {
  const paragraphs = [];
  let previous;
  const arriving = new Set();
  for (const beat of videoBeats(shot)) {
    let prose = pick(beat?.text, l, tok);
    if (!prose) continue;
    const at = beat.at;
    if (at !== undefined && at !== previous) insertBefore?.(at, paragraphs);
    if (at !== undefined && !arriving.has(at)) {
      arriving.add(at);
      const people = (shot.cast || []).filter(e=>e.enter_at===at && chars.has(e.char));
      if (people.length) {
        const entered = people.map(e=>subject(e, shot, l, true, tok));
        prose = joinS([prose, (l==='zh' ? '此時入畫：' : 'Entering now: ') + joinS(entered,l)],l);
      }
    }
    if (at !== undefined && at === previous) paragraphs.at(-1).push(prose);
    else paragraphs.push([at === undefined ? prose : roundVideoSeconds(offset + at) + 's | ' + prose]);
    previous = at;
  }
  return paragraphs;
}

function openingFraming(shot, l) {
  const framingText = framing(shot, l);
  if (!framingText || !videoBeats(shot).length) return framingText;
  return (l === 'zh' ? '起幅：' : 'Opening frame: ') + framingText;
}

function videoMotionParts(shot, l, tok) {
  const motion = cueText(shot.motion, l, tok);
  if (!motion) return [];
  const paragraphs = motion.split(/\r?\n/u).map(part => part.trim()).filter(Boolean);
  // 明寫的換行和時間標籤已定義分段。舊稿沒有分段時沿用原有的句子界線。
  if (paragraphs.length > 1 || videoTimeLabel.test(motion)) return paragraphs;
  let opening = '';
  return Array.from(videoSentences.get(l).segment(motion)).map(({ segment }, i, segments) => {
    const sentence = opening + segment.trim();
    opening = i < segments.length - 1 ? sentence.match(openingQuotes)?.[0] || '' : '';
    return opening ? sentence.slice(0, -opening.length).trimEnd() : sentence;
  }).filter(Boolean);
}

const videoParagraphs = (paragraphs, l) => paragraphs.map(parts => joinS(parts, l, true)).filter(Boolean).join('\n\n');

function videoPromptOf(shot, l) {
  const structured = videoBeats(shot).length > 0;
  const standalone = standaloneCamera(shot, l);
  const { text: suffix, param } = standalone;
  // A planned move starts at its authored beat, even when the opening frame is held.
  const camera = structured && !isStatic(shot) ? speedTerm(shot, l) : standalone.camera;
  // 文字生影片：影片工具自己掛參考圖，參考圖模式的指稱寫在這裡（end 用到的狀態圖也在清單裡）；純文字不掛圖、不標號
  const v = shot.video_inputs;
  const refs = !v && videoKind(shot) === 't2v' && !textOnly(shot) ? videoRefsFor(shot) : [];
  const tok = videoKind(shot) === 't2v' && !textOnly(shot) ? (v ? videoInputTokens(shot, l) : refTokens(refs, l)) : null;
  // 沒有尾幀圖（運鏡改變透視、工具只吃首幀、這一鏡關掉尾幀、文字生影片）時，結束的樣子寫進影片提示詞，工具才知道動作與運鏡停在哪裡
  const ends = videoUsesTail(shot) ? '' : videoEndProse(shot, l, tok);
  const endCovered = !!ends || (videoUsesTail(shot) && endMode(shot) !== 'existing' && !!pick(shot.end, l));
  const startSources = ['motion'];
  const motion = structured ? [] : videoMotionParts(shot, l, tok);
  const { action, dialogue, audio } = videoPerformance(shot, l, tok, undefined, motion);
  if (videoKind(shot) === 'i2v') {
    if (pick(v?.first?.use, l)) startSources.push('first_use');
    // 有卡字對白時，第一個未標秒數的 motion 段交代說話前的畫面。
    const opening = lineCues(shot).length && motion[0] && !videoTimeLabel.test(motion[0]) ? action[0] : [];
    return withSuffix(videoParagraphs([
      [structured && openingFraming(shot, l), camera, physicalMoment(shot, 'start', l, null, { startSources })],
      [...opening, ...faceHolds(shot, l), ambientOf(shot, l)],
      ...action.slice(opening.length),
      fxMotions(shot, l),
      ...dialogue,
      [videoEnding(shot, l, ends, null, endCovered)],
      [mouthNote(shot, l), keepLine(shot, l), suffix],
      audio,
    ], l), param);
  }
  const sc = scenes.get(shot.scene) || {};
  const fit = { mp: mouthPlan(shot), eyes: eyeChangers(shot), gazes: eyeChangers(shot, gazeChange) };
  const bound = structured && v?.mode === 'reference' && hasTextInAllLanguages(shot.frame)
    ? new Set(videoReferences(shot).flatMap(referenceSubjects)) : new Set();
  const cast = castInOrder(shot);
  const tags = cast.map(entry => {
    const hit = chars.get(entry.char);
    return hit ? tagOf(hit.c, hit.v, l) : '';
  });
  const subs = cast.map((entry, index) => {
    const hit = chars.get(entry.char);
    const name = tags[index];
    const short = hit && bound.has(hit.v.id) && name &&
      tags.filter(tag => tag.toLowerCase() === name.toLowerCase()).length === 1 ? name : '';
    return subject(entry, shot, l, true, tok, fit, short);
  });
  return withSuffix(videoParagraphs([
    [structured && openingFraming(shot, l)],
    [...subs, physicalMoment(shot, 'start', l, tok, { startSources }), pick(shot.props, l, tok), ...fxLooks(shot, l, tok),
      bgOf(shot, sc, l, tok), extrasOf(shot, l, tok), ambientOf(shot, l),
      joinC([lightOf(shot, sc, l), ...fxLights(shot, l), videoPaletteOf(shot, sc, l)], l), frameRefText(shot, l, tok, refs),
      joinC([!structured && framing(shot, l), camera], l), extraRefText(l, tok), !structured && pick(P.style_lock, l)],
    ...action,
    fxMotions(shot, l),
    ...dialogue,
    [videoEnding(shot, l, ends, tok)],
    [mouthNote(shot, l), structured && pick(P.style_lock, l), suffix],
    audio,
  ], l), param);
}
/** 負面詞：通用＋這一鏡的，首幀與尾幀用。影片另外加 negative_video（閃爍、變臉這類影片才有的毛病）。 */
const negativePrompt = (shot, l) => joinC([pick(P.negative_global, l), pick(shot.negative, l)], l);
const HAS_VIDEO_NEG = !NO_NEGATIVE && langs.some((l) => pick(P.negative_video, l));
const videoNegative = (shot, l) => joinC([pick(P.negative_global, l), pick(P.negative_video, l), pick(shot.negative, l)], l);
const keepEnd = (s) => feedsNext.has(s) || langs.some((l) => rawPick(s.end, l));
/** 有指定收尾就選最貼近成片的可用檔，避免把首段的動作或人聲誤當餘量。 */
function fittingClip(target, range = RANGE, lengths = CLIPS) {
  if (!range && !lengths.length) return undefined;
  if (target > (range ? range[1] : lengths[lengths.length - 1])) return null;
  if (range) {
    if (target <= range[0]) return range[0];
    return Math.min(range[1], Math.ceil(target));
  }
  return lengths.find((c) => c >= target);
}
function genLength(s) {
  const d = Number(s.duration) || 0;
  if (HAS_CLIP && d > MAX_CLIP) return null;
  return fittingClip(keepEnd(s) ? d : Math.min(d + TRIM, MAX_CLIP));
}

const chineseDigit = '零一二三四五六七八九';
function pauseSeconds(value) {
  const text = rawPick(value, langs[0]);
  const pauses = text.matchAll(/(?:靜停|静停|停頓|停顿|停口|靜默|静默)\s*(\d+(?:\.\d+)?|[一二三四五六七八九十兩两]+)\s*秒|\b(?:pause(?:s)?|stay silent)\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:seconds?|s)\b/giu);
  return Array.from(pauses, ([, zh, en]) => {
    if (Number.isFinite(Number(zh ?? en))) return Number(zh ?? en);
    const n = zh.replace(/[兩两]/gu, '二');
    if (n.length === 1 && n !== '十') return chineseDigit.indexOf(n);
    const tens = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/u.exec(n);
    return tens ? (tens[1] ? chineseDigit.indexOf(tens[1]) : 1) * 10 + (tens[2] ? chineseDigit.indexOf(tens[2]) : 0) : 0;
  }).reduce((a, b) => a + b, 0);
}

function checkVideoBeats(shot, duration) {
  if (shot.video_beats === undefined) return;
  if (!generatesVideo(shot)) err(shot.id, 'video_beats 僅用於生成影片的鏡頭');
  const beats = videoBeats(shot);
  if (!beats.length) {
    err(shot.id, 'video_beats 必須是非空的節拍清單 [{at?, text}]');
    return;
  }
  let previous = 0;
  for (const [index, beat] of beats.entries()) {
    const where = `${shot.id}.video_beats[${index}]`;
    if (!isObj(beat) || Object.keys(beat).some(key => !['at', 'text'].includes(key))) {
      err(where, '每個節拍要填 {at?, text}');
      continue;
    }
    if (!hasTextInAllLanguages(beat.text) || (isObj(beat.text) &&
        Object.keys(beat.text).some(key => !['zh', 'en'].includes(key) || typeof beat.text[key] !== 'string'))) {
      err(where, `text 必填，須為文字或包含所選語言 ${langs.join('、')} 的片段`);
    } else {
      checkFrag(`${where}.text`, beat.text, true);
      if (langs.some(l => normaliseShotClock(pick(beat.text, l)).split(/\r?\n/u).some(part => videoTimeLabel.test(part.trim())))) {
        err(where, '節拍的時間只填在 at，text 不另寫時間標籤');
      }
    }
    if (beat.at === undefined) continue;
    if (!Number.isFinite(beat.at) || beat.at < 0 || beat.at >= duration || beat.at !== roundVideoSeconds(beat.at)) {
      err(where, `at 須為 0 到成片 ${duration} 秒之間的數字（不含終點，小數最多六位）`);
    } else if (beat.at < previous) {
      err(where, 'at 須按鏡內時間排列');
    } else {
      previous = beat.at;
    }
  }
}

function checkVideoPromptStates(s, d) {
  checkVideoBeats(s, d);
  if (isStill(s) || reuseClip(s)) return;
  const generated = genLength(s) ?? d;
  const cues = lineCues(s);
  const motion = [...motionTextValues(s), ...cues.map(cueAction)];
  const problem = [];
  const notes = [];
  let budget = 0;
  for (const l of langs) {
    // A native offscreen entry may overlap movement. Validate its labels
    // independently, not as a later cue.
    const clocks = [motion];
    if (NATIVE_AUDIO && s.line?.native_audio?.entry) clocks.push([s.line.native_audio.entry]);
    for (const track of clocks) {
      let previous = 0;
      for (const part of track.flatMap(value => normaliseShotClock(rawPick(value, l)).split(/\r?\n/u))) {
        const tag = videoTimeLabel.exec(part.trim());
        if (!tag) continue;
        const from = Number(tag[1]);
        const to = Number(tag[2] ?? tag[1]);
        const label = tag[0].trim();
        if (from < previous || to < from || to > generated) problem.push(`時間段 ${label} 倒序、重疊或超過生成時長 ${generated} 秒`);
        else if (to > d) notes.push(`時間段 ${label} 超過成片 ${d} 秒，請確認裁切保留動作`);
        previous = to;
      }
    }
    if (NATIVE_SFX && soundQuotesLine(s, l)) notes.push('原生音效的 sound 混入了 line 台詞，本鏡的 sound 不送出。請將音效與人聲拆開');
    const speechTrigger = /停口|開口|开口|說完|说完|接下一句|說到|说到|\b(?:after speaking|starts? speaking|stops? speaking|next line)\b/iu;
    if (!NATIVE_AUDIO && cues.some(c => speechTrigger.test(pick(cueAction(c), l)))) {
      notes.push('後配卡字動作仍依賴人聲。請用 dub_action 寫可見動作，把對詞安排放在 post');
    }
  }
  if (s.line?.native_audio !== undefined && (!isObj(s.line.native_audio) || !s.line.text ||
      !['畫外音', '內心獨白', '旁白'].includes(s.line.type) ||
      (s.line.native_audio.entry !== undefined && !hasTextInAllLanguages(s.line.native_audio.entry)))) {
    problem.push('line.native_audio 僅用於畫外音、內心獨白或旁白，可填各語言的 entry');
  }
  if (s.line?.text) budget = motion.reduce((sum, value) => sum + pauseSeconds(value), 0);
  const speech = s.line?.text ? speakSeconds(s.line.text) + 0.3 : 0;
  if (budget && speech + budget > d) notes.push(`對白／旁白和明寫停頓約需 ${(speech + budget).toFixed(1)} 秒，成片只有 ${d} 秒（生成 ${generated} 秒）`);

  for (const actor of s.cast || []) {
    if (actor.reveal_in_end !== undefined && (typeof actor.reveal_in_end !== 'boolean' || actor.reveal_in_end &&
        (!actor.partial || !revealedChars(s).some(({ v }) => v.id === actor.char)))) {
      problem.push('reveal_in_end 需要首幀只露局部，並在拉遠或搖移的 end 點名新露出臉的角色');
    }
    const face = pick(actor.face, 'zh');
    const gaze = pick(actor.gaze, 'zh');
    if (gaze && /瞳孔.{0,4}(?:朝|往|偏)|(?:視線|目光)(?:落在|轉向|直盯|看向)/u.test(face)) {
      notes.push(`${actor.char} 在 face 和 gaze 都指定視線，請合成一個首幀視線目標`);
    }
    const hands = pick(actor.hands, 'zh');
    const action = motionTextValues(s).map(value => pick(value, 'zh')).join('。');
    if (/右(?:手|掌)[^。；，]{0,8}(?:張開|伸開|打開)/u.test(hands) &&
        /^((?!握住|握緊|握拳|收攏|合攏).)*?右(?:手|掌)[^。；，]{0,8}打開/u.test(action)) {
      notes.push(`${actor.char} 的右手在首幀已張開，請核對 motion 是否重做同一動作`);
    }
  }
  for (const message of new Set(problem)) err(s.id, message);
  for (const message of new Set(notes)) warn(s.id, message);
}
function trimAdvice(s) {
  if (isStill(s)) return '';
  const g = genLength(s);
  const start = reusesLast(s);
  const end = keepEnd(s);
  const sameLength = g === Number(s.duration);
  if (g === null || (!g && !start && !end)) return '';
  const notes = [];
  if (start) notes.push('保留上一鏡實際末幀接入的首幀');
  if (feedsNext.has(s)) notes.push('保留交給下一鏡的實際末幀');
  else if (end) notes.push('保留設計的收尾落點');
  if (!sameLength) {
    if (start && end) notes.push('若有多餘秒數，只調整中段可伸縮的停頓；沒有合適停頓就重排動作節拍再生成');
    else if (end) notes.push('開頭確認有空拍才可裁；起手已在動作中時，改調整停頓或重排節拍');
    else if (start) notes.push('只裁確認可省的尾段');
    else notes.push('只裁確認可省的頭尾空拍');
  }
  notes.push(s.line?.text ? '配上成片聲軌，保留完整音節、對應表演與必要停頓' : '按成片秒數回看關鍵動作與聲音節拍');
  const timing = g ? `，建議生成 ${g} 秒段` : start && end ? '，工具秒數待定，優先選成片長度' : '，工具秒數待定';
  return `成片 ${s.duration} 秒${timing}；${notes.join('；')}`;
}
const measure = (s, l) => (l === 'zh' ? [...s].length : (s.match(/\S+/g) || []).length);
function checkLimit(id, kind, s, l, label = kind === 'image' ? '首幀圖像' : '影片') {
  const max = Number(LIMITS?.[kind]?.[l]);
  if (!(max > 0)) return;
  const n = measure(s, l);
  if (n > max) {
    warn(id, `${label}提示詞（${l}）有 ${n} ${l === 'zh' ? '字' : '個詞'}，超過工具上限 ${max}；用 bg 縮短背景、把背影角色設成 partial、填 outfit_top，或精簡走位描述`);
  }
}

// ---------- 資產提示詞（母圖、場景定稿圖、道具圖） ----------
const assets = []; // {id, kind, lang, ar, prompt, focus}
// detail：只進資產圖（設定圖、場景定稿圖、機位背景圖、道具圖）的細節，不進鏡頭提示詞。
// 鏡頭的片段要精簡（每多一個細節就多一個做錯的地方），參考圖卻要看得出做工、材質與磨損，兩者分開寫。
// 角色的 detail 寫的是第一個形態的身體；有自己 look 的形態（原形）長得不一樣，只用形態自己的 detail
const charDetail = (c, v, l) => (pick(v?.look, l) ? '' : pick(c.detail, l));
// 頭像與表情組圖用不到的身體描述：手、指甲、腳、腰、身形、身高、頭身比（「約七頭身」，全身設定圖照寫）
const BODY_ONLY_RE = /手|指甲|手指|指[節节]|(?<!巴)掌|腕|肘|[腳脚]|腿|腰|臀|膝|身形|身材|身板|[體体]型|身高|[個个]子|胸|手臂|[頭头]身|\b(hands?|fingers?|fingertips?|thumbs?|nails?|knuckles?|palms?|wrists?|elbows?|arms?|legs?|feet|waist|hips?|build|tall|height|chest|head[- ]to[- ]body)\b/i;
// 服裝裡畫在胸部以下的東西：頭像與表情組圖只畫到胸口，寫了腰帶、圍裙、褲子、鞋，工具會把畫面拉遠
const OUTFIT_LOW_RE = /腰帶|皮帶|圍裙|褲|鞋|靴|襪|\b(belts?|aprons?|trousers|pants|jeans|shorts|shoes|boots|sneakers|socks|sandals|heels)\b/i;
// 頭髮：寫了「及腰」也要留著，只拿掉長度，否則整句髮型都不見了
const HAIR_RE = /髮|辮|馬尾|髻|瀏海|劉海|\b(hair\w*|ponytails?|braids?|plaits?|buns?|bangs|fringe|curls|locks|waves)\b/i;
/** 頭髮的長度修飾拿掉（頭像畫不到腰）：「黑色及腰直髮」→「黑色長直髮」，「waist-length black hair」→「long black hair」。 */
function hairForHead(text, l) {
  if (l === 'en') {
    let s = text.replace(/\b(?:waist|hip|chest|back|mid-back|knee|floor|thigh)[- ]length\b/gi, 'long');
    const cut = s.replace(/\s*\b(?:(?:that\s+)?(?:falls?|falling|hangs?|hanging|reach(?:es|ing)?|flows?|flowing)\s+(?:down\s+)?(?:(?:to|past)\s+)?|(?:down\s+)?(?:to|past)\s+)(?:(?:his|her|their|the)\s+)?(?:waist|hips|knees|thighs|lower back|back|chest)\b/gi, '');
    if (cut !== s) s = /\blong\b/i.test(cut) || /^(his|her|their)\b/i.test(cut.trim()) ? cut : cut.replace(/^(\s*(?:an?|the)\s+)?/i, (m) => `${m || ''}long `);
    return s.replace(/\s{2,}/g, ' ').trim();
  }
  const cut = text.replace(/(?:長|垂|披|留)?(?:到|至|及|過)(?:腰|臀|膝|腿|背|胸)(?:部|間|際|下|上|前)?的?/g, '');
  if (cut === text || cut.includes('長')) return cut;
  return cut.replace(/頭髮|直髮|捲髮|卷髮|鬈髮|辮子|髮/, (m) => `長${m}`);
}
/** 頭像與表情組圖的描述：拿掉畫在胸部以下的子句（outfit 另外拿掉腰帶、褲子、鞋），寫到頭髮的子句只拿掉長度。 */
const headOnly = (text, l, outfit = false) => (text ? text.split(l === 'en' ? /,\s*/ : '，')
  .map((x) => (HAIR_RE.test(x) ? hairForHead(x, l) : x))
  .filter((x) => x && (HAIR_RE.test(x) || (!BODY_ONLY_RE.test(x) && !(outfit && OUTFIT_LOW_RE.test(x)))))
  .join(T[l].sep) : text);
/**
 * 表情組圖有幾格：中文有分號就用分號分（一個表情裡可以有頓號：「眉頭微皺、嘴唇抿緊」），沒有才看頓號、再看逗號；
 * 英文用分號分（沒有分號才看逗號）。
 */
function exprCount(text, l) {
  const s = String(text || '').trim();
  if (!s) return 0;
  const sep = l === 'en' ? (s.includes(';') ? /\s*;\s*/ : /\s*,\s*/) : (/[；;]/.test(s) ? /[；;]/ : s.includes('、') ? '、' : /[，,]/);
  return s.split(sep).filter((x) => x.trim()).length;
}
/**
 * 組圖的格數與排法（text）和讀的順序（order）：三格以內排一排，四到八格排兩排，九格以上三排。
 * 只有一格（或沒寫）回傳 null，提示詞不寫格數。
 */
function gridOf(n, l) {
  if (!(n > 1)) return null;
  const rows = n <= 3 ? 1 : n <= 8 ? 2 : 3;
  const cols = Math.ceil(n / rows);
  const last = n - cols * (rows - 1);
  let text;
  if (l === 'en') {
    text = rows === 1 ? `${n} panels in a single row`
      : last === cols ? `${n} panels in ${rows} rows of ${cols}`
        : rows === 2 ? `${n} panels, ${cols} on the top row and ${last} on the bottom row` : `${n} panels in ${rows} rows of ${cols}, ${last} on the last row`;
    return { text, order: rows > 1 ? 'from left to right and top to bottom' : 'from left to right' };
  }
  const zn = (k) => (k <= 12 ? ['零', '一', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][k] : String(k));
  text = rows === 1 ? `共${zn(n)}格，橫向排成一排`
    : last === cols ? `共${zn(n)}格，排成${zn(rows)}排、每排${zn(cols)}格`
      : rows === 2 ? `共${zn(n)}格，上排${zn(cols)}格、下排${zn(last)}格` : `共${zn(n)}格，排成${zn(rows)}排、每排${zn(cols)}格，最後一排${zn(last)}格`;
  return { text, order: rows > 1 ? '由左到右、由上到下' : '由左到右' };
}
const CHARACTER_SHEET = {
  zh: {
    title: '一張橫幅整合型角色設定圖，所有視圖與細節用同一形態、同一套造型。上排的視圖橫跨整張圖寬，下排才放頭像、表情或狀態與局部特寫',
    lighting: PHOTO ? '同一棚拍環境的寫實定妝與細節照片，純灰色背景，柔和均勻的光線' : '純淺灰背景，均勻柔光',
    views: '四格全身圖，每格只有同一角色的一個角度，由左到右依序是正面、正側面、背面、四分之三側面，每個角度各一格',
    align: '各視圖共用比例。在各格間的留白處畫兩條細灰水平線，貼齊全身圖的最高處（頭頂）和最低處（腳底）。非人形或局部用相同可見的部位對齊',
    projection: PHOTO ? '長焦鏡頭平視拍攝、沒有透視變形' : '正交視角不帶透視',
    pose: (person) => person ? '同一自然站姿，表情平靜' : '同一自然姿態或日常狀態',
    scale: '旁邊留一個灰色的成年人剪影作為比例參考，與主體分開',
    upper: (views) => `上排呈現${views}`,
    portrait: '下排左側放一張大幅正面中性頭像，清楚呈現五官、髮型和辨識記號',
    expressionRow: '下排中段的表情組使用同一臉部角度與均勻光線',
    stateRow: '下排的局部與狀態組沿用同一主體的造型與辨識特徵',
    details: '下排右側放兩到三格獨立特寫，呈現已設定的材質、圖案與配件，局部對應上排的位置與造型。有設定隨身道具時，留其中一格呈現該道具。把取自這套造型的少量無字色票放在最外側',
    spacing: '各格留出可單獨裁切的空白，畫面乾淨且無文字、數字、標籤與浮水印',
  },
  en: {
    title: 'one landscape integrated character reference sheet, showing the same form and outfit in every view and detail. The turnaround views span the entire width of the upper row. Portraits, expressions or states, and detail crops go in the lower row',
    lighting: PHOTO ? 'Photorealistic costume and detail photos in the same studio, with a plain grey backdrop and soft even lighting' : 'Plain light grey background and soft even lighting',
    views: 'exactly four evenly spaced full-body panels, one figure in each panel. From left to right show front, strict side profile, rear and three-quarter front, each angle shown once',
    align: 'all views at the same scale. Draw two thin grey horizontal guides in the gaps. The upper guide sits at the topmost point of each full-body silhouette and the lower guide sits at the soles. For a non-human subject or partial figure align matching visible points',
    projection: PHOTO ? 'shot at eye level with a long lens to avoid perspective distortion' : 'orthographic views without perspective distortion',
    pose: (person) => person ? 'the same relaxed standing pose and neutral expression throughout' : 'the same natural resting pose or normal state throughout',
    scale: 'a plain grey adult human silhouette at the side for scale, separate from the subject',
    upper: (views) => `The upper row shows ${views}`,
    portrait: 'A large neutral front-facing portrait at the lower left, clearly showing the facial features, hairstyle and identifying marks',
    expressionRow: 'Use the same face angle and even lighting across the expression panels in the lower centre',
    stateRow: 'The detail and state panels in the lower row keep the same form and identifying features',
    details: 'Use two or three separate close-ups at the lower right for established materials, patterns and accessories, matching their design and placement in the upper views. Dedicate one of these panels to a personal prop when one is specified. Put a small set of unlabelled colour swatches sampled from this outfit at the edge',
    spacing: 'Leave clear space around each panel so it can be cropped separately. Keep the image free of text, numbers, labels and watermarks',
  },
};

function integratedCharacterSheet(c, v, l, group) {
  const t = T[l];
  const board = CHARACTER_SHEET[l];
  const form = kindOfForm(c, v);
  const person = PERSON_KINDS.has(form) && !group;
  const ownViews = pick(v.sheet_views, l);
  const views = group ? t.group(group, ownViews) : joinC([
    ownViews || board.views, board.align, board.projection, ownViews ? '' : board.pose(person),
    form === '異獸' ? board.scale : '',
  ], l);
  const expressions = group ? '' : pick(form === kindOf(c) ? c.expressions : undefined, l) || (person ? t.expr : '');
  const grid = gridOf(exprCount(expressions, l), l);
  return joinS([
    board.title,
    board.lighting,
    board.upper(views),
    person ? board.portrait : '',
    expressions ? joinS([
      person ? board.expressionRow : board.stateRow,
      person ? t.faces(expressions, grid) : t.states(expressions, grid),
    ], l) : '',
    board.details,
    board.spacing,
  ], l);
}

// 每類資產圖的建議畫幅：設定圖與組圖要橫幅才放得下並排的幾個角度，道具與特效方形，機位背景圖跟影片一樣
const AR = { sheet: '16:9', face: '3:2', set: '16:9', master: '16:9', prop: '1:1', fx: '1:1', plate: P.aspect || '16:9' };
for (const { c, vs } of charList) {
  const kind = kindOf(c);
  const n = groupOf(c);
  vs.forEach((v, i) => {
    for (const l of langs) {
      const customSheet = pick(v.sheet, l);
      const ownLook = pick(v.look, l);
      const form = kindOfForm(c, v);
      const sheet = customSheet
        ? (n ? T[l].group(n, customSheet) : T[l].sheet(customSheet, PERSON_KINDS.has(form) && !ownLook))
        : integratedCharacterSheet(c, v, l, n);
      if (i > 0 && !customSheet && !ownLook) {
        // 第二個以後的造型：從第一個造型的設定圖改，臉才不會變
        const change = joinC([pick(v.outfit, l), pick(v.state, l), pick(v.detail, l)], l);
        // 這個造型改了頭髮（一縷濕髮、剪短、綁起來）：底圖的髮型就不能「保持不變」
        const base = clausesOf(joinC([pick(vs[0].outfit, l), pick(vs[0].state, l), pick(vs[0].detail, l)], l), l);
        const keepHair = !clausesOf(change, l).some((x) => HAIR_RE.test(x) && !base.includes(x));
        assets.push({
          id: v.id, kind: `設定圖（由 ${vs[0].id} 改）`, lang: l, ar: AR.sheet,
          assetKind: '設定圖', editSource: `${vs[0].id} 設定圖`,
          ...assetPrompt(() => joinS([T[l].variantEdit(vs[0].id, change, keepHair, srcTok(l)), sheet], l)),
          focus: `臉與體型和 ${vs[0].id} 對得上，各視圖、局部與色票採同一套修改後的造型`,
        });
      } else {
        // 第一個造型，或有自己 look 的形態（原形和人形長得不一樣，不能從人形改）
        const who = joinC([lookOf(c, v, l), statureOf(c, v, l), pick(v.outfit, l), pick(v.state, l), pick(c.marks, l), charDetail(c, v, l), pick(v.detail, l)], l);
        assets.push({
          id: v.id, kind: '設定圖', lang: l, ar: AR.sheet,
          prompt: joinS([who, sheet, pick(P.style_lock, l)], l),
          focus: n
            ? `正面有指定的 ${n} 人，各自的衣著與比例清楚，補拍視角的角色和正面對得上`
            : customSheet ? '各視圖的外貌、辨識記號、造型與比例一致，按指定姿勢和尺度對齊'
              : '各視圖的外貌、辨識記號、造型與比例一致，基準線對齊。各局部與色票對得上這套造型，各格可獨立裁切',
        });
      }
    }
  });
  // 頭像與表情組圖都用第一個造型的上半身服裝；外貌、記號與細節裡講手、身形、身高的句子拿掉，
  // 不然工具會把手畫到臉旁邊，或為了身形把畫面拉遠
  const v0 = vs[0];
  // 動物、器物、異獸的狀態組圖不是半身像：尾巴膨起、壺蓋跳動都要看到全身，描述照原樣
  const only = (text, l, outfit) => (NONHUMAN.has(kind) ? text : headOnly(text, l, outfit));
  const bust = (l) => joinC([only(lookOf(c, v0, l), l), only(pick(v0.outfit_top, l) || pick(v0.outfit, l), l, true), only(pick(c.marks, l), l), only(charDetail(c, v0, l), l)], l);
  if (!c.minor && !n && !NONHUMAN.has(kind) && !c.expressions) {
    hint(c.id, `${c.name || c.id} 沒有寫 expressions，表情組圖會用預設的「平靜、微笑、難過、生氣」，不一定是這個角色會有的表情。照原文寫三四個這個角色會出現的表情，寫成看得見的眉、眼、嘴（「眉頭微皺、嘴唇抿緊」），表情之間用「；」分開，見 shared/production/prompt-writing.md 的情緒對照表`);
  }
  // Only the first look is attached. Cite that input in both the visible
  // prompt and the binding template, without inheriting its panel layout.
  const study = (l, sheet) => assetPrompt(() => {
    const src=srcTok(l);
    const guide=src && (l==='zh'
      ? src+'只用於辨認同一角色與造型，構圖、姿勢及分格依下文'
      : 'Use '+src+' for character identity and design only. Follow the framing, pose and layout below');
    return joinS([guide,bust(l),sheet,pick(P.style_lock,l)],l);
  });
  if (hasFace(c, v0)) {
    for (const l of langs) assets.push({
      id: c.id, kind: '頭像', lang: l, ar: AR.face,
      reference: `${v0.id} 設定圖`,
      ...study(l,T[l].face),
      focus: `清楚看得出臉型、五官與入畫記號，和 ${v0.id} 設定圖對得上`,
    });
  }
  if (!c.minor && !n && !(NONHUMAN.has(kind) && !c.expressions)) {
    // 幾格照中文的寫法數（只出英文時照英文），兩種語言的組圖格數才會一樣
    const cl = langs.includes('zh') ? 'zh' : langs[0];
    const cells = exprCount(pick(c.expressions, cl) || T[cl].expr, cl);
    for (const l of langs) {
      // 非人角色沒有「半身」，表情也多半是耳朵、尾巴、光這類狀態
      const sheet = NONHUMAN.has(kind) ? T[l].states(pick(c.expressions, l), gridOf(cells, l)) : T[l].faces(pick(c.expressions, l) || T[l].expr, gridOf(cells, l));
      assets.push({
        id: c.id, kind: '表情組圖', lang: l, ar: AR.set,
        reference: `${v0.id} 設定圖`,
        ...study(l,sheet),
        focus: `共 ${cells} 格，各格是同一個主體，情緒或狀態按指定次序有清楚差別`,
      });
    }
  }
}
for (const s of scenes.values()) {
  // 同一個空間的後一個場景（space 一字不差）：拿第一個的定稿圖改光線與時間，不另外從文字生成
  const base = sameSpaceBase.get(s.id);
  for (const l of langs) {
    if (base) {
      const own = pick(s.detail, l);
      const change = joinC([pick(s.light, l), pick(s.time, l), pick(s.palette, l)], l);
      assets.push({
        id: s.id, kind: `場景定稿圖（由 ${base.id} 改）`, lang: l, ar: AR.master,
        assetKind: '場景定稿圖', editSource: `${base.id} 場景定稿圖`,
        ...assetPrompt(() => T[l].sceneEdit(base.id, change, own && own !== pick(base.detail, l) ? strip(own) : '', srcTok(l)) + T[l].stop.trim()),
        focus: `格局與固定陳設和 ${base.id} 對得上，時段、光色與指定變化符合本場，場景保持無人`,
      });
      continue;
    }
    assets.push({
      id: s.id, kind: '場景定稿圖', lang: l, ar: AR.master,
      focus: '空間格局、材質與主光方向符合場景設定，畫面無人',
      prompt: joinS([joinC([pick(s.space, l), pick(s.detail, l)], l), joinC([pick(s.light, l), pick(s.time, l), pick(s.palette, l)], l), T[l].master, pick(P.style_lock, l)], l),
    });
  }
}
/**
 * 機位背景圖要清楚。bg 是替鏡頭寫的，常帶著景深（「背景虛化」「softly out of focus」）；照抄進背景圖，參考圖本身就是糊的，
 * 用它的鏡頭也跟著糊。背景圖的提示詞拿掉這些字眼，也拿掉開頭的「背景是」（背景圖整張就是背景）。
 * 中文的「，；、」都當分句（拿掉一句時連它前面的標點一起拿掉）；英文連同前面的副詞拿掉（softly blurred）。
 * 霧、朦朧、hazy 是空氣裡的東西，不是景深，留著。
 */
const DOF_ADV_EN = '(?:(?:very|softly|slightly|gently|heavily|lightly|a little)\\s+)?';
const DOF_WORD_EN = '(?:out-of-focus|out of focus|blurred|blurry|defocused|soft-focus|in soft focus)';
const DOF_ADV_ZH = '(?:略為|略微|微微|稍微|輕微|有些|有點|整片|一片)?';
const DOF_WORD_ZH = '(?:虛化|虛焦|失焦|模糊)';
// 「虛化的」前面只能是句首或地方（窗外模糊的燈光）；「輪廓模糊的山」拿掉會剩下「輪廓山」，照原樣留著
const DOF_PLACE_ZH = '背景|窗外|門外|遠處|遠方|後方|身後|前景|後景|外面';
// 句尾的景深拿掉後只剩「輪廓」「邊緣」這類說樣子的詞：一起拿掉（「山的輪廓有點模糊」→「山」）
const DOF_ATTR_ZH = /的?(?:輪廓|邊緣|線條|細節|樣子)$/;
function plateBg(text, l) {
  if (!text) return text;
  if (l === 'en') {
    // 整句都是景深（softly out of focus、blurred background、bokeh）就整句拿掉
    const whole = new RegExp(`^(?:(?:the|a)\\s+)?(?:(?:${DOF_ADV_EN}${DOF_WORD_EN})\\s+)?(?:background|backdrop)?\\s*(?:is\\s+)?(?:${DOF_ADV_EN}${DOF_WORD_EN})?$|^(?:(?:with\\s+)?(?:a\\s+)?shallow depth of field|(?:soft\\s+|warm\\s+)?bokeh)$`, 'i');
    return text.split(/,\s*/).map((c) => (whole.test(c.trim()) ? '' : c
      .replace(/\b(?:dissolving|melting|blurring)?\s*(?:in|into|as)\s+(?:soft\s+|warm\s+)?bokeh\b/gi, '')
      .replace(/\bbokeh\s+(?=\w)/gi, '')
      .replace(new RegExp(`\\b${DOF_ADV_EN}${DOF_WORD_EN}\\s+`, 'gi'), '') // softly blurred warm bulbs
      .replace(new RegExp(`\\s+${DOF_ADV_EN}${DOF_WORD_EN}$`, 'gi'), '') // the far end out of focus
      .replace(/\s{2,}/g, ' ').trim()))
      .filter((c) => c && !whole.test(c)).join(', ');
  }
  // 留著分句後面的標點：拿掉一句時連它後面的標點一起拿掉，其他句子原本的「、」「；」不變
  const segs = text.split(/([，；、,;])/);
  const out = [];
  let kept = -1;
  for (let i = 0; i < segs.length; i += 2) {
    let c = segs[i].trim()
      .replace(/^背景是/, '')
      .replace(new RegExp(`(?:^|(?<=${DOF_PLACE_ZH}))(?:背景)?${DOF_ADV_ZH}${DOF_WORD_ZH}的`, 'g'), ''); // 虛化的窗框
    const cut = c.replace(new RegExp(`${DOF_ADV_ZH}${DOF_WORD_ZH}(?:成(?:一片|一團)?(?:光斑|光點|色塊)|成一片)?$`), ''); // 窗外略為虛化、模糊成一片光斑
    c = (cut === c ? c : cut.replace(DOF_ATTR_ZH, '')).trim();
    if (/^(?:背景|窗外|遠處|後方|身後|前景|後景|淺景深)?$/.test(c)) c = '';
    if (!c) continue;
    out.push(kept >= 0 ? segs[kept + 1] : '', c);
    kept = i;
  }
  return out.join('');
}
// Scene masters and shared grids belong to the project. Camera plates are pixel crops.
const plateAssets = [];
const plateCrops = [];
const gridKind = '場景九宮格';
const independentGrids = new Map();
const setupViews = new Map();
const sceneImageInputs = new Map();
const sceneAnchorText = (s, l) => joinS(['space', 'detail', 'light', 'time'].map(k => pick(s[k], l)), l);
function legacyCameraView(u, l) {
  const sc = scenes.get(u.scene) || {};
  const used = (ep && Array.isArray(ep.shots) ? ep.shots : []).filter((s) => s.setup === u.id);
  const heights = [...new Set(used.map((s) => spec(s).height))];
  const hgt = heights.length === 1 ? heightWords(heights[0]) : null; // 這個機位的鏡頭都同一個高度時才寫
  const angles = [...new Set(used.map((s) => spec(s).angle || '平視'))];
  const ang = angles.length === 1 && ANGLES[angles[0]] && !(hgt && levelWithHeight(angles[0], heights[0])) ? ANGLES[angles[0]] : null; // 角度也一樣
  // 焦段也一樣：鏡頭是 85mm、背景圖卻沒寫，景深與透視就對不上
  const lensShots = [...new Map(used.filter((s) => spec(s).lens).map((s) => [spec(s).lens, s])).values()];
  const oneLens = lensShots.length === 1 && used.every((s) => spec(s).lens) ? lensShots[0] : null;
  const lensOf = (l) => (!oneLens ? '' : LENSES[spec(oneLens).lens]?.[l] || pick(oneLens.lens, l));
  const light = joinC([pick(u.light, l) || pick(sc.light, l), pick(sc.time, l)], l);
  return joinC([plateBg(pick(u.bg, l), l), pick(u.detail, l), light, ang?.[l], hgt?.[l], lensOf(l)], l);
}

function addGrid(rows, scene, kind, viewAt) {
  const master = scene.id + ' 場景定稿圖';
  for (const l of langs) {
    const cellViews = Array.from({ length: 9 }, (_, i) => viewAt(i, l));
    rows.push({ id: scene.id, kind, lang: l, ar: AR.plate, editSource: master,
      focus: '逐格核對門窗、固定陳設、主光與遮擋；九格等大且邊緣可直接裁取',
      ...assetPrompt(() => gridPrompt(l, citeRef(srcTok(l), l === 'zh' ? master : scene.id + ' scene master', l), cellViews, sceneAnchorText(scene, l))),
    });
  }
  return scene.id + ' ' + kind;
}

function sceneImage(label, file, key) {
  const absolute = typeof file === 'string' && file.trim() && path.resolve(path.dirname(files[0]), file.trim());
  if (!absolute || !/\.(png|jpe?g|webp)$/i.test(absolute) || !fs.statSync(absolute, { throwIfNoEntry: false })?.isFile()) {
    err(key, '請指定從 bible.json 解析得到的 PNG、JPEG 或 WebP 圖檔');
    return false;
  }
  const root = path.resolve(path.dirname(files[0]), episodeLayout ? '../..' : '.');
  sceneImageInputs.set(label, path.relative(root, absolute).replace(/\\/g, '/'));
  return true;
}

function addIndependentGrid(scene, layout, views) {
  const key = scene.id + '.grid_layout';
  if (!views) {
    err(key, '逐機位生成須提供九格 grid_views');
    return;
  }
  const master = scene.id + ' 場景定稿圖';
  const layoutLabel = scene.id + ' 場景俯視參考圖';
  if (!sceneImage(layoutLabel, layout?.file, key + '.file')) return;
  let projections;
  if (layout.blockout !== undefined) {
    if (layout.guides != null) return err(key,'白模模式由同一模型產生九格，不可混用手填 guides');
    try {
      const root = path.dirname(files[0]);
      projections = verifyBlockout(path.resolve(root, layout.blockout), path.resolve(root, layout.file), AR.plate);
    } catch (e) { err(key + '.blockout', e.message); return; }
  }
  const guides = projections ? Object.fromEntries(projections.map((v,i) => [i+1,v.guide])) : layout.guides || {};
  if (typeof guides !== 'object' || Array.isArray(guides) || Object.keys(guides).some(n => !/^[1-9]$/.test(n))) {
    err(key + '.guides', '取景參考須用 1 至 9 的格號對應圖檔');
    return;
  }
  const labels = [];
  for (let n = 1; n <= 9; n++) {
    const blockout = projections?.[n-1].check;
    const guideLabel = scene.id + ' 第 ' + n + ' 格取景參考圖';
    const guide = guides[n] != null && sceneImage(guideLabel, guides[n], key + '.guides.' + n);
    const kind = '場景機位 ' + n;
    const label = scene.id + ' ' + kind;
    labels.push(label);
    for (const l of langs) {
      const image = (i, name) => citeRef(REF_NUM ? refToken(i, l) : undefined, name, l);
      assets.push({
        id: scene.id, kind, lang: l, ar: AR.plate, editSource: blockout ? guideLabel : master,
        sceneReferences: blockout ? [master,layoutLabel] : [layoutLabel, ...(guide ? [guideLabel] : [])],
        sceneView: { scene: scene.id, cell: n, ...(blockout ? { blockout } : {}) },
        focus: blockout ? '疊合白模，量測可見地標中心百分比，核對消失線、遮擋、光向和材質' : '依定稿與俯視圖核對可見地標、實際遮擋、取景與主光，通過後採用',
        ...assetPrompt(() => sceneViewPrompt(l, {
          blockout, master: image(blockout ? 2 : 1, l === 'zh' ? master : scene.id + ' approved scene image'),
          layout: image(blockout ? 3 : 2, l === 'zh' ? layoutLabel : scene.id + ' overhead layout'),
          guide: guide && image(blockout ? 1 : 3, l === 'zh' ? guideLabel : 'composition guide for this camera'),
          anchors: sceneAnchorText(scene, l), camera: pick(views[n - 1], l),
        })),
      });
    }
  }
  independentGrids.set(scene.id, labels);
}

for (const scene of scenes.values()) {
  const cameras = [...setups.values()].filter(u => u.scene === scene.id);
  const sharedViews = scene.grid_views === undefined ? sameSpaceBase.get(scene.id)?.grid_views : scene.grid_views;
  if (sharedViews !== undefined && (!Array.isArray(sharedViews) || sharedViews.length !== 9 ||
      !sharedViews.every(view => hasTextInAllLanguages(view)))) {
    err(scene.id + '.grid_views', '場景九宮格需依順序寫滿九個機位視角，每格須含所選語言的描述');
    continue;
  }
  // Older shot lists have camera descriptions but no shared cell assignments.
  // Keep those angles in an episode-specific sheet to prevent cross-episode substitution.
  const legacy = cameras.length && !sharedViews && !P.director_plan && cameras.every(u => u.grid_cell === undefined);
  const layout = scene.grid_layout === undefined ? sameSpaceBase.get(scene.id)?.grid_layout : scene.grid_layout;
  if (layout != null) {
    addIndependentGrid(scene, layout, sharedViews);
    const labels = independentGrids.get(scene.id);
    for (const u of cameras) {
      if (!Number.isInteger(u.grid_cell) || u.grid_cell < 1 || u.grid_cell > 9) {
        err(u.id + '.grid_cell', '機位須指向場景的第 1 至 9 格');
      } else if (labels) {
        setupViews.set(u.id, { label: labels[u.grid_cell - 1], cell: u.grid_cell });
      }
    }
  } else if (legacy) {
    for (let start = 0; start < cameras.length; start += 9) {
      const page = cameras.slice(start, start + 9);
      const kind = (epKey || '本集') + ' ' + gridKind + (start ? ' ' + (1 + start / 9) : '');
      const source = addGrid(plateAssets, scene, kind, (i, l) => page[i] ? legacyCameraView(page[i], l) : '');
      page.forEach((u, i) => plateCrops.push({ id: u.id, source, cell: i + 1 }));
    }
  } else {
    const source = addGrid(assets, scene, gridKind, (i, l) => pick(sharedViews?.[i], l));
    for (const u of cameras) {
      if (!Number.isInteger(u.grid_cell) || u.grid_cell < 1 || u.grid_cell > 9) {
        err(u.id + '.grid_cell', '機位須指向場景九宮格的第 1 至 9 格，請按實際取景選格');
      } else {
        plateCrops.push({ id: u.id, source, cell: u.grid_cell });
      }
    }
  }
  for (const u of cameras) {
    if (!ep.shots?.some(s => s.setup === u.id)) hint(u.id, '沒有任何鏡頭用到這個機位；用不到就刪掉，免得多準備一張背景圖');
  }
}
if (ep && Array.isArray(ep.shots)) {
  const thin = new Set();
  for (const s of ep.shots) {
    for (const e of s.cast || []) {
      const hit = chars.get(e.char);
      if (hit && !langs.some((l) => charDetail(hit.c, hit.v, l) || pick(hit.v.detail, l))) thin.add(hit.v.id);
    }
    const sc = scenes.get(s.scene);
    // 同一個空間的後一個場景從前一張定稿圖改，陳設沿用那一張的 detail
    const scBase = sc && sameSpaceBase.get(sc.id);
    if (sc && !langs.some((l) => pick(sc.detail, l) || (scBase && pick(scBase.detail, l)))) thin.add(scBase ? scBase.id : sc.id);
    for (const m of JSON.stringify(s).matchAll(/\{(P\d+)/g)) {
      const p = propDefs.get(m[1]);
      if (p && !langs.some((l) => pick(p.detail, l))) thin.add(p.id);
    }
    for (const { d } of fxIn(s)) if (!langs.some((l) => pick(d.detail, l))) thin.add(d.id);
  }
  for (const u of setups.values()) if (!langs.some((l) => pick(u.detail, l))) thin.add(u.id);
  if (thin.size) hint('detail', `這一集用到的 ${[...thin].sort().join('、')} 沒有寫 detail；資產圖只有鏡頭用的精簡描述，畫出來會缺細節。detail 寫做工、材質、磨損與陳設，只進資產圖，不進鏡頭`);
}
/** 兩段文字共同的開頭與結尾（中文以字、英文以詞為單位），中間不一樣的兩段。 */
function phraseDiff(a, b, l) {
  const A = l === 'en' ? a.split(/\s+/) : [...a];
  const B = l === 'en' ? b.split(/\s+/) : [...b];
  const same = (x, y) => (l === 'en' ? x.toLowerCase() === y.toLowerCase() : x === y);
  let p = 0;
  while (p < A.length && p < B.length && same(A[p], B[p])) p++;
  let s = 0;
  while (s < A.length - p && s < B.length - p && same(A[A.length - 1 - s], B[B.length - 1 - s])) s++;
  const glue = l === 'en' ? ' ' : '';
  return { head: A.slice(0, p).join(glue), a: A.slice(p, A.length - s).join(glue), b: B.slice(p, B.length - s).join(glue), tail: A.slice(A.length - s).join(glue) };
}
const EN_FUNC_RE = /^(a|an|the|that|which|who|with|of|on|in|at|to|for|from|by|and|or|its|their|is|are|has|have)$/i;
/**
 * detail 的第一句常把道具重寫一次（desc「一個沒有拆開的白色信封」、detail「長方形的白色信封，…」）。
 * 和 desc 同一個名詞結尾時只留多出來的修飾（「長方形」），沒有多的就整句拿掉，道具圖才不會把同一樣東西說兩次。
 */
function restated(desc, clause, l) {
  if (desc.toLowerCase() === clause.toLowerCase()) return '';
  const d = phraseDiff(desc, clause, l);
  if (!d.tail) return clause;
  if (l === 'en') {
    const rest = d.b.split(/\s+/).filter((w) => w && !/^(a|an|the)$/i.test(w) && !desc.toLowerCase().split(/\s+/).includes(w.toLowerCase()));
    if (rest.some((w) => EN_FUNC_RE.test(w)) || rest.length > 3) return clause;
    return rest.join(' ');
  }
  // 中文：要在「的」分開（「長方形的｜白色信封」或「長方形｜的白色信封」），「黃｜銅鑰匙」這種不算重寫
  if (d.tail.length < 2 || !(d.tail.startsWith('的') || !d.b || d.b.endsWith('的'))) return clause;
  return d.b.replace(/的$/, '').replace(/^[一兩][個只把張支枚件塊條本封盞顆隻台部頂面串]/, '');
}
// Only impose a single-object layout when the description itself says one.
// Multi-piece kits, paired objects and uncertain counts keep the author's wording.
function singleItem(desc,l) {
  const v=strip(pick(desc,l)).trim();
  if (l==='en') return /^(?:an?|one)\s+/i.test(v)
    && !/\b(?:pair|set|collection|group|pack|bunch|series|bundle|assortment|dozen|couple|stack|and|plus)\b|[&+]/i.test(v);
  return /^(?:一|1)\s*[個个只隻枚張张本顆颗塊块卷把口部件支台盞盏瓶面扇根架條条頂顶幅輛辆座艘匹朵]/u.test(v)
    && !/[和與与及、另配+]|[搭附]帶|[搭附]带/u.test(v);
}
const propSheet = (p, l) => {
  const desc = strip(pick(p.desc, l));
  const parts = strip(pick(p.detail, l)).split(l === 'en' ? /,\s*/ : /[，,]/);
  if (desc && parts[0]) parts[0] = restated(desc, parts[0], l);
  return joinC([desc, ...parts], l);
};
/** 狀態和 desc 只差中間一段修飾時（「沒有拆開」→「封口翻起」），狀態圖寫明只改那一段。 */
function stateDiff(desc, state, l) {
  const d = phraseDiff(desc, state, l);
  if (!d.a || !d.b) return null;
  if (l === 'en') {
    const wa = d.a.toLowerCase().split(/\s+/);
    const ok = d.tail && wa.length <= 4 && d.b.split(/\s+/).length <= 4 && !d.b.toLowerCase().split(/\s+/).some((w) => wa.includes(w));
    return ok ? [d.a, d.b] : null;
  }
  return d.tail.startsWith('的') && d.tail.length >= 3 && d.a.length <= 12 && d.b.length <= 12 ? [d.a, d.b] : null;
}
for (const p of propDefs.values()) {
  for (const l of langs) {
    assets.push({
      id: p.id, kind: '道具圖', lang: l, ar: AR.prop,
      prompt: joinS([propSheet(p, l), singleItem(p.desc,l) ? T[l].prop : T[l].propLayout, pick(P.style_lock, l)], l),
      focus: '形狀、材質、各部位比例與辨識細節符合道具設定',
    });
  }
  // 道具的狀態（拆開的信封、空了的杯子）：從原本的道具圖改，只改狀態寫到的部位，形狀和材質才不會變
  for (const [st, sv] of Object.entries(p.states && typeof p.states === 'object' ? p.states : {})) {
    for (const l of langs) {
      const change = strip(pick(sv, l));
      assets.push({
        id: p.id, kind: `道具圖・${st}`, lang: l, ar: AR.prop,
        editSource: `${p.id} 道具圖`,
        ...assetPrompt(() => T[l].propEdit(p.id, change, stateDiff(strip(pick(p.desc, l)), change, l), srcTok(l)) + T[l].stop.trim()),
        focus: `「${st}」的狀態已到位，其餘部位的形狀、材質與 ${p.id} 道具底圖對得上`,
      });
    }
  }
}
// 特效參考圖：每個狀態一張，單獨放在純黑背景上；後製的特效出的是給剪接的人看的設計圖
for (const f of fxDefs.values()) {
  const kindName = isPost(f) ? '特效設計圖（後製用）' : '特效參考圖';
  const states = Object.keys(f.states && typeof f.states === 'object' ? f.states : {});
  for (const st of states.length ? states : ['']) {
    for (const l of langs) {
      assets.push({
        id: f.id, kind: st ? `${kindName}・${st}` : kindName, lang: l, ar: AR.fx,
        prompt: joinS([joinC([looksOf(f, st, l), pick(f.detail, l)], l), T[l].fx, pick(P.style_lock, l)], l),
        focus: `獨立呈現${st ? `「${st}」狀態的` : '指定的'}形狀、色彩與材質，${isPost(f) ? '供後製合成對照' : '供生成鏡頭參考'}`,
      });
    }
  }
}

// 工具參數接在每一張圖的提示詞最後
// asset_suffix 與 image_suffix 裡的 {ar} 換成這一張圖的建議畫幅（Midjourney 寫成 "--ar {ar}"；小數比例換成整數）
const withAr = (sfx, ar) => sfx.replace(/\{ar\}/g, intRatio(ar));
for (const a of assets) {
  a.prompt = withSuffix(a.prompt, withAr(ASSET_SUFFIX, a.ar));
  if (a.template) a.template = withSuffix(a.template, withAr(ASSET_SUFFIX, a.ar));
}
for (const a of plateAssets) {
  a.prompt = withSuffix(a.prompt, withAr(IMAGE_SUFFIX, a.ar));
  if (a.template) a.template = withSuffix(a.template, withAr(IMAGE_SUFFIX, a.ar));
}
if (/--(?:ar|aspect)\s+\d+(?:\.\d+)?:\d+/.test(ASSET_SUFFIX)) {
  hint('project.asset_suffix', 'asset_suffix 把畫幅寫死了；設定圖、頭像、道具圖的建議畫幅不一樣（見資產提示詞標題後的畫幅），改寫成 "--ar {ar}"，腳本會照每一張圖換');
}
if (/mid[\s_-]?journey|\bmj\b/i.test(String(P.image_tool || "")) && !IMAGE_SUFFIX) {
  hint("project.image_suffix", "Midjourney 的畫幅與參數寫在提示詞最後；填 image_suffix（例如 \"--ar 9:16\"），資產圖另外填 asset_suffix（例如 \"--ar 3:2\"）");
}
const arOf = (s) => (/--(?:ar|aspect)\s+(\d+(?:\.\d+)?:\d+(?:\.\d+)?)/.exec(s) || [])[1];
const ratioOf = s => parseAspect(s)?.ratio;
if (arOf(IMAGE_SUFFIX) && P.aspect && (ratioOf(P.aspect) == null ? arOf(IMAGE_SUFFIX) !== P.aspect : Math.abs(ratioOf(arOf(IMAGE_SUFFIX)) - ratioOf(P.aspect)) > 0.005)) {
  warn("project.image_suffix", `image_suffix 的 --ar ${arOf(IMAGE_SUFFIX)} 和畫幅 ${P.aspect} 不一樣；首幀的比例要和影片一致`);
}
// 寫死的小數比例：Midjourney 只收整數（--ar 2.39:1 要寫成 239:100）
for (const [k, s] of [['image_suffix', IMAGE_SUFFIX], ['asset_suffix', ASSET_SUFFIX]]) {
  const ar = arOf(s);
  if (ar && ar.includes('.')) hint(`project.${k}`, `--ar ${ar} 用了小數；Midjourney 的畫幅只收整數比例，要寫成 ${intRatio(ar)}。寫成 "--ar {ar}" 時腳本會自動換`);
}

// ---------- 檢查分鏡 ----------
const shots = ep && Array.isArray(ep.shots) ? ep.shots : [];
if (ep?.asset_usage !== undefined && !isObj(ep.asset_usage)) err('asset_usage', '請用圖片任務 ID 對應 image、text、post 或 spare');
const feedsNext = new Set(shots.filter((s, i) => s && shots[i + 1] && reusesLast(shots[i + 1])));
const frameReports = new Map();
const propReturns = [];
const physicalByShot = resolvePhysicalContinuity(shots, { characters: chars, props: propDefs, reusesLast, report: err, advise: warn });
// 先從影片、後製與合併的實際輸入逆向找出需要的鏡頭圖。跨鏡引用的底圖也會保留。
const neededFirst = new Set();
const neededTail = new Set();
function requireFrame(s, stage) {
  if (!s) return;
  if (stage === 'tail') {
    if (neededTail.has(s) || !generatesVideo(s)) return;
    if (!wantsTail(s) && s.last_frame === false) return;
    neededTail.add(s);
    if (hasEndFrame(s) && endMode(s) !== 'existing') requireFrame(s, 'first');
    return;
  }
  if (neededFirst.has(s)) return;
  neededFirst.add(s);
  if (!generatesFirst(s)) return;
  if (s.first_edit) requireFrame(shots.find(x => x.id === s.first_edit.from), s.first_edit.frame || 'first');
  for (const r of frameRefsFor(s)) requireReferencedFrame(r.label, s);
}
function requireReferencedFrame(label, self) {
  if (typeof label !== 'string') return;
  const src = shotNamed(label, self);
  if (!src || namedKeyframes(src).some(f => keyframeLabel(src, f.id) === label)) return;
  if (/首幀|first frame/i.test(label)) requireFrame(src, 'first');
  else if (/尾幀|tail frame/i.test(label)) requireFrame(src, 'tail');
}
for (const s of shots) {
  if (isStill(s) || (generatesVideo(s) && videoKind(s) === 'i2v')) requireFrame(s, 'first');
  if (wantsTail(s)) requireFrame(s, 'tail');
  for (const r of videoReferenceEntries(s)) requireReferencedFrame(r.asset, null);
}
for (const g of Array.isArray(ep?.merges) ? ep.merges : []) {
  if (Array.isArray(g?.references)) {
    for (const r of g.references) requireReferencedFrame(r?.asset, null);
  } else if (g) {
    const first = shots.findIndex(s => s.id === g.from), last = shots.findIndex(s => s.id === g.to);
    if (first >= 0 && last > first) for (const s of shots.slice(first, last + 1)) {
      if (!s.video_inputs) for (const r of videoRefsFor(s)) requireReferencedFrame(r.label, s);
    }
  }
}
// 集數決定輸出的檔名。複製 EP01.json 當 EP02、忘了改 episode，會蓋掉 EP01 的分鏡表，
// EP01 的 CSV 手填紀錄也會被當成「不在分鏡裡」搬走，所以集數和檔名（檔名看不出集數時看鏡號）對不上時算錯誤，什麼都不寫。
let EP_ID = null;
let epBlocked = '';
if (ep) {
  checkKeys('分鏡檔', ep, EP_KEYS, 'ep');
  if (ep.keyframe_review !== undefined && typeof ep.keyframe_review !== 'boolean')
    err('keyframe_review', '集級實圖審核開關請填布林值；逐鏡項目寫在 shots[].keyframe_review');
  const raw = ep.episode == null ? '' : String(ep.episode).trim();
  const base = path.basename(second);
  const declaredEpisode = names.parseEpisodeName(raw);
  if (!raw) {
    EP_ID = epFileId || 'EP';
    if (epFileId) warn('分鏡檔', `缺少 episode（集數，例如 EP01）；這次照檔名用 ${EP_ID}，補上 "episode": "${EP_ID}"`);
    else err('分鏡檔', '缺少 episode（集數，例如 EP01）；輸出檔名會用到它，檔名也看不出是哪一集');
  } else if (/[\\/:*?"<>|\u0000-\u001f]/.test(raw) || /^\.+$/.test(raw)) {
    epBlocked = `episode「${raw}」有不能放進檔名的字`;
    err('分鏡檔', `${epBlocked}；改成 EP01 這種寫法`);
  } else {
    EP_ID = raw;
    if (names.episodesConflict(fileEpisode, declaredEpisode)) {
      epBlocked = `episode 寫的是 ${raw}，檔名卻是 ${base}`;
      err('分鏡檔', `${epBlocked}；照這樣寫會蓋掉 ${raw} 的分鏡表與 CSV。把 episode 改成 ${epFileId || '檔名的那一集'}，或把檔名改成 ${raw}.json`);
    }
  }
  if (EP_ID && EP_ID !== 'EP' && !epBlocked) {
    const ids = shots.filter((s) => s && s.id).map((s) => String(s.id));
    const off = ids.filter((id) => !id.startsWith(`${EP_ID}-`));
    // 檔名看不出集數（「分鏡.json」「draft.json」）時靠鏡號：鏡號全是另一集的 EPxx- 開頭，多半是 episode 忘了改
    const prefixes = new Set(ids.map(id => names.parseEpisodeName(id.replace(/-[^-]+$/, ''))?.id));
    const [prefix] = prefixes;
    if (!fileEpisode && prefixes.size === 1 && names.episodesConflict(names.parseEpisodeName(prefix), declaredEpisode)) {
      epBlocked = `episode 寫的是 ${raw}，鏡號卻全是 ${prefix}- 開頭`;
      err('分鏡檔', `${epBlocked}；照這樣寫會蓋掉 ${raw} 的分鏡表與 CSV。把 episode 改成 ${prefix}，或把鏡號改成 ${raw}-001 這種寫法`);
    } else if (off.length) {
      warn('分鏡檔', `有 ${off.length} 鏡的鏡號不是 ${EP_ID}- 開頭（${off.slice(0, 3).join('、')}${off.length > 3 ? '⋯' : ''}）；換集不重號，這一集要用 ${EP_ID}-001 這種鏡號，CSV 的手填紀錄也是按鏡號對回去的`);
    }
  }
}
if (partial && EP_ID) outDir = path.join(outDir, 'drafts', EP_ID);
if (episodeLayout && EP_ID && !epBlocked) {
  if (episodeLayout.episode !== EP_ID) err('分集資料夾', `episode 是 ${EP_ID}，應放在 episodes/${EP_ID}/source/，目前資料夾是 ${episodeLayout.episode}`);
  if (!checkOnly && !partial && !planPath && Array.isArray(ep.shots)) {
    planPath = path.join(path.resolve(outDir), 'production', `${EP_ID}.json`);
  }
}
const castKey = (s) => (s.cast || []).map((e) => e.char).sort().join('+');
// 主體是誰、誰只是前景：過肩正反打的兩鏡角色相同，但正面入鏡的人不同
const subjectKey = (s) => (s.cast || []).map((e) => `${e.char}${e.partial ? '~' : ''}`).sort().join('+');
const hasCJK = (v, l) => CJK.test(pick(v, l));
/** 用詞表以外的寫法：出英文提示詞時不能夾中文。 */
function checkTerm(id, field, v, known, list) {
  if (!zhOf(v) || known) return;
  if (langs.includes('en') && hasCJK(v, 'en')) {
    warn(id, `${field}「${zhOf(v)}」不在用詞表裡，英文提示詞會夾著中文；改用用詞表（${list}），或寫成 {"zh": "…", "en": "…"}`);
  } else if (typeof v === 'string') {
    hint(id, `${field}「${zhOf(v)}」不在用詞表裡（${list}），腳本會原樣放進提示詞，也無法替它做相關檢查`);
  }
}
// 場次設計（plan）與節拍：每一鏡用 beat（"1.3"＝第 1 場的第 3 個節拍）指回場次設計，腳本才能檢查高點
const plans = ep && Array.isArray(ep.plan) ? ep.plan : [];
const planId = (p, i) => String(p.id ?? i + 1);
const planById = new Map(plans.map((p, i) => [planId(p, i), p]));
const omitted = (p) => typeof p.omit_reason === 'string' && !!p.omit_reason.trim();
const scriptSpeakers = charList.map(({ c }) => c.name).filter(Boolean);
function sourceScript() {
  if (!ep || partial || !EP_ID) return null;
  const declared = names.parseEpisodeName(EP_ID);
  const number = episodeNumber(declared?.number);
  let file = workbenchManifest(second, EP_ID);
  let optional = false;
  try {
    const entry = readWorkbenchConfiguration(second, EP_ID).documents?.script;
    optional = entry == null;
    const source = typeof entry === 'string' ? entry : entry?.file;
    if (!optional && (typeof source !== 'string' || !source.trim())) throw new Error('documents.script 缺少劇本檔名');
    file = path.resolve(path.dirname(file), source || EP_ID + '-script.md');
    const { problem, text } = decodeFile(file);
    if (problem) throw new Error(problem);
    const selected = parseScript(text, { speakers: scriptSpeakers, defaultEpisode: number });
    const rows = text.split(/\r?\n/);
    const heading = typeof entry?.heading === 'string' ? entry.heading.trim() : '';
    const fromHeading = heading && selected.episodes.find(e => rows[e.lineNo - 1]?.trim() === heading);
    let sourceNumber = number;
    if (declared?.season != null || number == null) {
      const fromFilename = fileEpisode?.number;
      sourceNumber = fromHeading?.num ?? (selected.episodes.some(e => e.num === number) ? number : fromFilename ?? number);
    }
    const episodes = selected.episodes.filter(e => e.num === sourceNumber);
    if (episodes.length !== 1 || !episodes[0].scenes.length) throw new Error(`找不到唯一且有場次的 ${EP_ID}`);
    return { episode: episodes[0], unreadable: selected.unclassified.filter(l => l.episode === sourceNumber) };
  } catch (error) {
    if (!optional || error.code !== 'ENOENT') err(path.basename(file), '無法核對正式台詞：' + error.message);
    return null;
  }
}
const originalScript = sourceScript();
const beatsOf = (p) => (Array.isArray(p?.beats) ? p.beats : []);
/** 高點是第幾個節拍（從 0 起算）；peak 可以寫節拍序號，或和 beats 裡的文字一樣。對不上回傳 -1。 */
function peakIndex(p) {
  const beats = beatsOf(p);
  if (p.peak == null || p.peak === '') return -1;
  const n = Number(p.peak);
  if (Number.isInteger(n) && n >= 1 && n <= beats.length) return n - 1;
  const t = String(p.peak).trim();
  const k = beats.findIndex((b) => String(b).trim() === t);
  return k >= 0 ? k : beats.findIndex((b) => String(b).includes(t) || t.includes(String(b)));
}
const BEAT_RE = /^\s*([^.．\s]+)\s*[.．]\s*(\d+)\s*$/;
/** 解析一鏡的 beat：null＝沒填；{bad}＝寫錯；{pid, idx}＝第幾場的第幾個節拍（idx 從 0 起算）。 */
function beatOf(s) {
  if (s.beat == null || s.beat === '') return null;
  const m = BEAT_RE.exec(String(s.beat));
  if (!m) return { bad: `beat 要寫成「場次.節拍」，例如 "1.3"（第 1 場的第 3 個節拍）；目前是「${s.beat}」` };
  const p = planById.get(m[1]);
  if (!p) return { bad: `beat「${s.beat}」的場次 ${m[1]} 不在 plan 裡` };
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx >= beatsOf(p).length) return { bad: `beat「${s.beat}」：第 ${m[1]} 場只有 ${beatsOf(p).length} 個節拍` };
  return { p, pid: m[1], idx };
}
function speakSeconds(text) {
  return measureSpeech(rawPick(text, langs[0], true), RATE).seconds;
}

function sourceDialogueChecks(script) {
  const source = script.episode;
  const problems = script.unreadable.map(l => ({
    where: '劇本第 ' + l.lineNo + ' 行', msg: `這段格式無法確認，請核對「${l.raw.slice(0, 40)}」後再正式匯出`,
  }));
  const sceneOfPlan = new Map(plans.map((p, i) => [p, findEpisodeScene(source, p.source_scene ?? planId(p, i))]));
  const open = new Set([...sceneOfPlan].filter(([p, sc]) => sc && !omitted(p)).map(([, sc]) => sc));
  const actual = new Map([...open].map(sc => [sc, []]));
  const sourceOrder = new Map(source.scenes.map((scene, index) => [scene, index]));
  let latestDialogueScene = -1;
  for (const s of shots) {
    if (!isObj(s.line) || !s.line.text) continue;
    const tagged = beatOf(s);
    const places = tagged ? [] : plans.filter(p => p.scene && p.scene === s.scene && !omitted(p));
    const p = tagged?.p ?? (places.length === 1 ? places[0] : null);
    const scene = sceneOfPlan.get(p);
    const transcript = actual.get(scene);
    if (!transcript) {
      problems.push({ where: s.id, msg: '台詞找不到對應的來源場次，請指定有效的 beat 與 plan.source_scene' });
      continue;
    }
    const index = sourceOrder.get(scene);
    if (index < latestDialogueScene) {
      problems.push({ where: s.id, msg: `台詞場次順序與劇本不符，第 ${scene.id} 場排到了第 ${source.scenes[latestDialogueScene].id} 場之後。已核定的剪輯順序請同步到來源劇本` });
    }
    latestDialogueScene = index;
    const { line } = s;
    const mode = ['旁白', '內心獨白', 'VO'].includes(line.type) ? 'vo' : ['畫外音', 'OS'].includes(line.type) ? 'os' : 'dialogue';
    const name = chars.get(line.who)?.c.name || line.who || (mode === 'vo' ? '旁白' : '');
    transcript.push({ where: s.id, speaker: name, mode, spoken: spokenText(line) });
  }
  for (const [sc, transcript] of actual) {
    const mismatch = dialogueMismatch(sc.lines, transcript);
    if (mismatch) problems.push({ ...mismatch, where: mismatch.where || `劇本第 ${sc.id} 場` });
  }
  return problems;
}
let storyLink;
if (ep) {
  if (!shots.length) err('shots', '分鏡檔裡沒有任何鏡頭');
  // line.who 要是角色編號：寫成名字或短稱時，名字會直接進提示詞，聲線、口型、說話的人背對鏡頭這些檢查也都對不到人。
  // 旁白（舊檔的 VO）不屬於任何角色，who 填「旁白」或不填
  shots.forEach((s, i) => {
    const ln = s.line;
    if (!isObj(ln) || !ln.text || chars.has(ln.who)) return;
    if (['旁白', 'VO'].includes(ln.type) || (ln.who === '旁白' && !LINE_TYPES.includes(ln.type))) return;
    const id = s.id || `第 ${i + 1} 鏡`;
    const w = String(ln.who ?? '').trim();
    const kind = `「${ln.type || '台詞'}」`;
    if (!w) { err(id, `line 沒有 who；${kind}要填說話角色的編號（例如 C01），旁白的 type 填「旁白」`); return; }
    if (w === '旁白') { err(id, `line.who 是「旁白」，type 卻是${kind}；旁白的 type 填「旁白」，角色說的話 who 填角色編號`); return; }
    // 寫成名字、短稱、小寫編號，或不存在的造型編號（C01-b）：找得到唯一一個角色就說出正確的編號，這次先照它檢查
    const hits = charList.filter(({ c, vs }) => String(c.id).toLowerCase() === w.toLowerCase() || w.startsWith(`${c.id}-`)
      || [c.name, ...langs.flatMap((l) => [pick(c.tag, l), ...vs.map((v) => pick(v.tag, l))])].some((t) => t && String(t).trim() === w));
    if (hits.length === 1) {
      const c = hits[0].c;
      err(id, `line.who「${w}」不是角色編號；${c.name || c.id} 的編號是 ${c.id}，改成 "who": "${c.id}"。這次先當成 ${c.id} 檢查`);
      ln.who = c.id;
    } else {
      err(id, `line.who「${w}」不是設定檔裡的角色編號；${kind}的 who 要填角色編號（C01），聲線、口型與「說話的人背對鏡頭」這些檢查才對得到人。只出聲音、沒有登記的角色也登記到 characters（寫 voice）；旁白的 type 填「旁白」`);
    }
  });
  // 先對齊故事時鐘，再量逐鏡提示詞、組裝合併段和產生各自的參考模板。
  if (!issues.some(x => x.level === '錯誤')) {
    try {
      if (ep.story_link !== undefined) {
        storyLink = connectStory(ep.story_link, ep.film_review, path.dirname(second), shots, {
          partial, words: spokenText,
          speaker: s => pick(chars.get(s.line.who)?.c.name, langs[0]) || s.line.who || (s.line.type === '旁白' ? '旁白' : ''),
        });
        if (!partial && !ep.director_supervision && storyLink.people.some(p=>p.motive))
          throw new Error('動機追蹤需要 director_supervision 才能回查聲畫與結果鏡頭');
        if (partial) hint('story_link', '分批建置保留局部時鐘，故事時間及人物狀態待整集核對');
        else for (const item of storyLink.hints) hint('story_link '+item.event,item.message);
      } else if (Array.isArray(ep.film_review) && ep.film_review.some(r => r?.story_id)) {
        throw new Error('使用 story_id 須先指定 story_link');
      }
    } catch (e) { err('story_link', e.message); }
  }
  const seenIds = new Set();
  let slow = 0;
  let legacySize = 0;
  const hiddenSeen = new Map(); // 看不到的記號：角色＋記號 → 哪幾鏡、為什麼
  if (shots.length && !plans.length) {
    hint('plan', '分鏡檔沒有 plan（場次設計）；拆鏡前先寫每場戲的目的、視點、節拍與高點，鏡頭才有依據，見 skills/novel-to-storyboard/references/shot-craft.md');
  }
  plans.forEach((p, i) => {
    const where = `plan 第 ${planId(p, i)} 場`;
    checkKeys(where, p, PLAN_KEYS, 'plan');
    if (planById.get(planId(p, i)) !== p) err(where, '場次編號重複');
    if (p.scene && !scenes.has(p.scene)) err(where, `場景編號 ${p.scene} 不在設定檔裡`);
    if (p.omit_reason !== undefined && !omitted(p)) err(where, 'omit_reason 需填略過整場的具體理由');
    if (omitted(p)) return;
    const miss = [['purpose', '目的'], ['beats', '節拍'], ['peak', '高點']].filter(([k]) => (k === 'beats' ? !beatsOf(p).length : !p[k])).map(([k, n]) => `${k}（${n}）`);
    if (miss.length) hint(where, `沒有寫 ${miss.join('、')}；鏡頭的景別與長短都要從這幾個答案來`);
    if (p.blocking && SCREEN_RE.test(String(p.blocking))) {
      hint(where, 'blocking 寫的是人在空間裡的位置與路線（靠窗的桌前、走到門邊），畫面左右會隨機位改變；畫面上的位置寫在各鏡 cast 的 pos');
    }
  });
  shots.forEach((s, i) => {
    const id = s.id || `第 ${i + 1} 鏡`;
    const sp = spec(s);
    const cam = parseCam(s);
    const su = s.setup ? setups.get(s.setup) : null;
    if (s.frame_checks !== undefined) {
      try {
        const frames=frameChecks(s,AR.plate,lensMm(sp.lens || ''),sp.height,{prev:shots[i-1],partial});
        frameReports.set(s.id,frames);
        if (frames.some(f=>f.distances?.some(d=>d.pending)))
          hint(id+'.frame_checks','分批起幅缺前鏡，跨切距離待整集核對');
      } catch (e) { err(id + '.frame_checks', e.message); }
    }
    if (!s.id) err(id, '缺少鏡號 id');
    else if (seenIds.has(s.id)) err(id, '鏡號重複');
    seenIds.add(s.id);

    for (const k of ['size', 'camera', 'action']) if (!s[k]) err(id, `缺少 ${k}`);
    if (!(Number(s.duration) > 0)) err(id, 'duration 要是大於 0 的秒數');
    if (!s.source) warn(id, '缺少 source（原文對應）；沒有它，使用者很難核對有沒有漏劇情');
    const b = beatOf(s);
    if (b?.bad) err(id, b.bad);
    else if (b && b.p.scene && b.p.scene !== s.scene) warn(id, `beat 指向第 ${b.pid} 場（場景 ${b.p.scene}），但這一鏡的場景是 ${s.scene}`);
    if (typeof s.beat === 'number') hint(id, 'beat 請寫成字串（"1.3"）；寫成數字時 1.10 會被讀成 1.1');
    if (s.refs != null && !Array.isArray(s.refs)) {
      hint(id, typeof s.refs === 'string' ? `refs 要寫成清單，例如 ["${s.refs}"]；這次當成一筆` : 'refs 要寫成清單，例如 ["C01 表情組圖"]；目前的寫法腳本讀不懂，這次略過');
    }
    const retiredLabels = / (?:場景平面圖|场景平面图|走位平面[圖图])$/u;
    const attachments = Array.isArray(s.video_inputs?.references) ? s.video_inputs.references : [];
    const retired = [...refsOf(s), ...attachments.map(ref => ref?.asset)].find(label => typeof label === 'string' && retiredLabels.test(label));
    if (retired) err(id, '舊分鏡引用已停用的「' + retired + '」。請指定九宮格機位背景，或用 file 掛載要保留的既有圖片');
    // refs 指向某一鏡的尾幀圖，那一鏡卻不出尾幀（文字生影片、運鏡改變透視、關掉尾幀）：這張圖不存在
    for (const r of refsOf(s)) {
      const src = /尾幀圖/.test(r) ? shotNamed(r, s) : null;
      if (src && !hasEndFrame(src) && (generatesFirst(s) || !s.video_inputs && !textOnly(s))) hint(id, `refs 的「${r}」不存在：${src.id} 不出尾幀圖（這一鏡沒有尾幀）。要接它的結尾就寫「${src.id} 的最後一幀」，從生成的影片截出來`);
    }
    if (generatesFirst(s) && REF_MAX) {
      const frameRefs = frameRefsFor(s);
      const n = frameRefs.length + (s.first_edit ? 1 : 0);
      if (n > REF_MAX) warn(id, `參考圖模式下這一鏡要掛 ${n} 張參考圖，超過工具上限 ${REF_MAX} 張；把背影角色改成 partial 片段、少引用一件道具，或拆成兩鏡`);
    }
    if (REF_MAX && hasEndFrame(s) && endMode(s) !== 'existing' && 1 + endRefs(s).length > REF_MAX) {
      warn(id, '尾幀圖像編輯需掛首幀底圖和狀態圖共 ' + (1 + endRefs(s).length) + ' 張，超過圖像 ref_max ' + REF_MAX);
    }
    // An explicit attachment list remains the author's choice. Distinguish
    // an unlisted prop from a deliberate text-only or optional reference.
    if(s.video_inputs?.mode==='reference'){
      const assigned=new Set(videoReferences(s).map(r=>typeof r.asset==='string'?r.asset.trim():null));
      for(const r of refCandidates(s)) if(r.during&&!assigned.has(r.label)&&!shotRefRole(s,r.label)?.optional)
        hint(id,r.label+' 只在動作或卡字後出現，明列的參考圖未列這項。若需依圖保持外觀，補入 references 並重查費用與上限；只用文字可用 ref_roles 關閉。');
    }
    const autoVideoRefs = s.video_inputs ? [] : videoReferenceEntries(s);
    if (VIDEO_REF_MAX != null && autoVideoRefs.length > VIDEO_REF_MAX) {
      const overLimit = autoVideoRefs.some(r => r.keyframe) ? err : warn;
      overLimit(id, '自動影片參考圖 ' + autoVideoRefs.length + ' 張超過影片 ' + VIDEO_REF_FIELD + ' ' + VIDEO_REF_MAX + '；請用 video_inputs 明列能掛的素材');
    }
    if (s.cut != null && s.cut !== true && s.cut !== false && typeof s.cut !== 'string') warn(id, 'cut 要寫成一句理由（例如「懸念：她看見訊息」）');
    if (s.cut && i === shots.length - 1) hint(id, '最後一鏡本來就是結尾，不用標 cut');
    if (!scenes.has(s.scene)) err(id, `場景編號 ${s.scene ?? '（空）'} 不在設定檔裡`);

    // 景別、鏡頭類型、角度、運鏡的用詞
    if (sp.legacy) legacySize++;
    checkTerm(id, '景別', s.size, sp.legacy || !!SIZES[sp.size], Object.keys(SIZES).join('、'));
    if (isObj(s.size) && !sp.legacy && !SIZES[sp.size]) checkFrag(id + '.size', s.size, true);
    checkTerm(id, '鏡頭類型', s.type, !!TYPES[sp.type], Object.keys(TYPES).join('、'));
    checkTerm(id, '角度', s.angle, !!ANGLES[sp.angle], Object.keys(ANGLES).join('、'));
    if (cam.vague) warn(id, `運鏡「${cam.raw}」沒有方向，生成工具只能猜；改成${cam.def.fix}`);
    else if (typeof s.camera === 'string') checkTerm(id, '運鏡', s.camera, !cam.custom, `${Object.keys(MOVES).join('、')}；前面可加「緩慢」「輕微」`);
    else checkFrag(`${id}.camera`, s.camera, true);
    checkTerm(id, '機位高度', s.height, !!heightWords(sp.height), Object.keys(HEIGHTS).join('、'));
    if (cropHeightConflict(s) && cameraCropReference(s)) hint(id,'九格高度與本鏡不同。核對地標和光向，勿沿用參照圖透視，有明確用途時一併檢查');
    if (s.lens && typeof s.lens === 'object') checkFrag(`${id}.lens`, s.lens);
    else checkTerm(id, '焦段', s.lens, !!LENSES[sp.lens] || /^\d+\s*mm$/i.test(sp.lens), `${Object.keys(LENSES).join('、')}，或直接寫「35mm」`);
    if (sp.height === '地面' && ['俯拍', '頂拍'].includes(sp.angle)) {
      warn(id, `機位貼近地面卻是${sp.angle}，兩者矛盾；貼地的鏡頭用平視或仰拍，要往下看就改成高機位`);
    }
    if (s.speed != null && s.speed !== '' && !speedOf(s)) warn(id, `speed「${zhOf(s.speed)}」不在用詞表裡（${Object.keys(SPEEDS).join('、')}），不會寫進提示詞`);

    // 生成方式：靜幀只出首幀圖，不跑影片
    const still = isStill(s);
    if (s.solid_color !== undefined && !solidColor(s)) err(id, 'solid_color 須填 #RRGGBB，且鏡頭為固定靜幀，沒有角色、道具、特效、參考圖或底圖');
    if (Array.isArray(s.physical_continuity) && s.physical_continuity.some(row => row?.end_includes?.length) &&
        langs.some(l => !pick(s.end, l))) {
      err(id, 'physical_continuity.end_includes 需要每種提示詞語言都有對應的鏡頭 end 正文');
    }
    const startProse = { first_use: s.video_inputs?.first?.use, motion: openingMotion(s) };
    for (const source of startProseSources) {
      if (physicalByShot.get(s)?.some(row => row.startIncludes?.[source]) && !hasTextInAllLanguages(startProse[source])) {
        err(id, `physical_continuity.start_includes.${source} 需要每種提示詞語言都有對應的${source === 'first_use' ? ' video_inputs.first.use' : ' motion'} 正文`);
      }
    }
    for (const match of zhOf(s.post).matchAll(/(?:沿用|共用|複用|重用|用)\s*((?:[\w-]+-)?\d{3}[a-z]?)\s*的[^，。；;\n]{0,14}?(?:遮罩|底片)/gi)) {
      const sourceId = match[1].includes('-') ? match[1] : `${EP_ID}-${match[1]}`;
      const sourceShot = shots.find(shot => shot.id === sourceId);
      if (!sourceShot || sourceShot === s) continue;
      const sameFile = ['first', 'last'].some(stage => {
        const file = s.video_inputs?.[stage]?.file;
        return typeof file === 'string' && file.trim() && typeof sourceShot.video_inputs?.[stage]?.file === 'string' &&
          path.normalize(file.trim()) === path.normalize(sourceShot.video_inputs[stage].file.trim());
      });
      if (s.first_edit?.from !== sourceId && !sameFile) {
        hint(id, `後製沿用 ${sourceId} 的遮罩或底片。請以 first_edit 或相同的定稿幀檔綁定實際底片，並驗收格線或遮罩能否逐格對齊`);
      }
    }
    if (s.render != null && !RENDERS.includes(s.render)) warn(id, `render 請填 ${RENDERS.join('、')}；目前的「${s.render}」當成「影片」處理`);
    if (still) {
      if (s.render === '靜幀運鏡') {
        if (!cam.vague && (cam.custom || !STILL_MOVES.has(cam.base))) warn(id, `靜幀運鏡是在一張圖上推拉或搖移，做不出「${cam.raw}」；改成推近、拉遠、搖或移，或把 render 改回「影片」`);
        else if (cam.base === '固定') hint(id, '靜幀運鏡卻是固定；不需要推拉就把 render 改成「靜幀」，否則寫推近、拉遠或搖移');
      } else if (!isStatic(s)) hint(id, `靜幀的畫面不動，運鏡「${cam.raw}」不會用到；要在圖上推拉就把 render 改成「靜幀運鏡」`);
      if (speedOf(s)?.zh) warn(id, `靜幀不跑影片，做不出 speed「${zhOf(s.speed)}」；要這個效果就把 render 改回「影片」`);
      else if (zhOf(s.speed) === '定格') hint(id, '靜幀本來就不動，不用再標定格');
      if (s.line?.text && s.line.type === '對白' && (DUB_LIPS || NATIVE_AUDIO)) {
        hint(id, '靜幀不跑影片，說話的人嘴不會動；說話的鏡頭用影片，或把這句改成畫外音、配在聽的人身上');
      }
    } else {
      if (NO_COMPLEX_CAM && !s.risk && RISKY_MOVES[cam.base] && !cam.custom) hint(id, RISKY_MOVES[cam.base]);
      if (speedOf(s) === SPEEDS.升格 && NATIVE_AUDIO && s.line?.text && s.line.type === '對白') {
        hint(id, '慢動作的鏡頭配不上正常速度的台詞；台詞移到前後鏡，或改成畫外音在剪接時鋪');
      }
    }

    // 機位
    if (s.setup) {
      if (!su) err(id, `機位編號 ${s.setup} 不在這一集的 setups 裡`);
      else if (su.scene !== s.scene) err(id, `機位 ${s.setup} 屬於場景 ${su.scene}，但這一鏡的場景是 ${s.scene}`);
    }
    if (CLOSE.has(sp.size) && !zhOf(s.bg) && !zhOf(su?.bg)) {
      warn(id, `${sp.size}沒有寫 bg，也沒有機位的 bg；腳本會放整段場景描述，生成工具可能把整個房間塞進畫面。寫這一鏡實際看得到的背景`);
    }
    // 沒有機位、自己寫了 bg 的鏡頭，用的卻是場景的光：光提到的窗、燈不在這一鏡的背景裡，工具會把它補出來
    // （插入、特寫、大特寫只帶場景光的第一句，所以只查那一句）
    if (!su && s.bg && !s.light && scenes.has(s.scene)) {
      const sc = scenes.get(s.scene);
      // 中英都有時只列一種語言的字，「吊燈、chandelier」說的是同一樣東西
      const unseen = langs.map((l) => sourcesIn(sceneLight(s, sc, l)).filter((w) => !new RegExp(w, 'i').test(`${pick(s.bg, l)} ${pick(s.frame, l)} ${pick(s.props, l)}`))).find((x) => x.length) || [];
      if (unseen.length) hint(id, `這一鏡的 bg 看不到「${unseen.join('、')}」，用的卻是場景的光（「${sceneLight(s, sc, langs.includes('zh') ? 'zh' : langs[0])}」）；工具可能在背景補出它，或把取景拉遠去找它。替這一鏡寫自己的 light：只寫照在主體上的光與方向，或寫成光從畫面外照進來（「暖光從畫面外的櫃台方向照過來」）`);
    }
    // 同一個道理的環境動態：自己寫了 bg 的鏡頭沿用機位或場景的 ambient，ambient 寫的窗、燈卻不在這一鏡的背景裡
    if (s.bg && s.ambient == null && !isStill(s)) {
      const l0 = langs.includes('zh') ? 'zh' : langs[0];
      const amb = ambientOf(s, l0);
      const unseen = langs.map((l) => unseenAmbientThings(ambientOf(s, l),
        `${pick(s.bg, l)} ${pick(s.frame, l)} ${pick(s.props, l)}`).map((g) => g.name)).find((x) => x.length) || [];
      if (amb && unseen.length) hint(id, `這一鏡的 bg 看不到「${unseen.join('、')}」，沿用的卻是${setupOf(s).ambient ? `機位 ${s.setup}` : '場景'}的 ambient（「${amb}」）；它會進這一鏡的影片提示詞，工具可能在背景補出${unseen.join('、')}。在這一鏡寫自己的 ambient（只寫這個背景看得到的動態），或填 false`);
    }

    // 角色與走位
    const cast = Array.isArray(s.cast) ? s.cast : [];
    checkKeys(id, s, SHOT_KEYS);
    checkKeyframes(s);
    cast.forEach((e) => checkKeys(`${id} ${e.char ?? '（cast）'}`, e, CAST_KEYS, 'cast'));
    // 12：cast 是必填；空鏡寫 []。cast 是空的，動作卻寫到某個角色，提示詞就不會寫出那個人
    if (!('cast' in s)) warn(id, '缺少 cast；沒有人入鏡的空鏡寫 "cast": []，有人入鏡就把角色放進來，提示詞才會寫出外貌與走位');
    else if (!cast.length) {
      const who = mentionsCharacter([s.action, ...motionTextValues(s)]);
      if (who) warn(id, `cast 是空的，但 action 或 motion 寫到了「${who}」；入鏡的角色要放進 cast，提示詞才會寫出這個角色的外貌與走位`);
    }
    const baseIds = cast.map((e) => chars.get(e.char)?.c.id).filter(Boolean);
    const twice = [...new Set(baseIds.filter((x, k) => baseIds.indexOf(x) !== k))];
    if (twice.length) {
      warn(id, `${twice.join('、')} 在這一鏡出現兩次；一個角色編號只代表一個人，提示詞會用同一個短稱寫兩次。長得一樣的兩個手下要登記成兩個角色、短稱分得出來；當成一群人時登記成一個角色，tag 與 look 寫成複數（「兩個蒙面黑衣人」），cast 只放一次`);
    }
    cast.forEach((e) => {
      if (!chars.has(e.char)) { err(id, `角色編號 ${e.char ?? '（空）'} 不在設定檔裡`); return; }
      if (e.enter_at !== undefined) {
        const speaker = s.line?.type==='對白' && chars.get(s.line.who)?.c.id === chars.get(e.char).c.id;
        const talk = storyLink?.speech.get(id);
        if (!Number.isFinite(e.enter_at) || e.enter_at<=0 || e.enter_at>=s.duration || !generatesVideo(s)
            || videoKind(s)!=='t2v' || !videoBeats(s).some(b=>b?.at===e.enter_at))
          err(id, e.char+' enter_at 需對應文字或參考模式中起幅以後的入畫節拍 video_beats.at');
        if (speaker && (e.partial || (NATIVE_AUDIO && (talk ? e.enter_at>talk.at : !storyLink?.deferredSpeech.has(id)))))
          err(id, e.char+' enter_at 需在已對時的開口前或同拍，說話時要看見演員');
        else if (speaker && NATIVE_AUDIO && storyLink?.deferredSpeech.has(id))
          hint(id, e.char+' enter_at 的入畫節拍已查，是否早於開口待整集核對');
      }
      // 只入鏡身體一部分（partial 寫成片段）時，那段文字已經說明看得到什麼，視線與手部不必再寫。
      // 器物沒有眼睛和手，只要寫位置；動物與異獸的前爪寫在 hands，但不強制
      const kind = kindOfForm(chars.get(e.char).c, chars.get(e.char).v); // 半人的原形照那個形態的類型
      const need = isPartialText(e) ? [] : kind === '器物' ? ['pos'] : kind === '動物' || kind === '異獸' ? ['pos', 'gaze'] : ['pos', 'gaze', 'hands'];
      const miss = need.filter((k) => !e[k]);
      if (miss.length) warn(id, `${e.char} 沒寫 ${miss.join('、')}；沒寫的地方生成工具會自己猜`);
      for (const k of ['pos', 'gaze', 'hands', 'face']) checkFrag(`${id} ${e.char}.${k}`, e[k]);
      if (isPartialText(e)) checkFrag(`${id} ${e.char}.partial`, e.partial);
      // 朝向：用詞表裡的詞；背對鏡頭卻沒設 partial，提示詞會寫一整段看不到的臉
      if (typeof e.facing === 'object' && e.facing) checkFrag(`${id} ${e.char}.facing`, e.facing);
      else checkTerm(id, `${e.char} 的朝向`, e.facing, !!FACINGS[zhOf(e.facing)], Object.keys(FACINGS).join('、'));
      if (zhOf(e.facing) === '背面' && !e.partial) hint(id, `${e.char} 背對鏡頭，卻沒有設 partial；背影要設 partial: true，提示詞才不會寫一整段看不到的臉和表情`);
      // 看得到臉卻沒寫表情：中景以內警告，全景、中全景提示
      if (!e.partial && ['人', '半人'].includes(kind) && sp.type !== '插入' && !e.face) {
        const rank = SIZE_RANK[sp.size] ?? -1;
        if (rank >= SIZE_RANK['中景']) warn(id, `${e.char} 沒寫 face；${sp.size}看得清楚臉，不寫表情，工具會給一張沒有表情的臉或自己猜。寫看得見的眉、眼、嘴（「眉頭微皺，嘴唇抿緊」）`);
        else if (rank >= SIZE_RANK['全景']) hint(id, `${e.char} 沒寫 face；${sp.size}裡臉比較小，但表情還是看得出來，寫一句看得見的表情`);
      }
      // 表情寫成情緒詞（「神情恭敬」「一臉得意」），就算後面還有別的字，工具也畫不出固定的樣子
      const vague = !e.partial && langs.map((l) => FACE_MOOD_RE.exec(pick(e.face, l))?.[0]).find(Boolean);
      const flat = langs.map((l) => pick(e.face, l).replace(/[，,。.\s]+$/u, '')).find((f) => ABSTRACT_FACE_RE.test(f));
      if (vague && !flat) hint(id, `${e.char} 的 face 寫了「${vague}」這種情緒詞；工具畫不出固定的樣子。換成看得見的眉、眼、嘴與呼吸，見 shared/production/prompt-writing.md 的情緒對照表`);
      if (flat) hint(id, `${e.char} 的 face 只寫了情緒「${flat}」；工具會給一張標準的表情。寫成看得見的眉、眼、嘴與呼吸，見 shared/production/prompt-writing.md 的情緒對照表`);
    });
    for (const k of ['props', 'frame', 'bg', 'light', 'palette', 'negative', 'end']) checkFrag(`${id}.${k}`, s[k]);
    // 看得清楚臉的鏡頭，motion 卻完全沒寫臉：影片裡的表演只剩身體，表情不會變
    const hasFaceAction = motionTextValues(s).some(value => faceCue(value)) || lineCues(s).some(cue => faceCue(cueAction(cue)));
    if (generatesVideo(s) && videoKind(s) === 'i2v' && (SIZE_RANK[sp.size] ?? -1) >= SIZE_RANK['中景'] && cast.some((e) => !e.partial && isPerson(e)) && !hasFaceAction) {
      hint(id, 'motion 沒寫臉上的變化；腳本會在影片提示詞帶上首幀的表情，臉不會變回沒有表情，但表演只剩身體。寫一個看得見的表情變化（「說完嘴角微微上揚」「眼神暗下來」），或一個臉上的微動作（眨眼、吞嚥）');
    }
    // 41：台詞之後另外對口型（後配口型、原生音效），說話的人要臉朝鏡頭、嘴看得見
    if (DUB_LIPS && !still && s.line?.text && s.line.type === '對白') {
      const sp = chars.has(s.line.who) && cast.find((e) => chars.get(e.char)?.c.id === chars.get(s.line.who).c.id);
      const turned = sp && (sp.partial || /背面|側面/.test(zhOf(sp.facing)) || langs.some((l) => TURNED_RE.test(joinC([pick(sp.pos, l), pick(sp.gaze, l), pick(sp.face, l)], l))));
      if (turned) warn(id, `這句台詞之後另外配音、對口型（${P.audio_plan}），說話的 ${sp.char} 卻${sp.partial ? '只有背影或局部入鏡' : '側著、背著，或低頭、回頭、鞠躬'}；嘴型要另外對上，臉要朝鏡頭、嘴不能被擋住。讓說話的人先站定、臉朝鏡頭說完再做動作，或把這句改成畫外音、鏡頭給聽的人`);
    }
    // 42：尾幀和首幀一樣，動作做不出來
    if (hasEndFrame(s) && endMode(s) !== 'existing') {
      const same = langs.map((l) => END_SAME_RE.exec(pick(s.end, l))?.[0]).find(Boolean);
      if (same) hint(id, `end 寫了「${same}」；尾幀要是動作做完之後看得見的差別，和首幀一樣的話動作在兩張一樣的圖之間做不出來。首幀寫動作開始前的樣子；這一鏡真的沒有變化（只有眨眼、呼吸），填 "last_frame": false`);
    }
    // 朝向與視線打架：正面朝向鏡頭卻看向畫面一側，工具只能二選一（把頭轉過去，或畫成斜眼）
    cast.forEach((e) => {
      const f = zhOf(e.facing);
      if (!f || e.partial) return;
      const g = langs.map((l) => pick(e.gaze, l)).join(' ');
      const side = /畫面左|frame left/i.test(g) ? '左' : /畫面右|frame right/i.test(g) ? '右' : '';
      if (!side) return;
      if (f === '正面') hint(id, `${e.char} 正面朝向鏡頭，視線卻看向畫面${side}側；工具只能把頭轉過去，或畫成斜眼。看向畫面${side}邊的人用「半側朝${side}」，正反打的對方才接得上；真的要臉朝鏡頭，視線就寫看向鏡頭附近`);
      else if (/朝[左右]$/.test(f) && f.slice(-1) !== side) hint(id, `${e.char} 的 facing 是「${f}」，視線卻看向畫面${side}側；是回頭看的話在 pos 寫清楚身體與頭各朝哪裡，不然把 facing 改成朝${side}`);
    });
    // 記號在看不到的那一側：提示詞不寫它（marksFor），整集收在一起提示一次。參考圖模式的提示詞本來就不寫記號
    if (!REF_MODE) {
      cast.forEach((e) => {
        const h = chars.get(e.char);
        if (!h || e.partial) return;
        for (const x of hiddenMarks(h.c, e, langs[0])) {
          const key = `${h.c.id}|${x}`;
          if (!hiddenSeen.has(key)) hiddenSeen.set(key, { c: h.c, mark: x, ids: [], why: new Set() });
          const rec = hiddenSeen.get(key);
          rec.ids.push(id);
          const dir = FACINGS[zhOf(e.facing)]?.dir;
          rec.why.add(dir ? `臉朝畫面${dir}，看到的是${dir}側` : '背對鏡頭');
        }
      });
    }
    // 背對鏡頭、只露背影或後腦的人：motion、end 寫到他的臉、眼、前襟，工具可能把他轉過來面對鏡頭
    if (!still) {
      cast.forEach((e) => {
        const h = chars.get(e.char);
        if (!h || !e.partial) return;
        const back = zhOf(e.facing) === '背面' || langs.some((l) => BACK_RE.test(`${isPartialText(e) ? pick(e.partial, l) : ''} ${pick(e.pos, l)}`));
        const w = back ? unseenCue(h, [...motionTextValues(s), s.end]) : '';
        if (w) hint(id, `${e.char} 背對鏡頭（只露背影或後腦），motion 或 end 卻寫到「${w}」；看不到的地方寫進影片提示詞，工具可能把人轉過來面對鏡頭。這個反應留到這個人正面入鏡的鏡頭（反打，或下一鏡的插入），這一鏡只寫看得到的肩膀、後腦與身體的動作`);
      });
    }
    // 43：首幀的欄位只能寫一個瞬間
    const prior = s.link === '接續' && shots[i - 1];
    const sameScene = prior && prior.scene === s.scene && beatOf(prior)?.pid === b?.pid;
    cast.forEach((e) => {
      for (const k of ['pos', 'gaze', 'hands', 'face']) {
        if (k === 'hands' && sameScene && e.hands && !isPartialText(e)) {
          const last = prior.cast?.find(x => x.char === e.char && !isPartialText(x));
          if (last && langs.some(l => {
            const hands = rawPick(e.hands, l);
            return hands === rawPick(last.hands, l) && (SEQ_RE.test(hands) || HAND_SEQUENCE_RE.test(hands));
          })) {
            hint(id, `${e.char} 的 hands 沿用 ${prior.id} 的整段先後動作。請核對上一鏡尾態，起始畫面只寫此刻的手位與持物，後續變化寫進 video_beats 或 motion 與 end`);
            continue;
          }
        }
        const m = langs.map((l) => SEQ_RE.exec(pick(e[k], l))?.[0]).find(Boolean);
        if (m) hint(id, `${e.char} 的 ${k} 寫了先後兩個動作（「${m}」）；${generatesFirst(s) ? '首幀' : '起始畫面'}只是一個瞬間，工具會挑一個或混在一起。這裡寫動作開始前的那一刻，後面的變化寫在 motion 與 end`);
      }
    });
    // 48：9:16 放不下並排的兩個人。全景、中全景也一樣（人被擠小，臉只剩幾個像素）：雙人鏡頭，或剛好兩個人完整入鏡時查
    if (P.aspect === '9:16' && (SIZE_RANK[sp.size] ?? -1) >= SIZE_RANK['全景'] && sp.type !== '過肩') {
      const both = cast.filter((e) => !e.partial && isPerson(e)); // 櫃台上的茶壺不算一個人
      const depth = both.some((e) => langs.some((l) => /前景|後景|縱深|身後|\b(foreground|background|behind)\b/i.test(pick(e.pos, l))));
      const pair = (SIZE_RANK[sp.size] ?? -1) >= SIZE_RANK['中景'] ? both.length >= 2 : both.length === 2 || (sp.type === '雙人' && both.length >= 2);
      if (pair && !depth) hint(id, `9:16 的${sp.size}裡並排兩個人，畫面放不下，人會被擠小或畫成兩個側臉對看；改成過肩、交替單人，或一前一後的縱深（pos 寫前景、後景）`);
    }
    if (NO_NEGATIVE && langs.some((l) => pick(s.negative, l))) warn(`${id}.negative`, '選定的工具沒有負面詞欄位，這一鏡的負面詞用不到；改寫成正面描述放進對應的片段');
    // 負面詞裡寫「文字」是對的；其他片段提到後製（工具寫不好字時連數字、文字也算），會把它們叫進畫面
    const postRe = (str) => POST_WORD_RE.exec(str) || (NO_TEXT ? TEXT_WORD_RE.exec(str) : null);
    const actionFragments = videoBeats(s).length ? videoBeats(s).map((b, index) => [`video_beats[${index}]`, b?.text]) : [['motion', s.motion]];
    const postHits = [...['props', 'frame', 'bg', 'end'].map((k) => [k, s[k]]), ...actionFragments, ...cast.flatMap((e) => ['pos', 'gaze', 'hands', 'face', 'partial'].map((k) => [`${e.char}.${k}`, e.partial === true && k === 'partial' ? null : e[k]]))]
      .filter(([, v]) => langs.some((l) => postRe(pick(v, l))));
    for (const [k, v] of postHits) {
      const w = langs.map((l) => postRe(pick(v, l))?.[0]).find(Boolean);
      warn(`${id}.${k}`, `片段寫到了「${w}」；它會進提示詞，工具會試著把字或數字畫出來。替後製留位置時只寫看得見的畫面（「掌心上方留一片暗色的空白」），不要說空白是給什麼的，後製的內容寫在 post`);
    }

    // Compare exact names and IDs only. A resemblance in prose is not permission to upload an image.
    if (s.video_inputs?.mode === 'reference') {
      const prose = [s.action, s.frame, s.motion, s.end, s.light,
        ...(Array.isArray(s.video_beats) ? s.video_beats.map(b => b?.text) : [])]
        .flatMap(text => langs.map(l => rawPick(text, l))).join('\n');
      const declared = new Set(fxIn(s).map(({ d }) => d.id));
      const linked = videoReferences(s);
      for (const d of fxDefs.values()) {
        if (declared.has(d.id) || isPost(d) || linked.some(r =>
          typeof r.asset === 'string' && r.asset.trim().startsWith(d.id + ' 特效參考圖'))) continue;
        const label = d.id + ' 特效參考圖';
        if (!shotReferenceEnabled(s, label)) continue;
        const named = langs.some(l => rawPick(d.name, l).length >= 2 && prose.includes(rawPick(d.name, l)));
        if (named || [...prose.matchAll(PROP_RE)].some(m => m[1] === d.id)) {
          warn(id, '文字提到特效 ' + d.id + '，但沒有連到參考圖。請核對 fx 或標明只用文字。');
        }
      }
    }
    // 特效
    if (s.fx != null && !Array.isArray(s.fx)) err(id, 'fx 要寫成陣列，例如 [{"id": "F01", "state": "上弦", "pos": "攤開的左手掌心"}]');
    (Array.isArray(s.fx) ? s.fx : []).forEach((e) => {
      const d = fxDefs.get(e?.id);
      if (!d) { err(id, `特效編號 ${e?.id ?? '（空）'} 不在設定檔的 effects 裡`); return; }
      const states = Object.keys(d.states && typeof d.states === 'object' ? d.states : {});
      if (e.state && !hasState(d, e.state)) err(id, `特效 ${e.id} 沒有「${e.state}」這個狀態（設定檔裡有：${states.join('、') || '沒有分狀態'}）`);
      if (!e.state && states.length) hint(id, `特效 ${e.id}（${d.name || ''}）有分狀態（${states.join('、')}），這一鏡沒寫 state，會用 desc；確認這一鏡是哪一個狀態`);
      if (!isPost(d) && !e.pos) warn(id, `特效 ${e.id} 沒寫 pos；特效在畫面哪裡、附著在什麼上面，生成工具會自己猜`);
      checkFrag(`${id} ${e.id}.pos`, e.pos);
      if (e.motion !== false) checkFrag(`${id} ${e.id}.motion`, e.motion);
      if (e.light !== false) checkFrag(`${id} ${e.id}.light`, e.light);
      if (NO_FAST && e.motion && langs.some((l) => FAST_RE.test(pick(e.motion, l)))) warn(id, `特效 ${e.id} 的 motion 用了「爆發／瞬間」這類字眼，選定的工具做不好快速的動作；寫成慢慢擴散、明暗起伏，快的留給後製`);
    });
    // 上一鏡的 end 把特效換到另一個狀態（{F02:半開}），這一鏡同一個人還在、也寫到了那個特效，fx 卻沒有它：提示詞不會畫出特效，它會消失。
    // 只看緊接的上一鏡、同一個場景，而且這一鏡的文字提到特效的編號、名稱或那個狀態，才提示
    {
      const prev = shots[i - 1];
      const again = prev && prev.scene === s.scene && cast.some((e) => (prev.cast || []).some((p) => chars.get(p.char)?.c.id === chars.get(e.char)?.c.id && chars.has(e.char)));
      const here = new Set(fxIn(s).map((x) => x.d.id));
      const said = again ? [s.action, s.continuity, ...motionTextValues(s), s.end, ...cast.flatMap((e) => [e.pos, e.gaze, e.hands, e.partial === true ? null : e.partial])]
        .flatMap((v) => langs.map((l) => rawPick(v, l))).join(' ') : '';
      for (const m of again ? rawPick(prev.end, langs[0]).matchAll(PROP_RE) : []) {
        const d = m[1][0] === 'F' ? fxDefs.get(m[1]) : null;
        const st = (m[2] || '').trim();
        if (!d || isPost(d) || !hasState(d, st) || here.has(d.id)) continue;
        const w = [d.id, zhOf(d.name), st].find((x) => x && said.includes(x));
        if (w) hint(id, `上一鏡 ${prev.id} 的 end 把 ${d.id}（${zhOf(d.name) || '特效'}）換成「${st}」，這一鏡也寫到了「${w}」，fx 卻沒有 ${d.id}；特效不會進提示詞，畫面上它會消失。看得到的話在 fx 加上 {"id": "${d.id}", "state": "${st}", "pos": "…"}；這一鏡看不到它就不用理會`);
      }
    }
    if (!videoBeats(s).length) checkFrag(`${id}.motion`, s.motion, !still);
    if (NATIVE_SOUND) checkFrag(`${id}.sound`, s.sound);
    if (s.ambient !== false) checkFrag(`${id}.ambient`, s.ambient);
    if (s.extras !== false) checkFrag(`${id}.extras`, s.extras);
    if (NATIVE_SOUND && s.ambient_sound !== false) checkFrag(`${id}.ambient_sound`, s.ambient_sound);
    // 運鏡的終點：沒有尾幀圖時，end 是影片工具知道鏡頭停在哪裡的唯一依據
    if (generatesVideo(s) && !isStatic(s)) {
      const endless = !langs.some((l) => pick(s.end, l));
      const warned = wantsTail(s) && cast.length;
      if (endless && !warned && !hasEndFrame(s)) {
        hint(id, `鏡頭在動（${zhOf(s.camera)}），請在 end 寫運鏡之後看到的樣子（「取景推到近景，只剩她的臉和肩膀」），影片提示詞才能交代運鏡停在哪裡`);
      } else if (!endless && !cam.custom && FRAMING_MOVES.has(cam.base) && !langs.some((l) => FRAMING_RE.test(pick(s.end, l)))) {
        hint(id, `運鏡「${cam.raw}」會改變取景，end 卻沒寫運鏡之後的取景（推到多近、拉到多寬、繞到哪一側）；寫出來，尾幀或影片才知道鏡頭停在哪裡（「取景推到近景，只剩她的臉和肩膀」）`);
      }
    }
    if (cam.pre.includes('手持') && cam.base === '固定') hint(id, '「手持固定」互相矛盾，腳本會當成固定鏡頭；原地的手持晃動只寫「手持」，要跟著動就寫「手持跟拍」「手持推近」');
    // 暖光的鏡頭沿用了不是為暖光寫的場景 palette：
    // 一是 palette 寫明以冷色為主；二是場景本身的光不暖、這一鏡（或機位）才換成暖光，而 palette 裡沒有任何暖色。
    // 後者常見於冷色調的夜戲裡點起燈籠、風燈：palette 是照月光寫的，燈光一亮，同一句提示詞就兩邊打架
    {
      const sc = scenes.get(s.scene) || {};
      const local = s.light || setupOf(s).light;
      if (local && !s.palette && pick(sc.palette, langs[0])) {
        const warmHere = (l) => WARM_LIGHT_RE.test(pick(local, l));
        // 主光是暖的，而且它的暖色（沒寫顏色的燭火、燈籠算「暖」）在場景的光和 palette 裡都找不到
        const unmatched = (l) => {
          const key = keyLight(pick(local, l));
          // 主光本身要是暖光：暖光的光源（燈籠、燭火）或帶暖色的光；「金色的眼睛發著微光」不算
          if (!WARM_LIGHT_RE.test(key) && !WARM_COLOR_LIGHT_RE.test(key)) return false;
          const fam = warmFamilies(key);
          const own = fam.length ? fam : ['warm'];
          const there = warmFamilies(joinC([pick(sc.palette, l), pick(sc.light, l)], l));
          return !own.some((f) => there.includes(f)) && !there.includes('warm');
        };
        if (langs.some((l) => warmHere(l) && coolDominant(pick(sc.palette, l)))) {
          hint(id, `這一鏡的光是暖光，場景的 palette 卻以冷色為主（「${zhOf(sc.palette)}」），同一句提示詞裡會打架；這一鏡覆寫 palette，或把場景的 palette 改成和所有光都相容的寫法（只寫暗部偏什麼色）`);
        } else if (langs.some(unmatched)) {
          hint(id, `這一鏡把光換成暖光（場景本身的光不暖），色彩卻沿用場景的 palette（「${zhOf(sc.palette)}」），裡面沒有任何暖色；palette 是照場景原本的光寫的，這一鏡覆寫 palette（例如「暖橘的燈光只照亮一角，其餘沉在冷灰的暗部裡」）`);
        }
      }
    }
    // 連戲備註寫到道具被收走或拿出來，這一鏡與前一鏡的 motion、end 卻沒寫。
    // 收走的字眼要和道具在同一個子句（「P01 收走了」）：「門已經關上，P01 在桌上；他把鑰匙收起」不算 P01
    if (s.continuity && PROP_MOVE_RE.test(String(s.continuity))) {
      const prev = shots[i - 1] || {};
      const moved = String(s.continuity).split(/[，。；;,\n]|\.(?:\s|$)/).filter((x) => PROP_MOVE_RE.test(x));
      for (const p of propDefs.values()) {
        const name = zhOf(p.name);
        // 道具編號要是獨立的一個詞：P01 不能算到鏡號 EP01-021 裡面
        const idRe = new RegExp(`(^|[^A-Za-z0-9])${p.id}(?![A-Za-z0-9])`);
        const hit = moved.some((x) => idRe.test(x) || (name && x.includes(name)));
        if (!hit) continue;
        const told = propEvidence(p, [...motionTextValues(s), s.end, ...motionTextValues(prev), prev.end], true)
          || (ELLIPSIS_RE.test(s.continuity) && propEvidence(p, [s.props, s.frame, ...cast.map((e) => e.hands)]));
        if (!told) hint(id, `continuity 寫到 ${p.id}${name ? `（${name}）` : ''}被收走或拿出來；確認動手的鏡頭拍到換態，或標明省略，讓切入畫面交代去向`);
      }
    }
    if (s.sound && langs.some((l) => MUSIC_RE.test(pick(s.sound, l)))) {
      hint(id, 'sound 寫到了配樂；sound 只寫故事裡聽得到的聲音（原生音訊時它會進影片提示詞），配樂的進出寫在 music');
    }
    if (wantsTail(s) && !s.video_inputs?.last?.file && cast.length && !s.end) warn(id, '缺少 end（尾幀與首幀的差別）；有首尾幀控制時動作最穩。這一鏡真的沒有變化（只有眨眼、呼吸）就填 "last_frame": false');
    if (s.last_frame != null && typeof s.last_frame !== 'boolean') warn(id, 'last_frame 只能填 false（這一鏡不出尾幀）或 true');
    if (s.video_inputs != null) checkVideoInputs(s, shots.slice(0, i));

    // 動作描述（靜幀不跑影片，motion 不會用到）
    const motions = still ? [] : langs.map(l => motionTextValues(s).map(value => pick(value, l)).filter(Boolean).join(T[l].stop));
    if (motions.some((m) => SPEECH_CUE_RE.test(m)) && !(NATIVE_AUDIO && onScreenSpeaker(s))) {
      hint(id, 'motion 用台詞的末音節定動作，本鏡的生成提示詞沒有這句人聲。改用可見動作或停頓秒數，字音的對齊寫在 post');
    }
    if (NO_FAST && motions.some((m) => FAST_RE.test(m))) warn(id, 'motion 用了「快速／劇烈／瞬間」這類字眼，選定的工具做不好快速的動作（tool_limits.fast_motion 是 false），容易變形；改用剪接表現速度，單鏡內寫正常速度、小幅度');
    if (motions.some((m) => SLOW_RE.test(m))) slow++;
    const fullCast = cast.filter((e) => !isPartialText(e));
    if (fullCast.length && !still) {
      for (const [index, l] of langs.entries()) {
        const m = motions[index].toLowerCase();
        const tags = fullCast.map((e) => { const h = chars.get(e.char); return h ? tagOf(h.c, h.v, l).toLowerCase() : ''; }).filter(Boolean);
        const names = videoKind(s) === 'i2v' ? fullCast.map(e => chars.get(e.char)?.c.name?.toLowerCase()).filter(Boolean) : [];
        if (m && tags.length && ![...tags, ...names].some(reference => m.includes(reference))) {
          warn(id, `motion（${l}）沒有用到任何角色的短稱（tag）；請用短稱指人，不要用代名詞或名字`);
        }
      }
    }

    // 銜接
    if (s.link !== '切' && s.link !== '接續') err(id, 'link 只能是「切」或「接續」');
    if (s.first_edit != null && neededFirst.has(s)) {
      const previous = shots.slice(0, i).find((shot) => shot.id === s.first_edit?.from);
      if (s.first_edit?.frame !== undefined && !['first', 'tail'].includes(s.first_edit.frame))
        err(id, 'first_edit.frame 可填 first 或 tail');
      if (s.first_edit?.frame === 'tail' && (!previous || !hasEndFrame(previous)))
        err(id, 'first_edit.frame 為 tail 時，來源鏡必須有規劃的尾幀');
      const sameDirection = previous && (s.setup || previous.setup
        ? s.setup && s.setup === previous.setup
        : s.angle && zhOf(s.angle) === zhOf(previous.angle));
      if (s.link !== '切' || !sameDirection || previous.scene !== s.scene ||
          !langs.some((l) => pick(s.first_edit.change, l))) {
        err(id, 'first_edit 限圖生影片的「切」鏡，from 要指向同場同朝向的較早鏡頭，change 要寫出改圖內容。反打請掛新方向的機位背景圖');
      }
    }
    if (s.ref_roles != null && (!isObj(s.ref_roles) ||
      Object.values(s.ref_roles).some((role) => role !== false && (!isObj(role) || !langs.some((l) => pick(role.use, l)))))) {
      err(id, 'ref_roles 要以參考圖名稱為鍵，填 false 移除，或填含 use 和可選 ignore 的物件');
    }
    for (const [label, role] of Object.entries(isObj(s.ref_roles) ? s.ref_roles : {})) {
      if (!isObj(role)) continue;
      if (role.optional !== undefined && typeof role.optional !== 'boolean')
        err(id, label + ' 的 optional 請填布林值');
      if (role.priority !== undefined && (!Number.isSafeInteger(role.priority) || role.optional !== true))
        err(id, label + ' 的 priority 只適用於 optional 為 true 的素材，請填整數');
    }
    const review = s.keyframe_review;
    if (review !== undefined && typeof review !== 'boolean') {
      if (!isObj(review)) err(id, 'keyframe_review 請填布林值或含 previousShot、checks 的物件');
      else {
        checkKeys(id + '.keyframe_review', review, ['previousShot', 'checks']);
        if (review.previousShot !== undefined && review.previousShot !== null &&
            !shots.slice(0, i).some(prior => prior.id === review.previousShot))
          err(id, '審核對照的 previousShot 必須是本集前面的鏡號');
        if (review.checks !== undefined && (!Array.isArray(review.checks) ||
            review.checks.some(check => typeof check !== 'string' || !check.trim())))
          err(id, '實圖驗收 checks 請填可在圖上指出的檢查項目字串陣列');
      }
    }
    if (s.link === '接續') {
      const prev = shots[i - 1];
      if (!prev) err(id, '第一鏡不能是「接續」');
      else {
        const sameScene = prev.scene === s.scene;
        const sameCast = castKey(prev) === castKey(s);
        const differentSetup = prev.setup && s.setup && prev.setup !== s.setup;
        const continuation = reusesLast(s) ? '沿用上一鏡的最後一幀' : '延續上一鏡的畫面';
        if (!sameScene) warn(id, `「接續」表示${continuation}，但場景和上一鏡不同；應該是「切」`);
        if (!sameCast) warn(id, `「接續」表示${continuation}，但畫面中的角色和上一鏡不同；應該是「切」`);
        if (differentSetup) warn(id, `「接續」表示${continuation}，但機位和上一鏡不同；應該是「切」`);
        const beforeMm = lensMm(spec(prev).lens), afterMm = lensMm(sp.lens);
        if (sameScene && !differentSetup && beforeMm && afterMm && beforeMm !== afterMm &&
            ![prev,s].some(c => /變焦|变焦|\bzoom\b/iu.test(zhOf(c.camera)))) {
          hint(id, `「接續」的焦段從 ${beforeMm}mm 變成 ${afterMm}mm。核對交界畫幅，確認變焦時點與兩端焦距，或沿用原焦段`);
        }
        // 運鏡和需要尾幀圖的鏡頭已有各自的 end 檢查。這裡只補單首幀的固定機位接續。
        const needsTailEnd = wantsTail(prev) && prev.cast?.length && !prev.end;
        if (reusesLast(s) && sameScene && sameCast && !differentSetup && !s.transition
          && !isStill(prev) && isStatic(prev) && !needsTailEnd && !langs.some((l) => pick(prev.end, l))) {
          hint(prev.id, `下一鏡 ${id} 會沿用這一鏡的最後一幀，請用 end 寫出站位、姿勢、持物或取景的收尾狀態。只用首幀生成時也要寫`);
        }
      }
      if (s.transition) warn(id, `「接續」是同一個鏡頭延續下去，中間沒有剪接點，不會有轉場（目前填了「${s.transition}」）；要轉場就改成「切」`);
    } else if (i > 0) {
      // 跳接：主體、景別、類型、角度、機位都和上一鏡一樣，卻切了一刀
      const prev = shots[i - 1];
      const ps = spec(prev);
      const same = prev.scene === s.scene && hasFullCast(s) && subjectKey(prev) === subjectKey(s)
        && sp.size && ps.size === sp.size && ps.type === sp.type && (ps.angle || '平視') === (sp.angle || '平視')
        && (ps.height || '') === (sp.height || '') && (prev.setup || '') === (s.setup || '');
      if (same && !/跳接/.test(s.transition || '')) {
        warn(id, `和上一鏡的主體、景別（${sizeLabel(s)}）、角度都一樣，直接切會像跳接；景別差一級以上、換角度或機位，或中間插一個反應／插入鏡頭。真的是同一個鏡頭延續就用「接續」，刻意要跳接就在 transition 寫「跳接」`);
      }
    }

    const tr = String(s.transition ?? '').trim();
    if (tr && !DEFAULT_CUT.test(tr) && !TRANSITIONS.some((w) => tr.startsWith(w))) {
      hint(id, `transition「${tr}」不在用詞表裡（${TRANSITIONS.join('、')}）；剪接的人只能照字面猜，腳本也不會替它做跳接、甩鏡這類檢查。用表裡的詞，要補充的寫在後面（「疊化，兩秒」）`);
    }

    // 時長
    const d = Number(s.duration) || 0;
    if (s.line != null && !(isObj(s.line) && s.line.text)) {
      warn(id, isObj(s.line)
        ? 'line 沒有 text；沒有台詞就拿掉 line，有台詞就寫在 text'
        : 'line 要寫成 {"type": "對白", "who": "C01", "text": "…"}；目前的寫法腳本讀不懂，這句台詞不會進字幕、表格和提示詞');
    }
    if (s.line && s.line.text) {
      const need = speakSeconds(s.line.text) + 0.3;
      if (longerThan(need, d)) warn(id, `對白／旁白約需 ${need.toFixed(1)} 秒（字數 ÷ ${RATE} + 0.3），但這一鏡只有 ${d} 秒；先還原接話與停頓，再調整鏡長或按原文分到相鄰兩鏡的 line 跨鏡續句，定稿不改字`);
      if (!LINE_TYPES.includes(s.line.type)) hint(id, 'line.type 請用「對白」（說話的人在畫面裡）、「畫外音」（人在現場但這一鏡沒拍到他說話）、「旁白」或「內心獨白」');
      if (s.line.type === '對白' && chars.has(s.line.who) && chars.get(s.line.who).c.mouthless) {
        const sp = chars.get(s.line.who).c;
        hint(id, `${sp.id}${sp.name ? ` ${sp.name}` : ''} 沒有嘴（mouthless），不會對口型；type 改用「畫外音」，並在 motion 寫一個看得見的說話信號（燈光隨話語明暗、壺蓋輕輕跳動）`);
      }
      if (s.line.type === '對白' && chars.has(s.line.who)) {
        const speaker = chars.get(s.line.who).c.id;
        const onScreen = cast.some((e) => chars.get(e.char)?.c.id === speaker && !e.partial);
        if (!onScreen && NATIVE_AUDIO && (storyLink?.speech.has(id) || storyLink?.deferredSpeech.has(id)) && generatesVideo(s))
          err(id, '原生對白缺少可見的說話者，會漏掉台詞。途中入畫可用 cast.enter_at，畫外發聲請核對畫外音與 native_audio。');
        if (!onScreen) hint(id, `這句是「對白」，但說話的 ${speaker} 沒有正面入鏡；說話的人不在畫面裡（或只有背影）時 type 用「畫外音」，原生音訊也不會替這一鏡生成他的聲音`);
      }
      if (NATIVE_AUDIO && generatesVideo(s) && (onScreenSpeaker(s) || s.line.native_audio) &&
          langs.some(l => quotedSpeechInEffect(s,l)))
        err(id+'.sound', '音效重引了本鏡台詞。人聲只留在 line，音效改寫為第幾字或哪個動作落下時發生。');
      checkFrag(`${id}.line.tone`, s.line.tone);
    }
    checkDialogueCues(s);
    checkSubtitleBreaks(s);
    if (s.separate_generation !== undefined && (typeof s.separate_generation !== 'string' || !s.separate_generation.trim()))
      err(id, 'separate_generation 要寫明單獨製作的理由');
    checkVideoPromptStates(s, d);
    if (s.take_review !== undefined) {
      const reviewError = isStill(s) || reuseClip(s) ? 'take_review 需用於生成影片的鏡頭' :
        takeReviewError(s.take_review, genLength(s) ?? d, d);
      if (reviewError) err(id, reviewError);
    }
    if (HAS_CLIP && !still && !reuseClip(s) && genLength(s) === null) {
      warn(id, `成片 ${d} 秒超過工具單次可生成的 ${MAX_CLIP} 秒；請拆鏡`);
    }

    // 提示詞長度
    for (const l of langs) {
      // 工具參數（--ar 9:16）不是提示詞的文字，不算進長度
      if (generatesFirst(s)) checkLimit(id, 'image', IMAGE_SUFFIX ? imagePrompt(s, l).slice(0, -IMAGE_SUFFIX.length).trim() : imagePrompt(s, l), l);
      for (const f of namedKeyframes(s)) if (f.prompt) checkLimit(id + ' ' + f.id, 'image', pick(f.prompt, l), l, '關鍵幀圖像');
      if (Number(LIMITS.video?.[l]) > 0 && generatesVideo(s)) {
        const vp = videoPrompt(s, l);
        const param = videoSuffixParts(s, l).param;
        checkLimit(id, 'video', param && vp.endsWith(param) ? vp.slice(0, -param.length).trim() : vp, l);
      }
    }
  });
  for (const { c, mark, ids, why } of hiddenSeen.values()) {
    hint(c.id, `記號「${mark}」在 ${ids.join('、')} 看不到（${[...why].join('；')}），這幾鏡的提示詞不寫它：寫進去，工具會把它畫到看得見的那一側，鏡頭之間左右亂跳。記號是觀眾認人的依據，要讓它入鏡，就安排一鏡讓那一側朝向鏡頭`);
  }

  // 背景的臨時演員：ambient 寫了賓客、路人在動，首幀卻沒有任何人（extras），影片裡的人只能憑空出現，相鄰鏡頭一下空、一下滿
  {
    const missing = new Map(); // ambient 寫在哪裡 → { 碰到的字, 鏡號 }
    for (const s of shots) {
      if (!s || isStill(s) || reusesLast(s) || langs.some((l) => extrasOf(s, l))) continue;
      const word = langs.map((l) => EXTRAS_RE.exec(ambientOf(s, l))?.[0]).find(Boolean);
      // 群體角色（「三個穿襯衫的同事」）已經在 cast 裡，ambient 寫的多半就是他們
      if (!word || (s.cast || []).some((e) => groupOf(chars.get(e.char)?.c || {}))) continue;
      const su = setupOf(s);
      const where = s.ambient ? `${s.id}.ambient` : su.ambient ? `${s.setup}.ambient` : `${s.scene}.ambient`;
      if (!missing.has(where)) missing.set(where, { word, ids: [] });
      missing.get(where).ids.push(s.id);
    }
    for (const [where, { word, ids }] of missing) {
      hint(where, `ambient 寫到了人（「${word}」），會進 ${ids.join('、')} 的影片提示詞，這幾鏡卻沒有填 extras（背景的臨時演員）；首幀裡沒有這些人，影片裡的人只能憑空出現，相鄰鏡頭的背景一下空、一下滿。在機位或鏡頭填 extras（「背景裡三三兩兩站著穿禮服的賓客」），它只進首幀，不進背景圖；這幾鏡真的沒有人，就把人從 ambient 拿掉，或在那一鏡覆寫 ambient`);
    }
  }
  // 負面詞擋掉背景的人，卻有鏡頭要臨時演員：工具會把他們擦掉，或讓他們忽有忽無
  if (!NO_NEGATIVE) {
    const withExtras = shots.filter((s) => s && langs.some((l) => extrasOf(s, l)));
    const negHit = (v) => langs.map((l) => NEG_PEOPLE_RE.exec(pick(v, l))?.[0]).find(Boolean);
    const conflict = (where, word, ids) => hint(where, `負面詞寫了「${word}」，${ids.join('、')} 卻有背景的臨時演員（extras）；工具會把他們擦掉，或讓他們在鏡頭裡忽有忽無。改寫成只擋突然多出來的人（「人物憑空出現或消失」），不要擋所有的人`);
    const ids = withExtras.map((s) => s.id);
    const g = negHit(P.negative_global);
    if (g && ids.length) conflict('project.negative_global', g, ids);
    const v = negHit(P.negative_video);
    const filmed = withExtras.filter((s) => !isStill(s)).map((s) => s.id);
    if (v && filmed.length) conflict('project.negative_video', v, filmed);
    for (const s of withExtras) {
      const w = negHit(s.negative);
      if (w) conflict(`${s.id}.negative`, w, [s.id]);
    }
  }

  // 朝向的連戲：同一個機位裡，同一個人上一鏡臉朝左、這一鏡朝右，多半是越軸或寫錯
  {
    const lastDir = new Map();
    for (const s of shots) {
      if (!s.setup) continue;
      for (const e of s.cast || []) {
        const dir = FACINGS[zhOf(e.facing)]?.dir;
        const h = chars.get(e.char);
        if (!dir || !h) continue;
        const key = `${s.setup}|${h.c.id}`;
        const prev = lastDir.get(key);
        if (prev && prev.dir !== dir) hint(s.id, `${h.c.id} 在機位 ${s.setup} 的 ${prev.id} 臉朝畫面${prev.dir}，這一鏡朝${dir}；同一個機位裡左右對調多半是越軸。人物真的轉身了就在前一鏡的 end 寫出來`);
        lastDir.set(key, { dir, id: s.id });
      }
    }
  }
  // 身高：兩個人以上同框、看得到身體時，沒寫身高的角色會被畫成一樣高
  {
    const told = new Set();
    for (const s of shots) {
      if (!showStature(s)) continue;
      // 只比人與半人：器物、動物、異獸的大小已經在 look 裡拿人來比
      const forms = (s.cast || []).filter((e) => bodyShown(e, s) && isPerson(e)).map((e) => chars.get(e.char));
      const people = [...new Map(forms.map(({ c }) => [c.id, c])).values()];
      const missing = people.filter((c) => forms.some((h) => h.c === c && !statureOf(h.c, h.v, langs[0])));
      const key = people.map((c) => c.id).sort().join('+');
      if (missing.length && people.length >= 2 && !told.has(key)) {
        told.add(key);
        hint(s.id, `${people.map((c) => c.id).join('、')} 同框而且看得到身體，${missing.map((c) => c.id).join('、')} 沒有寫 stature（身高；有自己 look 的形態寫在那個形態）；生成工具常把同框的人畫得一樣高。寫絕對身高，例如「身高約一百八十公分」，同框時腳本會把每個人的身高一起寫進去`);
      }
    }
  }

  // 聲線：有台詞的角色與旁白都要先定一個聲線，配音、原生音訊、整季的每一集才會是同一個聲音
  {
    const speakers = new Map();
    let narrated = false;
    for (const s of shots) {
      const ln = s.line;
      if (!ln?.text) continue;
      if (chars.has(ln.who)) { const c = chars.get(ln.who).c; if (!speakers.has(c.id)) speakers.set(c.id, c); } else if (ln.type === '旁白' || ln.who === '旁白') narrated = true;
    }
    for (const c of speakers.values()) {
      const vs = Array.isArray(c.variants) ? c.variants : [];
      if (!pick(c.voice, langs[0]) && !vs.some((v) => pick(v.voice, langs[0]))) {
        hint(c.id, `${c.name || c.id} 有台詞，沒有寫 voice（聲線）；配音和生成都要照同一個聲線，每一集才不會換一個聲音。寫性別年齡、音色、語速，例如「二十多歲的女聲，音色偏低，說話慢」`);
      }
    }
    if (narrated && !pick(P.narrator_voice, langs[0])) hint('project.narrator_voice', '有旁白，沒有寫 narrator_voice（旁白的聲線）；整季的旁白要是同一個聲音');
  }

  // 道具連戲：同一個機位、取景沒有變近，前一鏡畫面裡的道具卻沒寫到，中間也沒有一鏡交代它被拿走。
  // 同機位的首幀是從前一張改出來的，沒交代就消失的道具，生成時常常又被畫回來
  {
    const propIds = (vals) => {
      const out = new Set();
      for (const v of vals) for (const m of rawPick(v, langs[0]).matchAll(PROP_RE)) if (m[1][0] === 'P' && propDefs.has(m[1])) out.add(m[1]);
      return out;
    };
    const frameFields = (s) => [s.props, s.bg, s.frame, ...(s.cast || []).flatMap((e) => [e.pos, e.gaze, e.hands, e.face, isPartialText(e) ? e.partial : null])];
    // 記兩種可以比對的取景。沒命名的機位也可能以同一個實測起幅重現。
    // 只承認同場、同視點與朝向、同焦距及感光面。取樣不全時不能從景別猜機位。
    const seen = new Map();
    shots.forEach((s, i) => {
      const frame = frameFields(s), here = propIds(frame);
      const routes = [];
      if (s.setup) routes.push(['setup:'+s.setup,s.setup]);
      const report=frameReports.get(s.id)?.find(f=>f.at===0);
      const origin=report && s.frame_checks.find(f=>f.at===0);
      if (origin?.eye && origin.look && report.focalMm && report.widthMm)
        routes.push([JSON.stringify([s.scene,origin.eye,origin.look,origin.up??[0,0,1],report.focalMm,report.widthMm]),'起幅取樣']);
      const noticed=new Set();
      for (const [key,setup] of routes) {
        if (!seen.has(key)) seen.set(key,new Map());
        const last=seen.get(key);
        for (const [pid,k] of last) {
          if (here.has(pid) || noticed.has(pid)) continue;
          const before=shots[k], prop=propDefs.get(pid);
          // 起幅提到名稱即可，移走則必須和動作同句。另一時空的調度不能替這裡收走物件。
          const removed=propEvidence(prop,[...motionTextValues(before),before.end],true)
            || shots.slice(k+1,i).some(x=>x.scene===s.scene && propEvidence(prop,[...motionTextValues(x),x.end,x.action],true))
            || (ELLIPSIS_RE.test(s.continuity||'') && propEvidence(prop,[s.continuity],true));
          if (removed) { last.delete(pid); continue; }
          const notCloser=(SIZE_RANK[spec(s).size]??Infinity)<=(SIZE_RANK[spec(before).size]??-Infinity);
          if (!notCloser || propEvidence(prop,frame)) continue;
          noticed.add(pid);
          propReturns.push({from:before.id,shot:s.id,prop:pid});
          const name=zhOf(prop.name);
          hint(s.id, `${pid}${name ? `（${name}）` : ''}在 ${before.id}（同一個機位 ${setup}）的畫面裡，這一鏡取景沒有比較近，卻沒有寫到它；請核對去向，在畫框內交代位置，或用連戲備註交代遮擋與省略`);
        }
        for (const pid of here) last.set(pid,i);
      }
    });
  }

  // 道具狀態連戲：有分狀態的道具，某一鏡把它換成了另一個狀態（end 寫 {P01:缺角}），之後的鏡頭畫面裡卻寫成別的樣子，
  // 常見的是忘了寫狀態、寫成 {P01}，畫出來又變回 desc 的樣子。換場景、隔好幾鏡也照樣接，伏筆回收的那一鏡最容易漏。
  // 狀態從分集表接：上一集的 state 寫了 {P01:缺角}，這一集就從缺角開始；這一集結束時的狀態也和這一集的 state 對照。
  {
    const stated = (pid) => { const d = propDefs.get(pid); return !!d && isObj(d.states) && Object.keys(d.states).length > 0; };
    /** 片段裡寫到的有狀態道具：[編號, 狀態]，沒寫狀態是 ''（desc 的樣子）；設定檔沒有的狀態略過（另外會報錯） */
    const stateRefs = (vals) => vals.flatMap((v) => [...rawPick(v, langs[0]).matchAll(PROP_RE)])
      .filter((m) => m[1][0] === 'P' && stated(m[1]) && (!m[2] || hasState(propDefs.get(m[1]), m[2].trim())))
      .map((m) => [m[1], (m[2] || '').trim()]);
    const frameOf = (s) => [s.props, s.bg, s.frame, ...(Array.isArray(s.cast) ? s.cast : []).flatMap((e) => [e?.pos, e?.gaze, e?.hands, e?.face, e && isPartialText(e) ? e.partial : null])];
    const nameOf = (pid) => zhOf(propDefs.get(pid)?.name);
    const label = (pid) => `${pid}${nameOf(pid) ? `（${nameOf(pid)}）` : ''}`;
    const look = (st) => (st ? `「${st}」` : '原本的樣子（desc）');
    const tokenOf = (pid, st) => `{${pid}${st ? `:${st}` : ''}}`;
    // 在畫面外變的：continuity 寫了新的狀態（{P01:缺角}，變回原本的樣子寫 {P01}）。只寫到道具的名字不算，連戲備註常常順口提到它
    const noted = (s, pid, st) => stateRefs([s.continuity]).some(([p, x]) => p === pid && x === st);
    const cur = new Map(); // 道具 → { st, from }：目前的狀態，以及從哪裡知道的
    const first = new Map(); // 這一集一開始的狀態
    const set = (pid, st, from) => { cur.set(pid, { st, from }); if (!first.has(pid)) first.set(pid, st); };
    const eps = Array.isArray(seriesForEp?.episodes) ? seriesForEp.episodes : [];
    const at = epPlan ? eps.indexOf(epPlan) : -1;
    const prevPlan = at > 0 && isObj(eps[at - 1]) ? eps[at - 1] : null;
    if (prevPlan) for (const [pid, st] of stateRefs([prevPlan.state])) set(pid, st, `分集表 ${prevPlan.episode || '上一集'} 的 state`);
    shots.forEach((s) => {
      if (!isObj(s)) return;
      for (const [pid, st] of stateRefs(frameOf(s))) {
        const c = cur.get(pid);
        if (!c || c.st === st || noted(s, pid, st)) { set(pid, st, s.id); continue; }
        hint(s.id, `${label(pid)}在 ${c.from} 是${look(c.st)}，這一鏡的畫面寫的是 ${tokenOf(pid, st)}（${look(st)}），中間沒有一鏡交代它變了，前後會接不上。沒有變就寫成 ${tokenOf(pid, c.st)}；在畫面裡變的，在變的那一鏡的 motion 或 end 寫 ${tokenOf(pid, st)}；在畫面外變的（隔了一段時間），在這一鏡的 continuity 寫上 ${tokenOf(pid, st)}`);
      }
      // 這一鏡做完之後的狀態：motion 寫到的狀態（「摔成{P01:缺角}」），end 寫的為準
      for (const [pid, st] of stateRefs(motionTextValues(s))) if (st) set(pid, st, `${s.id} 的 ${videoBeats(s).length ? 'video_beats' : 'motion'}`);
      for (const [pid, st] of stateRefs([s.end])) set(pid, st, `${s.id} 的 end`);
    });
    if (epPlan) {
      const said = new Map(stateRefs([epPlan.state]));
      for (const [pid, st] of said) {
        const c = cur.get(pid);
        if (c && c.st !== st) hint('分集表', `${epKey} 的 state 寫 ${label(pid)}結束時是${look(st)}，這一集最後是${look(c.st)}（${c.from}）；改分集表的 state，或補一鏡交代它變了`);
      }
      const hasNext = at >= 0 && at < eps.length - 1;
      for (const [pid, c] of cur) {
        if (!hasNext || said.has(pid) || first.get(pid) === c.st) continue;
        hint('分集表', `這一集把 ${label(pid)}從${look(first.get(pid))}換成了${look(c.st)}（${c.from}），分集表 ${epKey} 的 state 沒有寫；寫上 ${tokenOf(pid, c.st)}，下一集才接得上`);
      }
    }
  }

  // 節拍與高點：鏡頭有沒有照著場次設計安排
  if (originalScript) {
    const source = originalScript.episode;
    const covered = new Set(plans.map((p, i) => findEpisodeScene(source, p.source_scene ?? planId(p, i))));
    for (const scene of source?.scenes || []) {
      if (!covered.has(scene)) {
        err('劇本第 ' + scene.id + ' 場', '正式分鏡的 plan 缺少這一場；補上場次及鏡頭，或以 omit_reason 記錄略過理由');
      }
    }
    for (const problem of sourceDialogueChecks(originalScript)) err(problem.where, problem.msg);
  }
  if (plans.length && shots.length) {
    const tagged = shots.map((s) => ({ s, b: beatOf(s) })).filter((x) => x.b && !x.b.bad);
    const untagged = shots.filter((s) => !beatOf(s));
    const lastWritten = plans.map((p, pi) => tagged.some((x) => x.b.pid === planId(p, pi))).lastIndexOf(true);
    plans.forEach((p, i) => {
      const pid = planId(p, i);
      const where = 'plan 第 ' + pid + ' 場';
      const explicit = tagged.some(x => x.b.pid === pid);
      const uniquePlace = p.scene && plans.filter(item => item.scene === p.scene).length === 1;
      const fallback = uniquePlace && untagged.some(shot => shot.scene === p.scene);
      if (omitted(p) && (explicit || fallback)) err(where, '已標記 omit_reason，卻仍有鏡頭指向這一場');
      if (omitted(p) || explicit || fallback) return;
      if (!partial) err(where, '正式分鏡沒有任何鏡頭覆蓋這一場；補上對應 beat，或寫 omit_reason 記錄略過理由');
      else if (i > lastWritten) hint(where, '沒有任何鏡頭的 beat 指向這一場；一場一場寫的途中，還沒寫完的場次可以先不管');
      else warn(where, '沒有任何鏡頭的 beat 指向這一場');
    });
    if (!tagged.length) {
      hint('beat', '鏡頭都沒有填 beat（這一鏡屬於哪一場的哪個節拍，例如 "1.3"）；填了腳本才能檢查節拍有沒有漏拍');
    } else {
      if (untagged.length) warn('beat', `${untagged.map((s) => s.id).join('、')} 沒有填 beat；其他鏡頭都有，這幾鏡不會算進高點與節拍的檢查`);
      plans.forEach((p, pi) => {
        const pid = planId(p, pi);
        const where = `plan 第 ${pid} 場`;
        const beats = beatsOf(p);
        const mine = tagged.filter((x) => x.b.pid === pid);
        if (!mine.length || omitted(p)) return;
        // 兩個以上的角色同場，就有站位、走位與軸線要先決定
        const people = new Set(mine.flatMap((x) => (x.s.cast || []).map((e) => chars.get(e.char)?.c).filter((c) => c && kindOf(c) !== '器物').map((c) => c.id)));
        if (people.size >= 2 && !p.blocking) {
          hint(where, `這場戲有 ${people.size} 個角色，沒有寫 blocking（走位）；先寫清楚每個人在空間裡的起點、往哪裡移動、軸線在誰和誰之間，機位和視線方向才排得對`);
        }
        const counts = beats.map((_, k) => mine.filter((x) => x.b.idx === k).length);
        const lastBeat = Math.max(...mine.map((x) => x.b.idx));
        counts.forEach((n, k) => {
          if (!n && !(partial && pi === lastWritten && k > lastBeat)) {
            warn(where, `節拍 ${k + 1}「${beats[k]}」沒有任何鏡頭；核對原文和已拍範圍`);
          }
        });
        if (beats.length >= 4 && counts.every((n) => n === 1)) {
          hint(where, `${beats.length} 個節拍都只有一鏡，容易變成原文一句對一鏡；重要的節拍拆成動作與反應兩鏡，或在高點前加一個停頓`);
        }
        // 整集的第一鏡是從後面提前的鉤子（漫劇常這樣開場）時，它的節拍本來就比下一鏡後面，不算倒退
        const hookFirst = mine.length > 1 && mine[0].s === shots[0] && mine[0].b.idx > mine[1].b.idx;
        for (let k = hookFirst ? 2 : 1; k < mine.length; k++) {
          if (mine[k].b.idx < mine[k - 1].b.idx) {
            hint(mine[k].s.id, `beat 從 ${pid}.${mine[k - 1].b.idx + 1} 倒回 ${pid}.${mine[k].b.idx + 1}；鏡頭順序和節拍順序不一致。平行剪輯或閃回沒關係，否則檢查 plan 的節拍順序`);
            break;
          }
        }
        const pk = peakIndex(p);
        if (p.peak && pk < 0) { hint(where, `peak「${p.peak}」對不上任何一個節拍；寫節拍的序號（例如 4），或和 beats 裡的文字一字不差`); return; }

      });
    }
  }

  if (legacySize) {
    hint('整體', `${legacySize} 鏡把鏡頭類型寫在 size 裡（過肩、主觀、背影、空鏡、物件特寫）；腳本照舊處理，但這些鏡頭沒有景別。建議改成 size 填景別、type 填鏡頭類型`);
  }

  // 景別一直不變：正反打用成對的景別很正常，所以只在連續四鏡以上才提示
  const sizeOf = (s) => spec(s).size;
  let run = 1;
  for (let i = 1; i <= shots.length; i++) {
    if (i < shots.length && sizeOf(shots[i]) && sizeOf(shots[i]) === sizeOf(shots[i - 1]) && shots[i].scene === shots[i - 1].scene) run++;
    else {
      if (run >= 4) hint(shots[i - run].id, `從這一鏡起連續 ${run} 鏡都是${sizeOf(shots[i - 1])}；情緒有轉折的地方推近一級，或插一個插入鏡頭、空鏡換氣`);
      run = 1;
    }
  }
  const totalSec = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
  // 建議切點是給之後可能切成短片的形式（漫劇、短劇）；動畫、真人劇、MV 這類完整的一集不用
  if (longerThan(totalSec, 60) && !SHORT_EP && (!FORMAT || ['漫劇', '短劇'].includes(FORMAT)) && !shots.slice(0, -1).some((s) => s.cut)) {
    hint('整體', `整集約 ${Math.round(totalSec)} 秒，沒有標任何建議切點；在場景結束或懸念處加上 cut，使用者想切短時才有地方下刀`);
  }
  if (EP_LEN && shots.length) {
    if (longerThan(totalSec, EP_LEN[1])) {
      warn('整體', `整集約 ${roundVideoSeconds(totalSec)} 秒，超過單集長度上限 ${EP_LEN[1]} 秒；先還原接話與停頓，再調整鏡長或跨鏡續句，定稿不改字。仍超長請列出取捨，交由使用者決定`);
    } else if (longerThan(EP_LEN[0], totalSec)) {
      if (partial) hint('整體', `分批草稿目前 ${Math.round(totalSec)} 秒；全部節拍拍完再核對單集下限。`);
      else warn('整體', `整集約 ${roundVideoSeconds(totalSec)} 秒，不到單集長度下限 ${EP_LEN[0]} 秒；不要用放慢的鏡頭撐，補反應鏡頭、插入鏡頭，或把下一集開頭的內容提前`);
    }
  }
  if (seriesForEp && !epPlan) hint('分集表', `bible.json 旁邊的 series.json 裡沒有 ${epKey || '這一集'}；分集表要先排到這一集，拆鏡才有鉤子與卡點可以對照`);
  const durs = new Set(shots.map((s) => Number(s.duration)));
  if (shots.length >= 6 && durs.size === 1) hint('整體', `所有鏡頭都是 ${[...durs][0]} 秒，節奏會單調；依內容給長短變化`);
  if (shots.length >= 5 && slow / shots.length > 0.6) {
    hint('整體', `${slow}/${shots.length} 鏡的 motion 都強調「緩慢」，成片容易像慢動作；多數鏡頭寫「自然速度、幅度小」即可`);
  }
}
// ---------- 多鏡頭合併生成（原逐鏡分鏡仍是驗收與重生依據） ----------
const mergeText = (v) => typeof v === 'string' ? !!v.trim() : isObj(v) &&
  ['zh', 'en'].some((l) => typeof v[l] === 'string' && v[l].trim()) &&
  Object.values(v).every((x) => typeof x === 'string');

const TIME_BREAK = /(?:時間|时间)跳[躍跃轉转]|(?:時空|时空)跳[轉转接]|(?:時間|时间)省略|跳[時时]|切[入回到]+回[憶忆]|回憶畫面|回忆画面|[閃闪]回|倒[敘叙]|隔[天地日]|翌日|次日|[數数][天年][後后]|多年[前後后]|(?:^|[，。；：\s])回[憶忆](?:$|[，。；：\s])|\b(?:flashback|flash[- ]forward|time (?:jump|skip)|(?:hours|days|years) later|next (?:morning|day))\b/iu;
const READABLE = /[讀读]得?清|可[讀读](?:的)?(?:字|文字)|[讀读]出.*(?:字|[號号][碼码])|辨[讀读]|看清.*(?:字|[號号][碼码])|字幕|花字|[畫画]面文字|字[樣样]|[寫写][著着有]|\b(?:legible|readable|text reading|with the words|that reads|subtitles?|captions?)\b/iu;
const POST_VISUAL = /合成|遮罩|[摳抠]像|去背|[轉转]描|跟[蹤踪]特效|[後后][製制]特效|[疊叠]加(?:光|特效)|\b(?:composit(?:e|ing)|rotoscop\w*|vfx|chroma key|visual effects?|motion tracking)\b/iu;
const inEitherLanguage = (v, pattern) => ['zh', 'en'].some((l) => pattern.test(rawPick(v, l)));
// A room can be reused after a time cut. Look at the incoming edge, including
// changed physical facts. A reverse angle or a jump cut alone is not elapsed time.
const OMIT_INTERVAL=/(?:省[略去掉]|略[去過过掉]|跳[過过]|剪[去掉])[^，。；！？\n]{0,44}(?:[時时][間间段]|[過过]程|[一二兩两三四五六七八九十幾几數数\d]+(?:秒|分鐘|分钟|小時|小时|天|年))|\b(?:(?:skip|omit|elide)(?:s|ped|ted|d|ping|ting)? (?:the )?(?:time (?:it takes|spent|between)|(?:\w+ ){1,3}(?:seconds|minutes|hours|days|years))|temporal ellipsis)\b/iu;
function skipsTime(s) {
  const handovers=Array.isArray(s.physical_continuity)?s.physical_continuity.flatMap(r=>Object.values(r?.changes_at_cut??{})):[];
  const notes=[s.action,s.continuity,s.transition,s.source,s.post,...handovers,...videoBeats(s).map(beat=>beat?.text)];
  return notes.some(v=>['zh','en'].some(lang=>{
    const txt=rawPick(v,lang)
      .replace(/(?:並非|并非|[沒没]有|未曾|不(?:曾|是|要|可|[應应]|用)?|[無无]需?|未|勿|[別别]|禁止)(?:任何)?(?:時間跳躍|时间跳跃|[閃闪]回|跳[時时]|省[略去掉]|略[去過过掉]|跳[過过]|剪[去掉])|\b(?:no|without|never|do not|does not) (?:a )?(?:time (?:jump|skip)|flashback|skip(?:ping)?|omitting)\b/giu,'');
    return TIME_BREAK.test(txt)||OMIT_INTERVAL.test(txt);
  }));
}
function reviewCut(a,b) {
  if(inEitherLanguage(b.transition,/跳接|\bjump[ -]?cut\b/iu)) return '跳接先核對有沒有省時及狀態突變';
  const x=beatOf(a),y=beatOf(b);
  if(x?.p&&y?.p&&String(x.p.source_scene??x.pid)!==String(y.p.source_scene??y.pid))
    return '同地跨場次，先核對時間與可見狀態是否連續';
  return '';
}
// Erase only the negated operation. A later positive requirement still counts.
const readableVisual = (v) => ['zh', 'en'].some((l) => READABLE.test(rawPick(v, l)
  .replace(/(?:不要|不用|不需|不加|[沒没]有|[無无]|不[顯显]示)(?:任何|[額额]外|的)?(?:字幕|花字|可[讀读]文字|[畫画]面文字)|\b(?:no|without) (?:any )?(?:subtitles?|captions?|readable (?:text|letters?))\b/giu, '')));
// Only the post field may describe a subtitle track. Mask an explicit
// timing instruction, never a screen, a projection or a second visual brief.
function readablePost(shot) {
  const note = shot.post;
  if (!shot.line?.text) return readableVisual(note);
  return ['zh','en'].some(l=>{
    const text = rawPick(note,l);
    // A phone may be making a sound. A caption attached to its screen is a visual effect.
    if (/(?:[畫画]面|屏|螢幕|[電电][視视]|投影|[顯显]示器|招牌|字幕[機机]|[貼贴][字圖图在到]|[疊叠]加|燒錄|烧录)|\b(?:screen|monitor|projection|display|burn(?:ed)?[ -]?in)\b/iu.test(text) ||
        text.split(/[，。；、,\n]/u).some(s=>/手[機机]/u.test(s)&&/字幕/u.test(s))) return readableVisual(text);
    // A split operation must describe the caption itself. Do not parse the
    // number of a prop's movements or sound effects as subtitle boundaries.
    if (!shot.line.subtitle_breaks?.length) {
      const track=/(?:外[掛挂置]|[獨独]立|[側侧][車车])字幕|\b(?:external|sidecar) (?:subtitles?|captions?)\b/giu;
      if (!text.match(track)) return readableVisual(text);
      if (/(?:分[一二兩两三四五六七八九十\d]+\s*[次段句]|[後后]半句)[^，。；、,\n]{0,10}(?:字幕|[亮出揭顯显]字|[顯显]示)|字幕[^，。；、,\n]{0,10}分[二兩两三四五六七八九十\d]+\s*[次段句]|split (?:into|the) /iu.test(text))
        return readableVisual(text);
      return readableVisual(text.replace(track,'').replace(/(?:不能提前|不得提前|不要提前|[別别]提前|先[別别])出字幕/gu,''));
    }
    return readableVisual(text
      .replace(/(?:分[一二兩两三四五六七八九十\d]+次亮字幕|字幕[隨随][聲声]收掉)(?=[，。；、,\s]|$)/gu,'')
      .replace(/(?:外[掛挂置]|[獨独]立|[側侧][車车])(?:分句)?字幕|(?:不能提前|不得提前|[0-9.]+秒[後后才])出字幕|\b(?:external|sidecar) (?:subtitles?|captions?)\b/giu,''));
  });
}
// Post notes may specify a tracked plate independently of the blank source image.
function postRequiresShot(value) {
  return ['zh','en'].some(l => {
    const note=rawPick(value,l);
    const positive=note.replace(/(?:不做|不需(?:要)?|[無无]需|不用|禁止)(?:[畫画]面|[視视][覺觉]|特效)?合成/gu,'')
      .replace(/(?:[聲声](?:音|[響响])?|[響响]|音效|[雙双]碰|[擬拟]音|音[軌轨]|[聽听][覺觉]上)[，、 ]{0,2}合成(?=一次|一[聲声]|一[個个]|一[段組组]|一回)/gu,'');
    return POST_VISUAL.test(positive) || /(?:[貼贴]字|模板.{0,4}[貼贴][“「『"]|[貼贴][屏圖图]|[屏頁页][角幕頂顶][^。\n]{0,36}[貼贴][“「『"]|[“「『"][^”」』"\n]{1,48}[”」』"][^。\n]{0,12}[貼贴](?:在|到|入)?(?:[頁页][頂顶]|[對对][話话]|[氣气]泡|[畫画]面|屏|消息))/u.test(note);
  });
}

function collectMergeReferences(members, groupReferences) {
  const refs = new Map();
  function addReference(r, s) {
    let asset = r.keyframe ? keyframeLabel(s, r.keyframe) : typeof r.asset === 'string' ? r.asset.trim() : '';
    let file = r.keyframe ? namedKeyframes(s).find(f => f.id === r.keyframe)?.file : r.file;
    if (!asset && (typeof file !== 'string' || !file.trim())) return;
    // 同一幀的中英文名稱與同一個定稿檔只上傳一次。保留實際幀圖任務，讓執行器檢查其相依。
    const src = r.keyframe ? null : shotNamed(asset, null);
    const frame = src && namedKeyframes(src).find(f => keyframeLabel(src, f.id) === asset);
    if (frame) file = frame.file;
    else if (src && /最後一幀|last frame/i.test(asset)) asset = src.id + ' 的最後一幀';
    else if (src && /首幀|first frame/i.test(asset)) {
      asset = src.id + ' 的首幀圖';
      file = src.video_inputs?.first?.file;
    } else if (src && /尾幀|tail frame/i.test(asset)) {
      asset = src.id + ' 的尾幀圖';
      file = src.video_inputs?.last?.file;
    } else if (/^(face|expr):/.test(r.refKey || '')) {
      asset = r.refKey.split(':')[1] + (r.refKey.startsWith('face:') ? ' 頭像' : ' 表情組圖');
    }
    const identity = typeof file === 'string' && file.trim() ? 'file:' + path.normalize(file.trim()) : 'asset:' + asset;
    const source = asset ? { asset } : { file: file.trim() };
    if (!refs.has(identity)) refs.set(identity, { source, roles: [] });
    const entry = refs.get(identity);
    if ((src || r.keyframe) && !entry.source.asset) {
      const { name } = entry.source;
      entry.source = { ...source, ...(name ? { name } : {}) };
    }
    if (!entry.source.name && r.name) entry.source.name = r.name;
    entry.roles.push({ id: s?.id, use: mergeText(r.use) ? r.use :
      Object.fromEntries(langs.map((l) => [l, defaultVideoReferenceUse(asset || file, l)])), ignore: r.ignore,
      subjects: s ? referenceSubjects(r) : [] });
  }
  const referenceMembers = members.filter(s => videoKind(s) === 't2v' && generatesVideo(s) && !textOnly(s));
  const cameraCrops = members.map(s => [s, cameraCropReference(s)]).filter(([, crop]) => crop);
  if (groupReferences && !referenceMembers.length && !cameraCrops.length) return groupReferences;
  for (const r of groupReferences || []) addReference(r);
  for (const s of groupReferences ? referenceMembers : members) {
    const v = s.video_inputs;
    const source = v ? [
      ...[['first', '首幀圖'], ['last', '尾幀圖']].filter(([key]) => isObj(v[key]))
        .map(([key, label]) => ({ ...v[key], asset: s.id + ' 的' + label })),
      ...videoReferences(s),
    ] : [...videoRefsFor(s).map((r) => ({ asset: r.label, refKey: r.key, ...videoGuideRole(s,r) })), ...videoReferences(s)];
    for (const r of source) addReference(r, s);
  }
  for (const [shot, crop] of cameraCrops) {
    const entry = refs.get('asset:' + crop.asset);
    if (!entry?.roles.some(role => role.id === shot.id)) addReference(crop, shot);
  }
  return [...refs.values()].map(({ source, roles }) => {
    const roleText = (field, l) => {
      const text = r => strip(pick(r[field], l));
      const entries = roles.filter(text);
      const shared = new Set(entries.filter(r => !r.id).map(text));
      const values = new Set(entries.map(text));
      const sameForAll = values.size === 1 && entries.length === roles.length &&
        (!referenceMembers.length || new Set(entries.map(r => r.id)).size === members.length);
      if (sameForAll) return [...values][0];
      return [...new Set([...shared, ...entries
        .filter(r => r.id && !shared.has(text(r)))
        .map(r => r.id + ' ' + text(r))])].join(T[l].sep);
    };
    const use = Object.fromEntries(langs.map((l) => [l, roleText('use', l)]));
    const ignore = Object.fromEntries(langs.map((l) => [l, roleText('ignore', l)]));
    const subjects = [...new Set(roles.flatMap(role => role.subjects))];
    return { ...source, use, ...(Object.values(ignore).some(Boolean) ? { ignore } : {}), roles, subjects };
  });
}

function defaultVideoReferenceUse(asset, l) {
  const id = asset.split(/\s/)[0];
  const hit = chars.get(id);
  if (hit) return joinC([tagOf(hit.c, hit.v, l), l === 'zh' ? '臉部特徵與造型' : 'facial identity and costume'], l);
  if (/機位|場景/.test(asset)) return l === 'zh' ? id + ' 的空間結構與材質' : 'layout and materials of ' + id;
  if (defOf(id)) return joinC([pick(defOf(id).desc, l), l === 'zh' ? '形狀與材質' : 'shape and material'], l);
  return l === 'zh' ? asset + ' 的可見細節' : 'the visible detail of ' + id;
}

function mergeWording(text) {
  // 資料裡可能在 motion、frame 或工具後綴手寫「一鏡到底」。只刪運鏡指令，原聲台詞原封保留。
  const oneShot = /(?:全程|全段|整段|保持|維持|維持為|以)?(?:單一|單個|单一|单个)?(?:不間斷的?|不中斷的?)?[連连][續续][鏡镜][頭头]|一[鏡镜]到底|(?:全程|全段|整段|中間|中间|中途)?(?:不要|不准|不|無|无)(?:切換[鏡镜][頭头]|切换镜头|切[鏡镜]|剪接點)|\b(?:(?:in|as) )?(?:(?:a |one )?single (?:continuous |unbroken |uninterrupted )?(?:shot|take)|(?:a |one )?(?:continuous|unbroken|uninterrupted) (?:shot|take)|(?:with )?no (?:scene |camera )?cuts?|without (?:any )?(?:scene |camera )?cuts?|do not cut (?:away|between shots))\b/giu;
  return text.split(/(“[^”]*”|"[^"]*")/u).map((part, i) => i % 2 ? part : part.replace(oneShot, '')
    .replace(/([，,。.；;])[ \t]*[，,。.；;]+/gu, '$1').replace(/^[ \t]*[，,。.；;]+[ \t]*/gu, '')).join('').trim();
}
function mergeSuffix(group, l) {
  // 僅移除禁止切鏡的子句，保留同一個 suffix 的畫幅、時長及其他使用者指示。
  const text = pick(VIDEO_SUFFIX, l).replace(/\{ar\}/g, AR_PARAM).replace(/\{dur\}/g, String(group.generatedDuration));
  const at = text.search(/(^|\s)--[A-Za-z]/);
  const wording = at < 0 ? text : text.slice(0, at);
  return { text: mergeWording(wording), param: at < 0 ? '' : text.slice(at).trim()
    .replace(/(?:^|\s)--(?:no-cuts?|single-shot|continuous-shot|multi-shot\s+(?:false|off))(?=\s|$)/gi, '').trim() };
}

function mergeEnvironmentDefaults(environment, scene, l, allowOverrides) {
  const defaults = new Map();
  const sceneKeys = { light: 'light', palette: 'palette', room: 'ambient_sound' };
  for (const key of Object.keys(environment[0])) {
    const values = environment.map(entry => entry[key]);
    if (values.every(value => value === values[0])) {
      if (values[0]) defaults.set(key, values[0]);
      continue;
    }
    if (!allowOverrides || !Object.hasOwn(sceneKeys, key)) continue;
    // Only share a base for properties that can be overridden with an explicit local instruction.
    const sceneDefault = pick(scene[sceneKeys[key]], l);
    if (sceneDefault && values.includes(sceneDefault)) {
      defaults.set(key, sceneDefault);
      continue;
    }
    const counts = new Map();
    for (const value of values) if (value) counts.set(value, (counts.get(value) || 0) + 1);
    const repeated = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (repeated?.[1] > 1) defaults.set(key, repeated[0]);
  }
  return defaults;
}

function mergeEnvironmentLine(key, value, l, overrides = false) {
  if (key === 'room') {
    if (!value) return overrides ? T[l].sound(l === 'zh' ? '本鏡無環境底聲' : 'no room tone in this shot') : '';
    const instruction = l === 'zh' ? '本鏡環境底聲改為' : 'room tone for this shot changes to ';
    return T[l].sound(overrides ? instruction + value : value);
  }
  if (key === 'palette' && overrides && !value) {
    return l === 'zh' ? '本鏡色彩依入畫局部的材質與光線' : 'take this shot’s colours from the visible materials and light';
  }
  if (!value || !overrides) return value;
  const label = l === 'zh' ? { light: '本鏡光線改為', palette: '本鏡色彩改為' } :
    { light: 'lighting for this shot changes to ', palette: 'palette for this shot changes to ' };
  return (label[key] || '') + value;
}

function mergedCastIdentities(members, references, l) {
  const byId = new Map();
  const byTag = new Map();
  for (const shot of members) {
    for (const entry of shot.cast || []) {
      const hit = chars.get(entry.char);
      if (!hit) continue;
      const { c, v } = hit;
      const tag = tagOf(c, v, l);
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (!byTag.has(key)) byTag.set(key, new Set());
      byTag.get(key).add(v.id);
      if (entry.partial || textOnly(shot)) continue;
      if (!byId.has(v.id)) byId.set(v.id, { c, v, tag, views: [] });
      byId.get(v.id).views.push({ shot, entry });
    }
  }
  const boundSheets = new Set(references.map(ref => ref.asset).filter(Boolean));
  const boundSubjects = new Set(references.flatMap(referenceSubjects));
  const identities = new Map();
  for (const { c, v, tag, views } of byId.values()) {
    if (views.length < 2 || byTag.get(tag.toLowerCase()).size > 1) continue;
    const [first] = views;
    const firstDescription = subject(first.entry, first.shot, l, false);
    const repeatsIdentically = views.length === members.length &&
      views.every(({ shot, entry }) => subject(entry, shot, l, false) === firstDescription);
    // A supplied image can have any role. A short name points to a declared subject,
    // a character sheet in the task, or an identity already identical in every shot.
    if (!boundSubjects.has(v.id) && !repeatsIdentically && !boundSheets.has(v.id + ' 設定圖')) continue;
    const scale = views.some(({ shot, entry }) => showStature(shot) && bodyShown(entry, shot)) && statureOf(c, v, l);
    // 同一人全段都在較近的景別時，共用造型也只寫實際取到的範圍。
    const full = pick(v.outfit, l), top = pick(v.outfit_top, l);
    const outfits = views.map(({shot, entry})=>framedOutfit(v, entry, shot, l));
    const outfit = outfits.includes(full) ? full : outfits.find(x=>x!==top) || top;
    const description = joinC([lookOf(c, v, l), scale, outfit], l);
    if (description) identities.set(v.id, { tag, description });
  }
  return identities;
}

function mergedReferenceLine(reference, name, token, l, members, structured) {
  const subjects = referenceSubjectNote(reference, l);
  const full = () => videoAssetLine(name, joinC([pick(reference.use, l), subjects], l), pick(reference.ignore, l), l, token);
  if (!structured || !reference.roles?.some(role => role.id)) return full();
  const general = reference.roles.filter(role => !role.id);
  const local = reference.roles.filter(role => role.id);
  const buildScope = field => {
    const text = role => strip(pick(role[field], l));
    const shared = new Set(general.map(text).filter(Boolean));
    const value = text(local[0]);
    if (value && new Set(local.map(role => role.id)).size === members.length && local.every(role => text(role) === value)) shared.add(value);
    return { shared, local: role => shared.has(text(role)) ? '' : text(role) };
  };
  const use = buildScope('use');
  const ignore = buildScope('ignore');
  const scope = [...new Set(local.map(role => {
    const useHere = use.local(role);
    const ignoreHere = ignore.local(role);
    const details = joinC([useHere, ignoreHere && (l === 'zh' ? '忽略' : 'ignore ') + ignoreHere], l);
    return details ? '   ' + role.id + ' · ' + details : '';
  }).filter(Boolean))];
  if (!scope.length) return full();
  const sharedUse = joinC([...use.shared], l) || (l === 'zh' ? '下列各鏡用途' : 'the shot-specific uses below');
  return [videoAssetLine(name, joinC([sharedUse, subjects], l), joinC([...ignore.shared], l), l, token), ...scope].join('\n');
}

function mergedPrompt(group, l, template = false) {
  const { members, references, segments } = group;
  const cn = l === 'zh';
  const sc = scenes.get(members[0].scene) || {};
  const structuredGroup = members.some(shot => videoBeats(shot).length);
  const roles = references.map((r, i) => {
    const token = template ? `{{ref:${i + 1}}}` : VRM === '文字' ? '' : mediaToken(references, i, l);
    const source = videoAssetName((r.asset || path.win32.basename(r.file)).trim(), l);
    const name = joinC([...new Set([source, pick(r.name, l)])], l);
    return mergedReferenceLine(r, name, token, l, members, structuredGroup);
  });
  // 一致的環境寫在共用段。機位切換時只在各自的時間段寫實際看到的環境。
  const environment = members.map((s) => ({
    bg: bgOf(s, sc, l), light: pick(s.light, l) || pick(setupOf(s).light, l) || sceneLight(s, sc, l), palette: videoPaletteOf(s, sc, l),
    props: pick(s.props, l),
    extras: extrasOf(s, l), ambient: ambientOf(s, l),
    room: NATIVE_SOUND ? layered(s, 'ambient_sound', l) : '',
  }));
  const common = mergeEnvironmentDefaults(environment, sc, l, structuredGroup);
  const identities = mergedCastIdentities(members, references, l);
  const castGuide = [...identities.values()].map(({ tag, description }) => tag + (cn ? '為' : ' is ') + description);
  const suffix = mergeSuffix(group, l);
  const hardCut = cn ? '硬切' : 'Hard cut';
  const boundaries = members.slice(1).map((s) => {
    const transition = pick(s.transition, l).trim();
    if (transition && !DEFAULT_CUT.test(transition)) {
      return cn ? '轉場：' + transition : 'Transition: ' + transition;
    }
    if (!transition && s.link === '接續') return cn ? '延續前鏡畫面與動勢' : 'Continue the previous framing and movement';
    return hardCut;
  });
  const allHardCuts = boundaries.every((boundary) => boundary === hardCut);
  const shared = joinS([cn ? '生成 ' + group.generatedDuration + ' 秒影片，按下列順序拍攝同一場戲的 ' + members.length +
    ' 鏡，成片動作共 ' + group.duration + (allHardCuts ? ' 秒，僅在標示的切點硬切' : ' 秒，沿用各段標明的轉場或接續方式') :
    'Film ' + members.length + ' shots of the same scene in ' + group.generatedDuration + ' seconds, with ' + group.duration +
    ' seconds of action' + (allHardCuts ? ' and hard cuts only where marked' : '. Follow the transition or continuation marked at each boundary'),
  ...castGuide, pick(sc.time, l), ...[...common].map(([key, value]) => mergeEnvironmentLine(key, value, l)),
  pick(P.style_lock, l), cn ? '各鏡按其構圖入鏡，保持造型、視線軸、持物和運動方向連戲' :
    'Show only the cast specified in each framing. Maintain costume, eyelines, held props and screen direction across cuts',
  NATIVE_SFX && T[l].noVoice, NATIVE_SOUND && pick(AUDIO_SUFFIX, l), suffix.text], l);
  const lines = members.map((s, i) => {
    const crop = cameraCropReference(s);
    const index = crop ? references.findIndex(r => r.asset === crop.asset) : -1;
    const cameraToken = index < 0 ? '' : template ? `{{ref:${index + 1}}}` : VRM === '文字'
      ? pick(references[index].name, l) || videoAssetName(crop.asset, l) : mediaToken(references, index, l);
    const ownAngle = crop && (cropHeightConflict(s) || shotRefRole(s,crop.asset)?.inherit_framing===false);
    const cameraCue = cameraToken && (ownAngle
      ? cn ? '地標與光向參照 '+cameraToken+'，透視以本鏡機位為準' : 'Use '+cameraToken+' for landmarks and lighting only. Use the current camera height for perspective'
      : cn ? '本鏡背景與透視參照 ' + cameraToken : 'Use ' + cameraToken + ' for this shot’s background and perspective');
    const fit = { mp: mouthPlan(s), eyes: eyeChangers(s), gazes: eyeChangers(s, gazeChange) };
    const blocking = castInOrder(s).map((e) => {
      const h = chars.get(e.char);
      if (!h) return '';
      const identity = !textOnly(s) && identities.get(h.v.id)?.tag;
      return subject(e, s, l, true, null, fit, identity);
    });
    const surroundings = Object.entries(environment[i]).map(([key, value]) => {
      const muted = structuredGroup && key === 'room' && NATIVE_SOUND && !value &&
        (s.ambient_sound === false || setupOf(s).ambient_sound === false);
      if (muted) return mergeEnvironmentLine(key, '', l, true);
      if (common.get(key) === value) return '';
      return mergeEnvironmentLine(key, value, l, common.has(key));
    });
    const opening = [openingFraming(s, l), cameraCue, ...blocking, ...surroundings,
      physicalMoment(s, 'start', l, null, { startSources: ['motion'] }), ...fxLooks(s, l), ...fxLights(s, l)];
    const structured = videoBeats(s).length > 0;
    const camera = [(!structured || isStatic(s)) && T[l].cam(camTerm(s, l)), speedTerm(s, l)];
    const fx = fxMotions(s, l);
    const segment = segments[i];
    const { action, dialogue, audio } = videoPerformance(s, l, null, segment);
    const sound = [mouthNote(s, l), ...audio];
    const ending = videoEnding(s, l, videoEndProse(s, l));
    const body = structured ? videoParagraphs([[...opening, ...camera],
      ...action, fx, ...dialogue, [ending], sound], l).replaceAll('\n\n', '\n  ') :
      joinS([...opening, cueText(s.motion, l, null, segment), ...fx, ...dialogue.flat(), ...camera, ...sound, ending], l);
    const boundary = boundaries[i - 1];
    const cue = !boundary ? ' | ' : cn
      ? '｜' + boundary + (boundary === hardCut ? ' ' : '。')
      : ' | ' + boundary + '. ';
    return segment.start + '–' + segment.end + 's | ' + s.id + cue + body;
  });
  const tailSound = cn ? (structuredGroup ? '，延續最後一鏡的聲場，不再加台詞。' : '，延續環境聲，不再加台詞。') :
    (structuredGroup ? '. Continue the audio ambience of the last shot without further dialogue.' : '. Continue room tone without further dialogue.');
  if (group.generatedDuration > group.duration) lines.push(group.duration + '–' + group.generatedDuration + 's | ' +
    (cn ? '收尾時若已停下便保留姿勢，若仍在動便延續原動勢；不另切鏡或開始新事件' +
      (NATIVE_SOUND ? tailSound : '。') :
      'Keep a settled pose or carry the existing movement through the edit handle, without starting another event or shot' +
      (NATIVE_SOUND ? tailSound : '.')));
  const prompt = [videoAssetBlock(roles, l), mergeWording([shared, ...lines].join('\n'))].join('\n\n');
  if (!template) checkLimit(group.id, 'video', prompt, l);
  return withSuffix(prompt, suffix.param);
}

function buildMergeGroups(entries = ep?.merges) {
  if (entries === undefined) return [];
  if (!Array.isArray(entries)) {
    err('merges', 'merges 要填合併組清單 [{id, from, to, why}]');
    return [];
  }
  const groups = [], ids = new Set(), occupied = new Set();
  for (const [i, g] of entries.entries()) {
    const where = 'merges[' + i + ']';
    if (!isObj(g)) { err(where, '每個合併組要填物件 {id, from, to, why}'); continue; }
    const startIssues = issues.length;
    checkKeys(where, g, ['id', 'from', 'to', 'why', 'references', 'tail_seconds'], 'merge');
    if (g.tail_seconds !== undefined && (!Number.isFinite(g.tail_seconds) || g.tail_seconds < 0)) {
      err(where, 'tail_seconds 需為非負的秒數，成片及切點不含這段剪輯餘量');
      continue;
    }
    if (typeof g.id !== 'string' || !/^[\w-]+$/.test(g.id) || ids.has(g.id) || shots.some((s) => s.id === g.id)) {
      err(where, '合併組 id 請用唯一的英數、底線或連字號，不能和鏡號重複');
    }
    ids.add(g.id);
    if (!mergeText(g.why)) err(where, 'why 需說明這組鏡頭適合一次生成的連戲理由');
    const first = shots.findIndex((s) => s.id && s.id === g.from), last = shots.findIndex((s) => s.id && s.id === g.to);
    if (first < 0 || last <= first) {
      err(where, 'from、to 必須指向本集不同的既有鏡號，按分鏡順序選至少兩個相鄰鏡頭');
      continue;
    }
    const members = shots.slice(first, last + 1);
    if (members.some((s) => occupied.has(s.id))) err(where, '合併組範圍重疊；同一鏡只能屬於一組');
    for (const s of members) occupied.add(s.id);
    if (typeof P.video_tool !== 'string' || !P.video_tool.trim() || (TL.multi_shot_reference !== true && !PLAN_MERGES)) {
      err(where, '請指定 video_tool 並確認能以文字＋參考圖生成多鏡頭，再設定 tool_limits.multi_shot_reference=true；一般首尾幀模式不支援此組。只限離線試排時可填 "plan"，另列假設圖數和時長');
    }
    if (PLAN_MERGES && !(Number.isSafeInteger(VIDEO_REF_MAX) && VIDEO_REF_MAX>0)) err(where,'多鏡試排要明列正整數的參考圖預算。');
    if (members.some((s) => s.scene !== members[0].scene)) err(where, '合併生成不能跨場景；請在換場處拆組');
    for (const [j, s] of members.entries()) {
      if (s.separate_generation) err(where, s.id+' 已指定單獨製作：'+s.separate_generation);
      if (j && skipsTime(s)) {
        err(where, s.id + ' 有時間跳躍或回憶；請在此處拆組');
      }
      if (reusesLast(s)) {
        err(where, s.id + ' 須從前鏡的實際末幀接續，普通參考圖無法鎖定首格。請保留此鏡獨立生成。');
      }
      const visual = [s.frame, ...motionTextValues(s), s.action, s.props, s.end, s.bg];
      if (isStill(s) || reuseClip(s) || speedOf(s)?.post || fxIn(s).some(({ d }) => isPost(d) || d.make === '生成加後製') ||
        postRequiresShot(s.post) || readablePost(s) || visual.some(readableVisual)) {
        err(where, s.id + ' 含靜幀、回用、後製特效／變速或需讀清的畫面文字，請保留逐鏡製作');
      }
    }
    let elapsed = 0, duration = 0;
    const segments = members.map((s) => {
      const start = duration;
      elapsed += Number(s.duration);
      duration = roundVideoSeconds(elapsed);
      return { id: s.id, start, end: duration };
    });
    const required = roundVideoSeconds(elapsed + (g.tail_seconds ?? 0));
    const generatedDuration = validMergeClips && fittingClip(required, mergeRange, orderedMergeLengths);
    if (!Number.isFinite(duration) || duration <= 0 || !generatedDuration) {
      err(where, '合併成片 ' + duration + ' 秒' + (g.tail_seconds ? ' 加尾部餘量 '+g.tail_seconds+' 秒' : '') + '，沒有可容納的 ' + (customMergeClips ? 'merge_clip_range／merge_clip_lengths' : 'clip_range／clip_lengths') + '；確認選定模式的秒數或縮短此組');
    }
    if (!Number.isInteger(VIDEO_REF_MAX) || VIDEO_REF_MAX < 1) err(where, '請填選定影片工具的正整數 ' + VIDEO_REF_FIELD + '，才能核對整組掛圖上限');
    if (g.references !== undefined && (!Array.isArray(g.references) || !g.references.length || g.references.some((r) => !isObj(r) ||
      [r.asset, r.file].filter((x) => typeof x === 'string' && x.trim()).length !== 1 || (r.asset != null && r.file != null) ||
      (r.file != null && !mediaOf(r)) ||
      !mergeText(r.use) || (r.ignore !== undefined && !mergeText(r.ignore)) ||
      (r.name !== undefined && !mergeText(r.name))))) {
      err(where, `references 至少一張圖，每項只選 asset 或素材檔 file（${MEDIA_FILES}），必填 use，可填 name 和 ignore 說明用途`);
      continue;
    }
    const references = collectMergeReferences(members, g.references);
    if (!references.some((r) => mediaOf(r) === 'image')) {
      err(where, 'references 至少一張圖（資產或定稿圖檔）；只掛影片或聲音時，工具看不到每一鏡的構圖');
      continue;
    }
    for (const [refIndex, ref] of references.entries()) {
      for (const field of ['name', 'use', 'ignore']) {
        if (ref[field]) checkFrag(where + '.references[' + refIndex + '].' + field, ref[field], field === 'use');
      }
    }
    const labels = references.map((r) => (r.asset || r.file).trim());
    if (new Set(labels).size !== labels.length) err(where, 'references 同一張參考圖只掛一次，請合併它的用途');
    for (const o of mediaOverLimit(references)) {
      if (o.kind === 'image' && !(VIDEO_REF_MAX > 0)) continue; // 沒填上限已在上面報過
      err(where, o.kind === 'image' ? '整組參考圖 ' + o.n + ' 張超過 ' + o.field + ' ' + o.max + '，請挑選必要參考或拆組'
        : `整組參考${MEDIA_NAME[o.kind]} ${o.n} 段超過 ${o.field} ${o.max}，請挑選必要參考或拆組`);
    }
    if (members.length > 4) warn(where, '合併超過 4 鏡，驗收時逐段核對切點、台詞與連戲');
    if (issues.slice(startIssues).some((issue) => issue.level === '錯誤')) continue;
    const group = { id: g.id, from: g.from, to: g.to, why: g.why, members, segments, references, duration, generatedDuration };
    group.prompts = Object.fromEntries(langs.map((l) => [l, mergedPrompt(group, l)]));
    group.negativePrompts = NO_NEGATIVE ? {} : Object.fromEntries(langs.map(l => {
      const exclusions = members.map(s => pick(s.negative, l));
      const local = exclusions.every(x => x === exclusions[0]) ? [exclusions[0]] :
        exclusions.map((x, i) => x && segments[i].start + '–' + segments[i].end + 's ' + x);
      return [l, joinC([...new Set([pick(P.negative_global, l), pick(P.negative_video, l), ...local])], l)];
    }));
    if (Object.values(group.prompts).some((s) => /\{\{ref:/i.test(s))) {
      err(where, '提示詞中 {{ref:…}} 保留給執行器綁定參考圖，請移除自行填寫的佔位詞');
      continue;
    }
    groups.push(group);
  }
  return groups;
}
const mergeGroups = buildMergeGroups();

// 只比對能逐字拼回同一句的引語。句末動作、句外聲響和字幕時間都不是續聲。
function readingPauses(s) {
  const screens=ep?.director_supervision?.screen;
  const sound=Array.isArray(screens) && screens.find(v=>v?.shot===s.id)?.sound;
  if(typeof sound!=='string') return;
  const clips=[...sound.matchAll(/“([^”]+)”|「([^」]+)」|"([^"]+)"/gu)];
  const words=clips.map(m=>m[1]??m[2]??m[3]);
  if(words.length<2 || words.join('')!==spokenText(s.line)) return;
  const cues=lineCues(s),parts=cues.length?splitDialogue(s.line).parts:[];
  const known=new Set();
  let end=0;
  for(const [i,p] of (parts??[]).entries()){
    end+=p.text.length;
    if(cues[i] && Number.isFinite(resumeInfo(cues[i]).at)) known.add(end);
  }
  const after=[];
  let at=0;
  for(let i=0;i<clips.length-1;i++){
    at+=words[i].length;
    const gap=sound.slice(clips[i].index+clips[i][0].length,clips[i+1].index);
    if(!known.has(at) && /(?:[停頓顿]了[停頓顿]|[停歇等隔空斷断頓顿]了?(?:片刻|[一半](?:小)?(?:下|會|会|拍|口|秒|晌))|[一又]停[。；，]|停[頓顿口]|[換换]了?一?(?:小)?口?[氣气]|\b(?:pauses?|paused|takes? a breath)\b)/iu.test(gap))
      after.push(words[i]);
  }
  if(after.length) return {sound,after};
}

// 只找角色標記本身支持的候選。站位是首幀的粗略區域，不據此推測誰在看誰。
function gazeChoices(s,actor,gaze,l) {
  if (s.cast.length<3) return [];
  const match=gaze.match(/(?<!最)([左右])(?:[邊边側侧方]|[手][側侧])?(?:的)?(?:那[位個个])?([\p{Script=Han}]{1,8})[。，、；！]?$/u);
  if (!match) return [];
  const [,side,role]=match;
  const rank=pos=>{
    const edge=pos.match(/(?:[畫画]面?|^)(最)?([左右])/u);
    if (edge) return (edge[2]==='右'?1:-1)*(edge[1]?2:1);
    if (/中(?:部|[間间央])|正中|[畫画]中/u.test(pos)) return 0;
  };
  const origin=rank(rawPick(actor.pos,l)),candidates=new Map();
  for (const target of s.cast) {
    const h=chars.get(target.char);
    if (!h || h.c.id===chars.get(actor.char)?.c.id) continue;
    const tag=tagOf(h.c,h.v,l),pos=rawPick(target.pos,l);
    if (!tag || !tag.endsWith(role)) continue;
    const at=rank(pos);
    if (at!==undefined && origin!==undefined && (side==='右'?at<origin:at>origin)) continue;
    candidates.set(h.c.id,{char:target.char,pos});
  }
  return [...candidates.values()];
}

// 只讀明列的鏡內接觸時點。無主體、換拍、多組時碼與故意中斷留給走戲。
function alternatingContacts(s,prev,raw,note) {
  const schedule=shot=>{
    if (!shot || shot.cast.length!==1) return;
    const text=raw(shot.post);
    if (!text || /全片|全[場场]|累[計计]|[組组][內内]|中途|其[間间]/u.test(text)) return;
    const times=[...text.matchAll(/((?:\d+(?:\.\d+)?\s*[、，,]\s*)+\d+(?:\.\d+)?)\s*秒/gu)];
    if (times.length!==1) return;
    // 前一句的時點已落完，後一句才等候漏拍時，仍核對剛才的左右。
    const phrase=text.slice(0,times[0].index)+text.slice(times[0].index).split(/[。；;]/u,1)[0];
    if (/跳拍|[換换][手腳脚拍]|[漏空停休錯错]拍|重[起來来]|同[時时]/u.test(phrase)) return;
    const at=times[0][1].split(/[、，,]/u).map(Number);
    if (at.some((v,i)=>v>=shot.duration || i && v<=at[i-1])) return;
    const side=phrase.match(/([左右])(?:手|[腳脚]|掌|足)?起[，, ]*(?:交替|[輪轮](?:流|走|替))/u)?.[1];
    return {text,at,side,phrase};
  };
  const current=schedule(s);
  if (!current) return;
  let {side}=current, prior;
  const flip=side=>side==='左'?'右':'左';
  if (!side && /接[著着續续]?[上前]一?[鏡镜]的?(?:步速|步伐|拍[點点]|[節节]拍|[節节]奏)/u.test(current.phrase)) {
    const last=schedule(prev);
    if (!last?.side || s.scene!==prev.scene || s.cast[0].char!==prev.cast[0].char) return;
    prior=prev.id;
    side=last.at.length%2?flip(last.side):last.side;
  }
  if (!side) return;
  for (const b of videoBeats(s)) {
    const i=current.at.indexOf(b.at);
    if (i<0) continue;
    const text=raw(b.text),first=text.split(/[，,。；;]/u,1)[0];
    const contact=first.match(/(?<![左右])([左右])(?:手|掌|拳|[腳脚]|足|[黑白紅红藍蓝]?鞋|靴)(?:跟|底|心|尖)?(?:先|再|又|重重|輕輕|轻轻|[輕轻重]|慢慢)?(?:[擊击敲拍叩踏]|落|踩|[壓压][實实])/u);
    if (!contact || /不|未|[沒没]|[無无]|避免|差[點点]|才要|準備|准备/u.test(first)) continue;
    const expected=i%2?flip(side):side;
    if (expected!==contact[1])
      note('cadence','video_beats',text,{prior,at:b.at,expected,observed:contact[1],post:current.text,...(prior?{priorPost:raw(prev.post)}:{})});
  }
}

// 若左右都在動，單獨的一聲是否有對應動作？只提問，不要求每個環境音都指定一側。
function reviewImpactSides(s,raw,note) {
  const beats=videoBeats(s);
  if (beats.length<2) return;
  for (const [field,content] of [['post',s.post],['sound',NATIVE_SOUND && s.sound]]) {
    const text=raw(content);
    if (!text) continue;
    for (const [limb,impact] of [
      [/[左右](?:手(?![機机錶表])|掌|腕|拳)/gu, /(?:手掌|掌心|拳頭|拳头)(?:重|輕|轻)?(?:拍|敲|撞|砸|捶)[^。，；]{0,6}一[聲声下記记]/u],
      [/[左右](?:[黑白紅红藍蓝皮布]?[靴鞋]|[腳脚]|足)/gu, /(?:鞋|靴|[腳脚]跟)(?:底|跟)?(?:重落|落地|踏下|踩下|撞|敲)[^。，；]{0,6}一[聲声下記记重]/u],
    ]) {
      const uncertain=text.split(/[。，,；;]/u).find(part=>impact.test(part) &&
        !/[左右兩两雙双齊齐]|同[時时]|[沒没]有|不[要許许]|[無无]聲/u.test(part));
      if (!uncertain) continue;
      const cues=[],sides=new Set();
      for (const b of beats) {
        const motion=raw(b.text),parts=motion.match(limb);
        if (!parts) continue;
        cues.push({at:b.at,text:motion});
        for (const part of parts) sides.add(part[0]);
      }
      if (sides.size===2) {
        // 卡字動作有自己的時點，不能併進 video_beats 或只看落幅就判定缺少接觸。
        const marks=lineCues(s).flatMap(cue=>[cue.action,cue.dub_action]
          .map(raw).filter(m=>m && m.match(limb)).map(m=>({after:cue.after,text:m})));
        note('impactSide',field,text,{cues,lineCues:marks});
      }
    }
  }
}

function needsDub(s) {
  return !!s.line?.text && !(NATIVE_AUDIO && generatesVideo(s) &&
    (onScreenSpeaker(s) || (s.line.type!=='對白' && s.line.native_audio)));
}

// 只找聲音條件回指別鏡的字句。沿用一段實際底軌、相接的切點和美術延續有各自的用途。
function reviewVoiceContext(s,raw,note) {
  const line=s.line;
  if (!needsDub(s)) return;
  const pointer=/(?:沿用|[參参]照|照|按|同|跟|比照|依)[ \t]*(?:[前上](?:一|個|个)?[鏡镜句段]|[剛刚]才|先前|第[零一二三四五六七八九十百兩两\d]+[鏡镜句段]|EP\d+-\d+)|\b(?:same as|as in|match(?:es)?|like)\s+(?:the\s+)?(?:(?:previous|prior|last)\s+(?:shot|line|clip)|shot\s*\d+|EP\d+-\d+)\b/iu;
  const comparison=/(?:和|[與与])[ \t]*(?:先前|[剛刚]才|[上前]一?次|[上前]一[句段鏡镜])[^。，,;；\n]{0,16}(?:一[樣样]|相同|一致|相等)|\bas before\b/iu;
  const voice=/(?:[聲声][位源道像場场線线量調调色腔壓压]|音[量高色調调質质]|[響响]度|[語语][速氣气調调]|口吻|重音|遠近|远近|方位|距離|距离|混響|混响|\b(?:voice|level|gain|pitch|volume|pan(?:ning)?|tone|distance|reverb|stress|delivery)\b)/iu;
  const check=(field,v)=>{
    const text=raw(v);
    if (text && text.split(/[。；;!！?？\n]|(?<!\d)\.\s+/u).some(part=>
        (pointer.test(part)||comparison.test(part)) && (field==='line.tone'||voice.test(part))))
      note('voiceContext',field,text,{speech:spokenText(line)});
  };
  check('line.tone',line.tone);
  check('post',s.post);
}

// 這些是交接時值得並讀的原句，不能據此改寫表演、推算開口、裁掉人物或認定穿幫。
// 同時核對逐鏡的退路，所以編過組的鏡頭也要讀。
function handoffReview(s,index) {
  const rows=[], beats=videoBeats(s), cues=lineCues(s), line=s.line;
  const add=(kind,field,evidence,extra={})=>rows.push({shot:s.id,kind,field,evidence,...extra});
  if(line?.text && !line.subtitle_breaks?.length && /(?:[。！？!?]|…{2,}|\.\s+)\s*[「“"']?[\p{L}\p{N}]/u.test(spokenText(line)))
    add('speech','line.text',spokenText(line));
  if(!generatesVideo(s)) return rows;
  const native=NATIVE_AUDIO && onScreenSpeaker(s);
  const pauses=native && readingPauses(s);
  if(pauses) add('resume','screen.sound',pauses.sound,{after:pauses.after,breaks:line.subtitle_breaks??[]});
  const present=new Set(s.cast.map(e=>chars.get(e.char)?.c.id));
  const last=beats.reduce((prev,b)=>Number.isFinite(b.at)?b:prev,undefined);
  const seconds=last?roundVideoSeconds(s.duration-last.at):null;
  const facts=(physicalByShot.get(s)??[]).filter(r=>r.visible.end.length)
    .map(r=>({subject:r.subject,keys:r.visible.end}));
  for(const {e,d} of fxIn(s)) if(isPost(d))
    add('effect','fx',d.name||d.id,{id:d.id,position:e.pos});
  for(const l of langs) {
    const raw=v=>rawPick(v,l), motion=beats.length?beats.map(b=>raw(b.text)).join('\n'):raw(s.motion);
    const note=(kind,field,evidence,extra)=>add(kind,field,evidence,{language:l,...extra});
    alternatingContacts(s,shots[index-1],raw,note);
    reviewImpactSides(s,raw,note);
    reviewVoiceContext(s,raw,note);
    for(const ref of videoReferenceEntries(s)){
      const use=raw(ref.use);
      if(!footwear.test(use)) continue;
      const person=s.cast.find(e=>ref.asset===e.char+' 設定圖');
      if(person && feetOutside(s,person)) note('refCrop','references.use',use,{asset:ref.asset,from:person.char});
    }
    for(const actor of s.cast){
      const gaze=raw(actor.gaze);
      if(!gaze || /(?:[畫画框鏡镜場场]外|[畫画]面[之以]?外|出[框畫画]|\boff[- ]?(?:screen|camera|frame)|out of (?:the )?frame\b)/iu.test(gaze)) continue;
      const candidates=gazeChoices(s,actor,gaze,l);
      if(candidates.length>1) note('gazeChoice','cast.gaze',gaze,{from:actor.char,candidates});
      for(const target of bible.characters??[]){
        const name=target.name;
        if(!name || name.length<2 || present.has(target.id) || !gaze.includes(name)) continue;
        if(/^[a-z]+$/iu.test(name) && !gaze.split(/[^a-z]+/iu).includes(name)) continue;
        note('gaze','cast.gaze',gaze,{from:actor.char,target:target.id});
      }
    }
    for (const key of ['video_suffix','style_lock']) {
      const text=raw(P[key]);
      if (!text) continue;
      const named=[...fxDefs.values()].some(d=>isPost(d) && raw(d.name).length>=2 && text.includes(raw(d.name)));
      if (named || /[後后]製|后制|合成效果|\b(?:post-production|composited? in post)\b/iu.test(text))
        note('shared','project.'+key,text);
    }
    if (facts.length && /(?:(?<!未|沒|没|不)被[^。；，\n]{0,12}[遮擋挡]|(?<!未|沒|没|不)[遮擋挡]住|消失|(?:全部|完全|都)出[畫画框]|\b(?:occluded|hidden|out of frame)\b)/iu.test(raw(s.end)))
      note('visibility','end',raw(s.end),{facts});
    if (beats.length && !isStatic(s) && !/(?:[鏡镜][頭头]|[機机]位|[攝摄]影[機机]|[運运][鏡镜]|跟拍|[搖摇]向|[推拉]近|拉[遠远]|[左右上下][搖摇移]|移焦|焦[點点][^。，\n]{0,12}移|[變变]焦|\b(?:camera|pan|dolly|tracks?|zoom|tilt|rack focus)\b)/iu.test(motion))
      note('camera','camera',raw(s.camera),{opening:raw(beats[0].text)});
    if (/(?:等|盼)(?:著|着)?[他她對对].{0,6}(?:[說说](?!完)|回答|答[應应])|\bwaits? for .{1,18} to (?:say|answer)\b/iu.test(motion))
      note('response',beats.length?'video_beats':'motion',motion);
    if (native && /(?:沿用|照[剛刚]才|跟上|和先前|same (?:tone|pitch) as|as before)/iu.test(raw(line.tone)))
      note('tone','line.tone',raw(line.tone));
    if (native && (cues.length || line.subtitle_breaks?.length)) {
      const window=storyLink?.speech.get(s.id);
      const during=beats.filter(b=>!window || b.at===undefined || (b.at>=window.at && b.at<window.until));
      const pause=/(?:停口|[閉闭]嘴|[換换]一?口?[氣气]|[斷断]半口|(?:停|等|歇)了?一(?:小)?口|接(?:下半|下一句)|才[說说]下去|[續续][說说]|\b(?:resumes?|pauses? speaking)\b)/iu;
      const parts=cues.length?splitDialogue(line).parts:[];
      const missing=cues.filter((c,i)=>parts?.[i+1]?.text && !Number.isFinite(resumeInfo(c).at) &&
        (pause.test(raw(c.action)) || /等[著着]/u.test(raw(c.action))));
      if(missing.length || (!cues.length && [raw(line.tone),...during.map(b=>raw(b.text)),raw(s.motion)].some(t=>pause.test(t))))
        note('resume','line.cues',spokenText(line),{after:missing.map(c=>c.after),breaks:line.subtitle_breaks??[]});
    }
    if (NATIVE_SOUND && /(?:[接跨延連连].{0,5}(?:上|下|前|後|后)(?:一)?[鏡镜]|同一口|隔一拍|[復复]用|same breath|previous shot|into the next shot)/iu.test(raw(s.sound)))
      note('sound','sound',raw(s.sound),{post:raw(s.post)});
    // Free-text timings have no implicit origin in a new group. Never add the
    // group offset to a sound that might already be timed against the edit.
    const fxText=raw(s.sound), post=raw(s.post);
    if (NATIVE_SOUND && /\d(?:\.\d+)?\s*(?:秒|s(?:ec(?:onds?)?)?\b)/iu.test(fxText) &&
        !/(?:本[鏡镜段組组]|[鏡镜段組组]內|[镜段组]内|全片|起算|from (?:the )?(?:shot|clip|cut|film) start|shot[- ]local|global time)/iu.test(fxText))
      note('soundClock','sound',fxText);
    if (native && /(?:[後后]配|配音|補錄|补录|\b(?:adr|dub(?:bed|bing)?)\b)/iu.test(post) &&
        !/(?:必要[時时]|備案|备选|備選|备用|取代|替[掉換换]|改用|僅作|仅作|fallback|if needed|replac(?:e|ing))/iu.test(post))
      note('voiceRoute','post',post,{speech:spokenText(line)});
    // A short tail alone can be an intended cut on action. Surface compound
    // beats for playback, never enforce a minimum hold or stretch the shot.
    if (last && seconds<.5 && /[。！？!?]|[.]\s/u.test(raw(last.text).trim().slice(0,-1)))
      note('cut','video_beats',raw(last.text),{at:last.at,seconds});
  }
  return rows;
}
// Evidence inventory for a director, not a sign-off. Include adopted groups, even
// when no alternative merge is legal. Ordinary coverage does not require a survey.
function stagingReview() {
  const action=new Set((direction?.rounds??[]).flatMap(r=>r.shots.map(s=>s.id)));
  const groupOf=new Map(mergeGroups.flatMap(g=>g.members.map(s=>[s.id,g.id])));
  const missingSamples=[], missingHeight=[], subtitleTiming=[], entryTiming=[], reorient=[];
  // 正常構圖也會提到預留空間。只標出清楚的時間轉折，交導演對讀，不改詞、不代判。
  const later=/(?:落下|放下|低[头頭]|抬[头頭]|[轉转]身|起身|坐下|停下|靠近|移[開开]|推近|拉[遠远]|[動动]作|[0-9一二三四五六七八九十兩两]+秒)[以之]?[后後]|稍[后後](?![方面側侧景排])|[随隨][后後]|然[後后]|最[終终]|到[结結]尾|\b(?:by the end|then (?:he|she|they|the)|(?:moments?|seconds?) later|later on|after (?:he|she|they|turning|moving|landing))\b/i;
  const rows=shots.map((s,index)=>{
    const frames=frameReports.get(s.id)??[];
    const people=new Set((s.cast??[]).map(c=>chars.get(c.char)?.c?.id??c.char)).size;
    const multiAction=generatesVideo(s)&&people>=2&&(action.has(s.id)||people>=3);
    if (generatesVideo(s) && langs.some(l=>later.test(rawPick(s.frame,l)))) entryTiming.push(s.id);
    if (multiAction && people>=3 && index>0 && s.scene!==shots[index-1].scene) reorient.push(s.id);
    const height=spec(s).height||null;
    const times=frames.map(f=>f.at);
    const cues=lineCues(s).length;
    if (multiAction) {
      if (!height) missingHeight.push(s.id);
      const useful=frames.filter(f=>f.points.length>=2);
      if (useful[0]?.at!==0||useful.length<2) missingSamples.push(s.id);
    }
    if (cues && !s.line.subtitle_breaks?.length) subtitleTiming.push(s.id);
    return {shot:s.id,group:groupOf.get(s.id)??null,people,multiAction,height,sampleTimes:times,
      travel:travelIntervals(s.frame_checks),
      distances:frames.flatMap(f=>f.distances??[]).filter(d=>!d.pending).length,
      sightlines:frames.flatMap(f=>f.sightlines??[]).length,cues,breaks:s.line?.subtitle_breaks?.length??0};
  });
  // Old projects may have a speed limit without identifying the measured
  // point. Report intersecting fast intervals for inspection, not as a conflict.
  const unboundSpeed=[];
  const movements=storyLink?.rows??ep.film_review;
  if(Array.isArray(movements)) for(const event of movements){
    if(event?.track!=='movement'||!(event.speed>0)||event.sample_point||
        (event.end_shot&&event.end_shot!==event.shot)||(partial&&event.story_id)) continue;
    const legs=rows.find(r=>r.shot===event.shot)?.travel??[];
    for(const leg of legs) if(leg.minSpeed>event.speed+1e-6&&
        leg.from<(event.until??Infinity)&&leg.to>(event.at??0))
      unboundSpeed.push({shot:event.shot,id:event.id,limit:event.speed,...leg});
  }
  const visibility=visibilityReview(shots,AR.plate,frameReports);
  return {shots:rows,missingHeight,missingSamples,subtitleTiming,entryTiming,reorient,returnProps:propReturns,unboundSpeed,visibility,
    handoff:shots.flatMap(handoffReview)};
}
// A read-only alternative cut sheet. The normal compiler remains authoritative.
// Trial group diagnostics are local. Never swallow an issue from the actual board.
function mergeReview() {
  const owner = new Map(mergeGroups.flatMap(g => g.members.map(s => [s.id,g])));
  const existing = new Set([...shots,...mergeGroups].map(s=>s.id));
  const cuts = [], candidates = [], options = shots.map(()=>[]);
  function trial(i, n) {
    const members = shots.slice(i,i+n), first = members[0], last = members.at(-1);
    const from = first.id, to = last.id;
    const separate = reason => ({from,to,state:'separate',reason});
    const fixed = members.find(s=>s.separate_generation);
    if (fixed) return separate(fixed.id+' '+fixed.separate_generation);
    if (first.scene !== last.scene) return separate('換場不可合併');
    if (members.some(s=>isStill(s)||reuseClip(s))) return separate('靜幀或回用片段');
    if (members.some(s=>s.take_review || s.keyframe_review)) return separate('保留既定逐鏡驗收點');
    if (members.some(s=>videoKind(s)==='i2v'||reusesLast(s))) return separate('保留專用首幀或首尾幀');
    if (members.some(textOnly)) return separate('保留不掛素材的純文字模式');
    // A subtitle break lives in the edit and is carried across the cut.
    // A visible action tied to a word still needs its own take by default.
    if (members.some(s=>s.line?.cues?.length))
      return separate('保留已定的卡字動作');
    let id='Auto_'+(i+1)+'_'+(i+n);
    while(existing.has(id)) id+='_';
    const why = first.scene+' 同場從 '+from+' 到 '+to+'，保留各鏡起落、原切點與素材分工';
    const mark = issues.length;
    let g, notes;
    try { [g]=buildMergeGroups([{id,from,to,why}]); }
    finally { notes=issues.splice(mark); }
    const block = notes.filter(x=>x.level!=='提示');
    if (!g || block.length) return separate(block.map(x=>x.msg).join(' ') || '無可用合併稿');
    const single = members.map(s=>genLength(s));
    const individualSeconds = single.every(Number.isFinite) ? roundVideoSeconds(single.reduce((a,b)=>a+b,0)) : null;
    const repeated = members.slice(1).some((s,k)=>s.link==='接續' || (s.cast||[]).some(c=>members[k].cast?.some(a=>a.char===c.char)));
    const held = members.some(s=>s.line?.text && members.some(t=>t!==s&&t.line?.text&&t.line.who!==s.line.who));
    const row = {from,to,state:'available',id,why,duration:g.duration,generatedDuration:g.generatedDuration,
      individualSeconds, references:g.references.length, recurring:repeated, dialogueChange:held,
      units:Object.fromEntries(langs.map(l=>[l,measure(g.prompts[l],l)]))};
    if (members.some(s=>owner.has(s.id))) return {...row,state:'regroup',reason:'涉及既有組，保留原組及其指定素材和餘量'};
    const edge=members.slice(1).map((s,k)=>reviewCut(members[k],s)).find(Boolean);
    if (edge) row.reason=edge;
    else if (!repeated || held || individualSeconds===null || individualSeconds<g.generatedDuration)
      row.reason = held ? '對話換人，先核聽者反應與口型' : !repeated ? '未確認連戲收益' : '逐鏡秒數較短或無法估算';
    else options[i].push({end:i+n,saved:roundVideoSeconds(individualSeconds-g.generatedDuration),row});
    return row;
  }
  for (let i=0;i<shots.length-1;i++) {
    const a=shots[i], b=shots[i+1], group=owner.get(a.id);
    const grouped=group && group===owner.get(b.id);
    const pair=grouped ? {from:a.id,to:b.id,state:'grouped',id:group.id,reason:group.why} : trial(i,2);
    cuts.push(pair);
    if (pair.state==='available') candidates.push(pair);
    if (owner.has(a.id) || owner.has(b.id)) continue;
    // A pair too short for a slot can still be part of a legal three-shot proposal.
    for (let n=3;n<=4 && i+n<=shots.length;n++) {
      if (owner.has(shots[i+n-1].id)) break;
      const alt=trial(i,n);
      if (alt.state==='available') candidates.push(alt);
    }
  }
  // Save seconds first, then jobs. On ties minimise the longest retake in
  // the changeable portion. Already assigned jobs are common to every option.
  const best = Array(shots.length+1);
  const variable = new Set();
  for (const [i,choices] of options.entries())
    for (const {end} of choices) for (let j=i;j<end;j++) variable.add(j);
  best[shots.length]={saved:0,avoided:0,peak:0};
  for(let i=shots.length-1;i>=0;i--) {
    let next=best[i+1];
    const single=variable.has(i) ? genLength(shots[i]) : 0;
    best[i]={saved:next.saved,avoided:next.avoided,peak:Math.max(single,next.peak),end:i+1};
    for(const o of options[i]) {
      next=best[o.end];
      const saved=roundVideoSeconds(o.saved+next.saved), avoided=o.end-i-1+next.avoided;
      const peak=Math.max(o.row.generatedDuration,next.peak);
      if (saved>best[i].saved || (saved===best[i].saved && (avoided>best[i].avoided ||
          (avoided===best[i].avoided && peak<best[i].peak))))
        best[i]={saved,avoided,peak,end:o.end,row:o.row};
    }
  }
  const recommended=[];
  for (let i=0;i<shots.length;i=best[i].end) if (best[i].row) {
    const {id,from,to,why}=best[i].row;
    recommended.push({id,from,to,why});
  }
  return {episode:EP_ID,run:false,...(PLAN_MERGES?{mergeAssumption}:{}),cuts,candidates,recommended,staging,
    secondsSaved:best[0].saved, tasksSaved:best[0].avoided, price:null, issues};
}
// Keep reference-only and text-only shots on the same review contract. Hash only the
// visible variants and the actual speaker. The task graph supplies reference images and states.
// Named beats only. A visible shoulder or an offscreen footstep can tell a
// story, but neither supplies the length of a requested insert of the foot.
function visibility(shot,row) {
  const cue=row.cue;
  if (/[畫画]外|[鏡镜]外|只[聽听]|off[- ]?screen/i.test(cue)) return;
  const found=charList.filter(({c,vs})=>[c.id,c.name,...vs.map(v=>v.id)].includes(row.subject));
  if (found.length!==1 || !Array.isArray(shot.cast)) return;
  const c=found[0].c,parts=shot.cast.filter(entry=>chars.get(entry.char)?.c===c);
  if (revealedChars(shot).some(e=>e.c===c)) return;
  if (!parts.length) return row.subject+' 未列入鏡';
  if (!parts.some(e=>!e.partial && isPerson(e)) || parts.some(e=>e.partial)) return;
  const crop=bodySize(shot);
  if (!['中全景','中景','近景','特寫'].includes(crop) || parseCam(shot).base!=='固定') return;
  if (/(?:[鞋靴踝]|[腳脚](?:尖|跟|底|掌|背)|\b(?:shoes?|boots?|ankles?|heels?|toes?|feet)\b)/iu.test(cue) &&
      !/(?:看向|低頭看|低头看|[聽听]見|声|聲|凝視|looks? at)/iu.test(cue))
    return row.subject+' '+crop+' 未見鞋腳';
}

function setupEvidence(shot) {
  const cast = new Set([...(shot.cast||[]).map(e=>e.char), ...revealedChars(shot).map(e=>e.v.id)]);
  const people = [...cast].map(id=>{
    const {c,v}=chars.get(id);
    return [id,c.name,c.tag,c.look,c.stature,c.marks,c.detail,c.kind,v];
  });
  const speaker = chars.get(shot.line?.who)?.c;
  const scene = scenes.get(shot.scene) || {};
  const props = (physicalByShot.get(shot)||[]).filter(row=>row.kind==='prop' &&
    (row.visible.start.length || row.visible.end.length)).map(row=>{
    const prop=propDefs.get(row.subject);
    return [row.subject,prop.name,prop.desc,prop.detail,row.start.state,row.end.state];
  });
  return {people,voice:speaker?.voice,props,setup:setupOf(shot),
    scene:[scene.name,scene.space,scene.light,scene.time,scene.palette,scene.ambient,scene.detail]};
}
let supervision;
const choices = !issues.some(x => x.level === '錯誤') && sceneDirection(plans, shots, {
  planId, omitted, peakIndex, beatOf, partial, err, warn,
});
const direction = !issues.some(x => x.level === '錯誤') && actionDirection(ep?.action_direction, shots, {
  characters: chars, effects: fxDefs, language: langs[0], sceneId: shot => beatOf(shot)?.pid, err, warn,
});
if (!issues.some(x => x.level === '錯誤')) {
  reviewPoints(ep?.review_points, shots, {languages:langs, partial, err});
  editorialHints(shots, mergeGroups, direction, {sceneId: shot => beatOf(shot)?.pid, lang:langs[0], bodySize, hint});
}
const staging=ep && !issues.some(x=>x.level==='錯誤') ? stagingReview() : undefined;
if (staging?.missingSamples.length || staging?.missingHeight.length)
  hint('調度','多人動作取景取樣不足或未寫機高。起幅與變位核對 '+(staging.missingSamples.join('、')||'已有取樣')+
    '。缺高度 '+(staging.missingHeight.join('、')||'無')+'。另查實際遮擋、角色視線與退路。');
if (staging?.visibility.carry.length || staging?.visibility.gaps.length) {
  const ids=new Set([...staging.visibility.carry,...staging.visibility.gaps].map(x=>x.shot));
  hint('遮擋接戲','同場換鏡重查 '+[...ids].join('、')+'。前鏡被擋的點可能入框或起幅缺樣。用 --merge-review 查 staging.visibility，確認實際位置與揭示時機。');
}
if (staging?.visibility.cutOffsets.length) {
  const ids=new Set(staging.visibility.cutOffsets.map(x=>x.shot));
  hint('切點座標','同場切入 '+[...ids].join('、')+' 有同名點位移。用 --merge-review 查 staging.visibility.cutOffsets，先對齊世界原點、實物與時間，再核對鏡尾和起幅。');
}
if (staging?.entryTiming.length)
  hint('起幅','構圖含時間轉折 '+staging.entryTiming.join('、')+'。先讀第一格，核對是否提前寫出動作結果。後來才出現的狀態放回相應節拍或末態。');
if (staging?.reorient.length)
  hint('換場','多人換場 '+staging.reorient.join('、')+'。先認出上一鏡在跟的人落在哪裡，再核對視線被新動作或運鏡帶走的時點。');
if (staging?.subtitleTiming.length)
  hint('揭詞','有卡字動作但字幕整句先顯，核對是否提前洩露 '+staging.subtitleTiming.join('、')+'。按實際話窗填 subtitle_breaks 或保留有意的領先。');
if (staging?.handoff.length) {
  const labels={speech:'分句揭詞',resume:'續說時刻',tone:'跨鏡口吻',camera:'運鏡主體',response:'預想回答',gaze:'視線對象是否在框外',
    effect:'後製底片',shared:'共用詞提到後製',visibility:'落幅遮擋',cut:'切前多動作',sound:'跨鏡或重複聲',
    gazeChoice:'同側視線有多個人選',cadence:'交替動作的左右拍點',impactSide:'撞擊由哪一側發出',
    soundClock:'聲音時碼起點',voiceRoute:'原生人聲與後配取捨',voiceContext:'後配條件引用別鏡',refCrop:'人物參考超出裁線'};
  const notes=Object.entries(labels).flatMap(([kind,label])=>{
    const ids=new Set(staging.handoff.filter(r=>r.kind===kind).map(r=>r.shot));
    return ids.size?[label+' '+[...ids].join('、')]:[];
  });
  hint('交接','用 --merge-review 查 staging.handoff 原句，按實際採用稿及逐鏡備案對讀。'+notes.join('。'));
}
if (second && EP_ID && ep && !checkOnly && !partial
    && (projectWorkbench || fs.existsSync(workbenchManifest(second, EP_ID)))) workbench = true;
// 即使只檢查或只輸出表格，也確認實際 DAG 中存在這些參考，且不必先生成組內影片。
// 後製的特效不進提示詞，要提醒剪接的人加；生成加後製的要提醒加強
const fxLabel = ({ e, d }) => `${d.name || d.id}${e.state ? `（${e.state}）` : ''}${zhOf(e.pos) ? `，${zhOf(e.pos)}` : ''}`;
// 剪接時要做的事：靜幀的推拉、變速與定格、後製的字與漫劇效果、後製的特效
const postNote = (s) => [
  isStill(s) ? stillNote(s) : '',
  !isStill(s) && speedOf(s)?.post ? speedOf(s).post : '',
  zhOf(s.post),
  ...fxIn(s).filter((x) => isPost(x.d)).map((x) => `後製加特效：${fxLabel(x)}`),
  ...fxIn(s).filter((x) => x.d.make === '生成加後製').map((x) => `後製加強：${x.d.name || x.d.id}`),
].filter(Boolean).join('；');

let preparedMergedPlan, checkedUsage;
// productionPlan 核對每個任務的提示詞是否指到全部編號素材，缺漏收在這裡，每次建置都報
const citationGaps = [];
if (!issues.some((x) => x.level === '錯誤') &&
    (mergeGroups.length || workbench || ep?.director_supervision !== undefined || ep?.film_review !== undefined || ep?.review_points?.some(p => p.prompt))) {
  try { preparedMergedPlan = productionPlan(EP_ID, () => [], postNote); }
  catch (e) { err(mergeGroups.length ? 'merges' : EP_ID, e.message); }
} else if (ep && shots.length && !issues.some((x) => x.level === '錯誤')) {
  // 只為了核對引用；製作清單本身的其他問題在匯出 --production-plan 時回報
  try { checkedUsage = productionPlan(EP_ID, () => [], () => '').assetUsage; } catch { /* 同上 */ }
}
for (const g of new Map(citationGaps.map((x) => [x.id + x.msg, x])).values()) err(g.id, g.msg);
citationGaps.length = 0;
if (preparedMergedPlan) {
  supervision = directorSupervision(ep?.director_supervision, shots, {
    groups:mergeGroups, partial, value:v=>displayText(v,langs[0]), audio:s=>soundOf(s,langs[0]), err, hint,
    plan:preparedMergedPlan, setupEvidence,
  });
  if(supervision && storyLink) {
    // Excerpts read the same source documents. Only the global character arc is deferred.
    if (!partial) {
      supervision.people=storyLink.people;
      for (const item of storyLink.hints) supervision.notes.push('story_link '+item.event+' · '+item.message);
    }
    supervision.storyHashes=storyLink.inputs.map(v=>createHash('sha256').update(v).digest('hex'));
  }
  // A selective story link is legal. Report gaps only for speech actually sent to the model.
  // Never turn subtitle estimates into actor direction or audience text.
  if (storyLink && NATIVE_AUDIO && !partial) {
    const note='台詞未對時，字幕僅估時。核對開口、收聲與動作，需卡拍時補故事事件及 film_review 的 dialogue、story_id';
    for (const [index,s] of shots.entries()) {
      if (storyLink.speech.has(s.id) || isStill(s) || reuseClip(s) || !s.line?.text) continue;
      if (!(s.line.type==='對白' ? onScreenSpeaker(s) : s.line.native_audio)) continue;
      hint(s.id,note);
      if (supervision) {
        supervision.notes.push(s.id+' · '+note);
        supervision.paper[index].screen.flags.push(note);
      }
    }
  }
  if (supervision) preparedMergedPlan.directorSupervision=supervision;
  reviewDelivery(ep.review_points, preparedMergedPlan, { partial, err });
}
if (ep?.film_review !== undefined && preparedMergedPlan && !issues.some(x => x.level === '錯誤')) {
  try {
    const config = readWorkbenchConfiguration(second, EP_ID);
    const documents = episodeDocuments(second, EP_ID, outDir, config.documents ?? {}, files[0], bible.project?.director_plan)
      .filter(doc=>doc.entry).map(({id,entry,base})=>{
        const file = path.resolve(base, typeof entry==='string'?entry:entry.file);
        const body = documentText(file).replace(/\r\n/g,'\n');
        return [id,entry.heading,createHash('sha256').update(body).digest('hex')];
      });
    if(supervision?.storyHashes) documents.push(['story_link',...supervision.storyHashes]);
    preparedMergedPlan.filmReview = filmReview(storyLink?.rows??ep.film_review, shots, preparedMergedPlan, {partial,storyTimes:storyLink?.storyTimes,documents,issue:hint,cueContext,visibility});
    if (partial) for (const row of preparedMergedPlan.filmReview?.rows??[]) {
      if(row.orderDeferred) hint(row.shot,row.id+' · 前置 '+row.after+' 與本拍未共用可定位的時鐘，先後待整集核對。');
    }
  } catch (e) { err('film_review', e.message); }
}
if(supervision) supervision.quality=creativeReview(supervision,preparedMergedPlan?.filmReview,direction);
let workbenchInput;
if (workbench && !issues.some((x) => x.level === '錯誤')) {
  try {
    workbenchInput = loadWorkbench(second, EP_ID, shots, outDir,
      (context, message) => warn(EP_ID + ' 工作台 ' + context, message), preparedMergedPlan.tasks,
      { linkDir: workbenchOutputDir || outDir, sharedDirectory: episodeLayout && path.dirname(episodeLayout.bible),
        bibleFile: files[0], projectPlan: bible.project?.director_plan, assetAliases: preparedMergedPlan.assetAliases });
  }
  catch (e) { err(EP_ID + ' 工作台', e.message); }
}
for (const [id, row] of Object.entries(preparedMergedPlan?.assetUsage || checkedUsage || {})) {
  if (row.mode !== 'unassigned') continue;
  if (workbenchInput?.assetFiles.get(id)) {
    warn(EP_ID + ' ' + id, '圖片已綁定，本集尚無引用。請核對鏡頭掛圖，或在 asset_usage 註明文字、後製或備用。');
  } else if (id.includes(' 特效參考圖') && shots.some(s => s.video_inputs?.mode === 'reference')) {
    hint(EP_ID + ' ' + id, '本集特效圖尚未分配。出圖前核對 fx、ref_roles 及 asset_usage，避免製作不會使用的圖片。');
  }
}

// ---------- 分集表檢查 ----------
const CLIFF_TYPES = ['危機', '揭露', '反轉', '抉擇', '登場'];
// 原文的種類：換新對話接續時，大綱要先寫分集劇本，小說與劇本直接拿原文拆鏡
const SOURCE_TYPES = ['小說', '劇本', '大綱'];
const epNum = (s) => { const m = /(\d+)\s*$/.exec(String(s || '')); return m ? Number(m[1]) : null; };
const okRange = (r) => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(Number(n)) && Number(n) > 0) && Number(r[0]) <= Number(r[1]);
const eps = series ? series.episodes : [];
const acts = series && Array.isArray(series.acts) ? series.acts : [];
if (series) {
  if (!eps.length) err('episodes', '分集表裡沒有任何一集');
  if (!EP_LEN) hint('project.episode_length', '設定檔沒有 episode_length（單集長度）；填了腳本才能檢查每一集的預估秒數');
  if (!series.source_type) hint('source_type', '分集表沒有寫 source_type（原文是小說、劇本還是大綱）；換新對話接續時靠它決定下一集要不要先寫分集劇本');
  else if (!SOURCE_TYPES.includes(series.source_type)) hint('source_type', `「${series.source_type}」不認得，請填小說、劇本或大綱：大綱先寫分集劇本再拆鏡，小說和劇本直接拿原文拆鏡`);
  acts.forEach((a, i) => {
    if (!okRange(a.range)) warn(`第 ${a.id ?? i + 1} 幕`, 'range 要寫成 [第一集, 最後一集]，例如 [1, 16]');
    if (!a.turn) hint(`第 ${a.id ?? i + 1} 幕`, '沒有寫 turn（這一幕結尾的轉折）；它是下一幕的起因，分集時要切在它上面');
  });
  const ranges = acts.filter((a) => okRange(a.range)).map((a) => a.range.map(Number)).sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] !== ranges[i - 1][1] + 1) hint('acts', `幕與幕的集數範圍有重疊或缺口（${ranges[i - 1].join('–')} 接 ${ranges[i].join('–')}）`);
  }
  const total = Number(series.total_episodes);
  if (total > 0 && ranges.length && ranges[ranges.length - 1][1] !== total) {
    hint('acts', `最後一幕結束在第 ${ranges[ranges.length - 1][1]} 集，但 total_episodes 是 ${total}`);
  }
  const seen = new Set();
  let prevNum = null;
  eps.forEach((e, i) => {
    const id = e.episode || `第 ${i + 1} 筆`;
    // 清單寫成字串：cast、scenes 用「、，,」或空白切開，new_assets、added 當成一筆；series.md 也照這樣列
    for (const k of ['cast', 'scenes', 'new_assets', 'added']) {
      if (typeof e[k] !== 'string' || !e[k].trim()) continue;
      const ids = k === 'cast' || k === 'scenes';
      e[k] = ids ? e[k].split(/[\s、，,]+/).filter(Boolean) : [e[k].trim()];
      const eg = { cast: '["C01", "C02"]', scenes: '["S01", "S02"]' }[k] || '["一句話", "一句話"]';
      hint(id, `${k} 要寫成清單，例如 ${eg}；這次當成${ids ? ` ${e[k].join('、')}` : '一筆'}`);
    }
    const dup = !!e.episode && seen.has(e.episode);
    if (!e.episode) err(id, '缺少 episode（集數，例如 EP01）');
    else if (dup) err(id, '集數重複');
    seen.add(e.episode);
    const num = epNum(e.episode);
    if (!dup && num != null && prevNum != null && num !== prevNum + 1) warn(id, `沒有接在 ${eps[i - 1].episode} 後面；中間漏了集數，或順序排錯`);
    if (num != null) prevNum = num;
    if (!e.source) warn(id, '缺少 source（對應大綱的哪一段）；沒有它，使用者很難核對有沒有漏劇情');
    if (!e.logline) warn(id, '缺少 logline（一句話劇情）');
    for (const [k, name] of [['hook', 'hook（鉤子：前三秒的畫面）'], ['payoff', 'payoff（爽點或核心事件）'], ['cliff', 'cliff（結尾畫面：懸念或衝突的結果）']]) {
      if (!e[k]) warn(id, `缺少 ${name}；每一集都要回答這一題，見 story-to-script 技能 references/episodes.md 的「每一集回答四個問題」`);
    }

    if (e.cliff_type && !CLIFF_TYPES.includes(e.cliff_type)) hint(id, `cliff_type「${e.cliff_type}」不在分類裡（${CLIFF_TYPES.join('、')}）`);
    // state 寫到的道具狀態（{P01:缺角}）是下一集的起點，編號和狀態要對得上設定檔
    for (const m of rawPick(e.state, langs[0]).matchAll(PROP_RE)) {
      if (m[1][0] !== 'P') continue;
      const d = propDefs.get(m[1]);
      const st = (m[2] || '').trim();
      if (!d) warn(id, `state 寫到的道具 ${m[1]} 不在設定檔裡；下一集接不上它的狀態，先補進 bible.json 的 props，或寫在 new_assets`);
      else if (st && !hasState(d, st)) warn(id, `state 寫到 ${m[1]}（${zhOf(d.name) || '道具'}）的「${st}」，設定檔裡沒有這個狀態（有：${Object.keys(isObj(d.states) ? d.states : {}).join('、') || '沒有分狀態'}）；先在 props 的 states 補上`);
    }
    const cast = Array.isArray(e.cast) ? e.cast : [];
    if (!cast.length) warn(id, '缺少 cast（出場角色的編號）');
    for (const c of cast) if (!chars.has(c)) warn(id, `角色編號 ${c} 不在設定檔裡；拆這一集之前要補進 bible.json，或先寫在 new_assets`);
    const scs = Array.isArray(e.scenes) ? e.scenes : [];
    if (!scs.length) warn(id, '缺少 scenes（用到的場景編號）');
    for (const s of scs) if (!scenes.has(s)) warn(id, `場景編號 ${s} 不在設定檔裡；拆這一集之前要補進 bible.json，或先寫在 new_assets`);
    if (scs.length > 3) hint(id, `用到 ${scs.length} 個場景；短集的地點最好不超過三個，每多一個就多一張場景定稿圖和一次建立鏡頭`);
    const sec = Number(e.est_seconds);
    if (!(sec > 0)) warn(id, '缺少 est_seconds（預估秒數）');
    else if (EP_LEN && (sec < EP_LEN[0] || sec > EP_LEN[1])) {
      warn(id, `預估 ${sec} 秒，不在單集長度 ${EP_LEN[0]} 到 ${EP_LEN[1]} 秒之內；太長就把過場併掉或移一個節拍到下一集，太短就和相鄰的集合併，不要灌水`);
    }
    if (ranges.length && num != null && !ranges.some((r) => num >= r[0] && num <= r[1])) hint(id, '不在任何一幕的集數範圍（acts[].range）裡');
  });
  // 卡點連續三集以上同一種，觀眾會疲乏
  let runStart = 0;
  for (let i = 1; i <= eps.length; i++) {
    const t = eps[runStart]?.cliff_type;
    if (i < eps.length && t && eps[i].cliff_type === t) continue;
    if (t && i - runStart >= 3) {
      hint(eps[runStart].episode || `第 ${runStart + 1} 筆`, `從這一集起連續 ${i - runStart} 集的卡點都是「${t}」；換一種（${CLIFF_TYPES.filter((x) => x !== t).join('、')}），觀眾才不會疲乏`);
    }
    runStart = i;
  }
  if (Array.isArray(series.pending) && series.pending.length) hint('分集表', `還有 ${series.pending.length} 項分集上的事要請使用者決定`);
}

// ---------- 分集劇本檢查 ----------
const scriptStats = [];
let filmScript = false;
if (scriptText != null) {
  const parsed = parseScript(scriptText, { speakers: scriptSpeakers, defaultEpisode: estimateEpisode ?? 1 });
  filmScript = parsed.format === 'film';
  const names = new Set([...scriptSpeakers.map(speakerKey), '旁白']);
  const groups = estimateEpisode != null ? parsed.episodes.filter(e => e.num === estimateEpisode)
    : parsed.episodes.length ? parsed.episodes : [{ num: null, preamble: parsed.loose, scenes: [] }];
  if (!groups.length) err('劇本', `找不到 --episode 指定的第 ${estimateEpisode} 集`);
  for (const e of groups) {
    const where = groups.length > 1 ? '劇本第 ' + e.num + ' 集' : '劇本';
    const firstGroup = e === groups[0];
    const unreadable = parsed.unclassified.filter(l => l.episode === e.num || (estimateEpisode == null && firstGroup && l.episode == null));
    const st = {
      label: filmScript ? '電影劇本' : e.id || '劇本', scenes: e.scenes.length, visuals: 0, texts: 0, untimed: 0,
      speech: { dialogue: 0, vo: 0, os: 0 }, lines: 0, seconds: 0, bySpeaker: new Map(), legacyVoice: false,
    };
    for (const l of [...e.preamble, ...e.scenes.flatMap(sc => sc.lines)]) {
      if (l.kind === 'action' && !l.continuation) st.visuals++;
      if (l.kind === 'tag') {
        if (l.category === 'screen') st.texts++;
        else st.untimed++;
      }
      if (l.kind !== 'dialogue' || !l.spoken) continue;
      const { speaker, spoken } = l;
      const measured = measureSpeech(spoken, RATE);
      const sec = measured.seconds + 0.3;
      if (measured.incomplete) unreadable.push(l);
      if (l.mode !== 'dialogue' && !l.modeExplicit) st.legacyVoice = true;
      st.speech[l.mode]++;
      st.lines++;
      st.seconds += sec;
      st.bySpeaker.set(speaker, (st.bySpeaker.get(speaker) || 0) + sec);
      const lineWhere = `第 ${l.lineNo} 行`;
      if (!names.has(speaker)) hint(lineWhere, `說話者「${speaker}」不是設定檔裡的角色名稱，也不是「旁白」；名字打錯了，或這個角色還沒寫進 bible.json（只出聲音、不入鏡的角色可以不登記）`);
      if (sec > 5) hint(lineWhere, `「${[...spoken].slice(0, 12).join('')}…」約需 ${sec.toFixed(1)} 秒；若一鏡講不完，試著在自然停頓處插入反應鏡頭`);
    }
    const fmt = 'story-to-script 技能 references/script-format.md 的「單集劇本檔」';
    if (!st.lines && !st.visuals) err(where, `沒有讀到任何畫面（△ 開頭）或台詞（角色名：台詞）；格式見 ${fmt}`);
    else if (!st.scenes) warn(where, `沒有讀到場標（## 第 1 場　地點　時段　內外）；格式見 ${fmt}`);
    st.incomplete = !st.scenes || unreadable.length > 0;
    const unique = new Map(unreadable.map(l => [l.lineNo, l.raw]));
    for (const [lineNo, raw] of unique) warn(`第 ${lineNo} 行`, `估時不完整，未完整計入「${raw.slice(0, 72)}」。請核對場標、說話者、製作標記或語速口徑`);
    scriptStats.push(st);
    if (filmScript || !EP_LEN || unique.size) continue;
    const s = st.seconds;
    if (longerThan(s, EP_LEN[1])) {
      warn(where, `台詞與旁白約需 ${Math.round(s)} 秒，已經超過單集長度上限 ${EP_LEN[1]} 秒；先按原文試讀，還原接話與停頓，定稿不改字。仍超長請列出取捨，交由使用者決定`);
    } else if (s > EP_LEN[1] * 0.75) {
      warn(where, `台詞與旁白約需 ${Math.round(s)} 秒，超過單集長度上限 ${EP_LEN[1]} 秒的四分之三；請核對是否留足動作與反應時間`);
    } else if (s < EP_LEN[0] * 0.6) {
      hint(where, `台詞與旁白約 ${Math.round(s)} 秒，單集至少 ${EP_LEN[0]} 秒；台詞大約要佔單集的四分之三的寫法可用於對白密集的集數。請另核對動作、反應與停頓是否足以支撐成片時長`);
    }
  }
  const missingTop = filmScript || parsed.format === 'short-drama' || !['短劇', '漫劇'].includes(FORMAT) ? [] :
    ['鉤子', '爽點', '卡點'].filter((k) => !new RegExp(`^\\s*[-*]\\s*${k}[：:]`, 'm').test(scriptText));
  if (missingTop.length) hint('劇本', `開頭沒有寫${missingTop.join('、')}；從分集表抄上來，寫的時候才不會偏`);
  if (!filmScript && !EP_LEN) {
    hint('project.episode_length', '設定檔沒有 episode_length（單集長度）；填了才能比較台詞長度和單集長度');
  }
}

if (scriptText == null && Array.isArray(bible.pending) && bible.pending.length) {
  hint('設定檔', `還有 ${bible.pending.length} 項待確認設定，交付時要請使用者確認`);
}

async function finishChecks(writeFailure = false) {
  const count = (lv) => issues.filter((x) => x.level === lv).length;
  const errors = count('錯誤');
  const lines = [`檢查：錯誤 ${errors}、警告 ${count('警告')}、提示 ${count('提示')}`,
    ...issues.map((x) => `  [${x.level}] ${x.where}：${x.msg}`)];
  // 等管線收齊才結束，hook 才能取得最後一則診斷。
  await new Promise((resolve) => process.stdout.write(lines.join('\n') + '\n', resolve));
  process.exit(errors || writeFailure ? 1 : 0);
}
if (reviewMerges && !issues.some(x=>x.level==='錯誤')) {
  await new Promise(resolve => process.stdout.write(JSON.stringify(mergeReview(),null,2)+'\n',resolve));
  process.exit(0);
}
if (checkOnly) await finishChecks();
// 有錯誤時什麼都不寫：分鏡檔是空的、集數寫錯、參照斷掉時，照樣寫出來會蓋掉上一版好好的分鏡表，
// CSV 的手填紀錄也會被當成「不在分鏡裡」搬走。只印檢查結果，修好再跑。
const errorCount = issues.filter((x) => x.level === '錯誤').length;
if (errorCount && scriptText == null) {
  console.log(`有 ${errorCount} 個錯誤，這次沒有寫出任何檔案：${outDir} 裡原本的產出和 CSV 的手填紀錄都沒有動。照下面的清單修好再跑一次。`);
  await finishChecks();
}
if (scriptText == null && !workbenchLinkDir) {
  try {
    fs.mkdirSync(outDir, { recursive: true });
  } catch (e) {
    console.error(`建不了輸出資料夾 ${outDir}：${e.message}`);
    process.exit(2);
  }
}

// ---------- 輸出工具 ----------
const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const table = (head, rows) => [
  `| ${head.join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
].join('\n');
const code = (s) => '```text\n' + s + '\n```';
const csv = (rows) => '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';
const langLabel = (l) => (langs.length > 1 ? `（${T[l].name}）` : '');
function appendIssues(lines) {
  const actionable = issues.filter(issue => issue.level !== '提示');
  if (actionable.length) lines.push('## 檢查結果', '', table(['等級', '位置', '說明'],
    actionable.map(issue => [issue.level, issue.where, issue.msg])), '');
}
// ---------- 寫檔：檔案被 Excel 鎖住時說清楚，不要整個中斷 ----------
const writeFailed = []; // {name, msg}
const csvNotes = []; // 重跑時搬回手填紀錄、備份的摘要，印在畫面上
const isLocked = (e) => ['EBUSY', 'EPERM', 'EACCES'].includes(e?.code);
const LOCKED_MSG = '寫不進去：這個檔案可能正在 Excel 或其他程式裡開著，或被設成唯讀。關掉它（或取消唯讀）後再跑一次腳本；其他檔案已經照常更新';
// 只給 tests/ 用：列在這裡的檔名，寫入或刪除時故意失敗，用來測試寫到一半失敗時紀錄會不會丟
const FAIL_FILES = new Set(String(process.env.STORYBOARD_TEST_FAIL_FILES || '').split(',').map((x) => x.trim()).filter(Boolean));
const testFail = (p) => {
  if (FAIL_FILES.has(path.basename(p))) throw Object.assign(new Error('測試用：故意讓這個檔案寫不進去'), { code: 'EIO' });
};
/** 寫檔。檔案已經存在時用 r+ 開、清空再寫：和 probeWrite 同一種開法，試開過了就寫得進去（隱藏檔也可以）。 */
function writeText(p, text) {
  testFail(p);
  const buf = Buffer.from(text, 'utf8');
  if (!fs.existsSync(p)) {
    fs.writeFileSync(p, buf);
    return;
  }
  const fd = fs.openSync(p, 'r+');
  try {
    fs.ftruncateSync(fd, 0);
    let off = 0;
    while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off, off);
  } finally {
    fs.closeSync(fd);
  }
}
function removeFile(p) {
  testFail(p);
  fs.unlinkSync(p);
}
const write = (name, text) => {
  const p = path.join(outDir, name);
  try {
    writeText(p, text);
    return p;
  } catch (e) {
    writeFailed.push({ name, msg: isLocked(e) ? LOCKED_MSG : `寫不進去：${e.message}` });
    return null;
  }
};
const written = [];

// 清單和正式稿先寫到同目錄的暫存檔，再取代舊檔。
function writeAtomicText(destination, contents) {
  testFail(destination);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(temporary, contents, { flag: 'wx' });
    fs.renameSync(temporary, destination);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
function writeProductionPlan(plan) {
  if (fs.existsSync(planPath)) {
    const old = JSON.parse(fs.readFileSync(planPath, 'utf8'));
    if (old.schemaVersion !== 1 || old.episode !== plan.episode || !Array.isArray(old.tasks)) {
      throw new Error('目標已存在且不是同一集的製作清單，請另選路徑');
    }
  }
  writeAtomicText(planPath, JSON.stringify(plan, null, 2) + '\n');
  written.push(planPath);
}

// 任務 ID 與語言無關，供執行端綁定已定稿的圖與已完成的片段。
function productionPlan(episode, focusOf, postNote, dubNote = () => '') {
  const aspect = P.aspect || AR.plate;
  const tasks = new Map();
  const languageMap = (fn) => Object.fromEntries(langs.map((l) => [l, fn(l)]));
  const input = (role, taskId) => ({ role, taskId });
  const add = (task) => {
    if (tasks.has(task.id)) throw new Error(`重複的製作任務：${task.id}`);
    tasks.set(task.id, task);
  };
  // 每個任務提示詞裡的圖號對應哪些輸入，以及圖號換成 {{ref:N}} 的模板。放在清單頂層，不改任務本身：
  // 執行器以整個任務判斷配方是否改變，加欄位會讓已生成的成品全部失效。
  const promptRefs = {};
  const noteRefs = (taskId, inputs, numbered, gen) => {
    const order = inputs.filter(numbered).map((x) => x.taskId);
    if (order.length) promptRefs[taskId] = { inputs: order, prompts: languageMap((l) => templated(() => gen(l))) };
  };
  const assetTemplates = new Map();
  for (const [label, sourceFile] of sceneImageInputs) {
    add({ id: 'asset:' + label, kind: 'external', stage: 'asset', label, sourceFile, inputs: [], prompts: {}, aspect: null });
  }
  for (const a of [...assets, ...plateAssets]) {
    const label = `${a.id} ${a.assetKind || a.kind}`;
    const id = `asset:${label}`;
    const source = a.editSource || a.reference;
    const kind = a.editSource ? 'image_edit' : 'image';
    if (!tasks.has(id)) add({
      id, kind, stage: plateAssets.includes(a) ? 'setup' : 'asset', label, aspect: a.ar,
      inputs: [
        ...(source ? [input(a.editSource ? 'source' : 'reference', `asset:${source}`)] : []),
        ...(a.sceneReferences || []).map(ref => input('reference', 'asset:' + ref)),
      ],
      ...(a.editSource ? { editMode: 'edit' } : {}),
      ...(a.sceneView ? { sceneView: a.sceneView } : {}),
      prompts: {}, negativePrompts: NO_NEGATIVE ? {} : languageMap((l) => pick(P.negative_global, l)),
    });
    const task = tasks.get(id);
    if (task.kind !== kind || (a.lang in task.prompts)) throw new Error(`資產定義或不同語言的底圖不一致：${label}`);
    task.prompts[a.lang] = a.prompt;
    // A missing template must enter the citation audit too. Otherwise the
    // task advertises an attachment that is impossible to bind by number.
    if (task.inputs.length && (REF_NUM || a.template))
      assetTemplates.set(id, { ...assetTemplates.get(id), [a.lang]: a.template ?? '' });
  }
  for (const [id, prompts] of assetTemplates) promptRefs[id] = { inputs: tasks.get(id).inputs.map((x) => x.taskId), prompts };
  for (const [scene, labels] of independentGrids) {
    const label = scene + ' ' + gridKind;
    add({ id: 'asset:' + label, kind: 'compose_scene_grid', stage: 'asset', label, scene, aspect: AR.plate,
      inputs: labels.map(view => input('cell', 'asset:' + view)), prompts: {} });
  }
  const assetAliases = Object.fromEntries([...setupViews].map(([setup, view]) =>
    ['asset:' + setup + ' 機位背景圖', 'asset:' + view.label]));
  for (const crop of plateCrops) {
    const label = crop.id + ' 機位背景圖';
    add({ id: 'asset:' + label, kind: 'crop_grid_cell', stage: 'setup', label, cell: crop.cell,
      inputs: [input('grid', 'asset:' + crop.source)], aspect: AR.plate, prompts: {} });
  }
  const firstFrames = new Map();
  for (const [i, shot] of shots.entries()) {
    const previous = shots[i - 1];
    if (neededFirst.has(shot)) firstFrames.set(shot.id, reusesLast(shot) && previous ? `${previous.id}:last` : `${shot.id}:first`);
  }
  function actualLast(shot) {
    const id = `${shot.id}:last`;
    if (!tasks.has(id)) add({ id, kind: 'extract_last_frame', stage: 'last_frame', shotId: shot.id,
      label: `${shot.id} 影片的最後一幀`, inputs: [input('source', `${shot.id}:video`)], prompts: {}, aspect });
    return id;
  }
  function referenceTask(ref, shot, requireKnown = false) {
    let label = ref.label.trim();
    if (/^(face|expr):/.test(ref.key)) label = `${ref.key.split(':')[1]} ${ref.key.startsWith('face:') ? '頭像' : '表情組圖'}`;
    const canonical = ref.key.startsWith('extra:') ? null : /^(P[\w-]+)(?::(.+))?$/.exec(ref.key);
    if (canonical) label = refOfToken(canonical[1], canonical[2])?.label || label;
    if (assetAliases['asset:' + label]) return assetAliases['asset:' + label];
    if (tasks.has(`asset:${label}`)) return `asset:${label}`;
    const src = shotNamed(label, shot);
    if (src) {
      const frame = namedKeyframes(src).find(f => keyframeLabel(src, f.id) === label);
      if (frame) return keyframeTask(src, frame.id);
      if (/最後一幀|last frame/i.test(label)) return actualLast(src);
      if (/首幀|first frame/i.test(label) && firstFrames.has(src.id)) return firstFrames.get(src.id);
      if (/尾幀|tail frame/i.test(label) && hasEndFrame(src)) return `${src.id}:tail`;
      if (requireKnown) throw new Error('合併參考圖「' + label + '」不是已規劃的首幀、尾幀或實際末幀，請檢查原鏡頭的幀圖清單');
    }
    const id = `external:${label}`;
    if (requireKnown && !tasks.has(id)) throw new Error('合併參考圖「' + label + '」找不到對應的資產或已規劃幀圖；請填清單的資產全名，或以 file 指定已定稿圖檔');
    if (!tasks.has(id)) add({ id, kind: 'external', stage: 'asset', label, inputs: [], prompts: {}, aspect: null });
    return id;
  }
  // 已有的素材檔（定稿圖、參考影片、聲音樣本）：登記後由執行器驗收。不是圖的標上 media，執行器照影片或聲音解碼
  const mediaField = (r) => (mediaOf(r) === 'image' ? {} : { media: mediaOf(r) });
  function fileTask(file) {
    const f = file.trim();
    const id = 'external:file:' + path.normalize(f);
    if (!tasks.has(id)) add({ id, kind: 'external', stage: 'asset', label: f, sourceFile: f, inputs: [], prompts: {}, aspect: null,
      ...mediaField({ file: f }) });
    return id;
  }
  const shotList = shots.map((s, i) => {
    const shotId = s.id;
    const v = s.video_inputs;
    const firstFrame = firstFrames.get(shotId) || null;
    const tailFrame = hasEndFrame(s) ? `${shotId}:tail` : null;
    const video = `${shotId}:video`;
    const fields = { shotId, aspect };
    const imageNegatives = NO_NEGATIVE ? {} : languageMap((l) => negativePrompt(s, l));
    const refs = refCandidates(s);
    const references = (entries) => entries.map((r) => {
      const role = shotRefRole(s, r.label);
      return {
        ...input('reference', referenceTask(r, s)),
        ...(role?.use ? { use: languageMap((l) => pick(role.use, l)) } : {}),
        ...(role?.ignore ? { ignore: languageMap((l) => pick(role.ignore, l)) } : {}),
      };
    });
    if (reusesLast(s) && i > 0) actualLast(shots[i - 1]);
    else if (solidColor(s)) add({ ...fields, id: firstFrame, kind: 'solid_frame', stage: 'first_frame',
      label: `${shotId} 剪輯色底`, color: solidColor(s), inputs: [], prompts: {} });
    else if (v?.first?.file) add({ ...fields, id: firstFrame, kind: 'external', stage: 'first_frame',
      label: `${shotId} 首幀`, sourceFile: v.first.file, inputs: [], prompts: {} });
    else if (firstFrame) {
      const edit = s.first_edit;
      const inputs = references(frameRefsFor(s, refs));
      if (edit) inputs.unshift(input('source', edit.frame === 'tail' ? edit.from + ':tail' : firstFrames.get(edit.from)));
      add({ ...fields, id: firstFrame, kind: edit ? 'image_edit' : 'image', stage: 'first_frame', label: `${shotId} 首幀`,
        ...(edit ? { editMode: 'edit' } : {}), inputs, prompts: languageMap((l) => imagePrompt(s, l)), negativePrompts: imageNegatives });
      // 圖片的圖號涵蓋全部附件：編輯底圖是圖1，參考圖接著排
      if (REF_NUM) noteRefs(firstFrame, inputs, () => true, (l) => imagePrompt(s, l));
    }
    const tailRefs = endMode(s) !== 'existing' && (tailFrame || !v && !textOnly(s) && videoKind(s) === 'i2v') ? references(endRefs(s)) : [];
    if (tailFrame && endMode(s) === 'existing') {
      add({ ...fields, id: tailFrame, kind: 'external', stage: 'last_frame', label: `${shotId} 尾幀`,
        sourceFile: v.last.file, inputs: [], prompts: {} });
    } else if (tailFrame) {
      add({ ...fields, id: tailFrame, kind: 'image_edit', stage: 'last_frame', label: `${shotId} 尾幀`,
        editMode: endMode(s), inputs: [input('source', firstFrame), ...tailRefs],
        prompts: languageMap((l) => lastFramePrompt(s, l)), negativePrompts: imageNegatives });
      if (REF_NUM) noteRefs(tailFrame, tasks.get(tailFrame).inputs, () => true, (l) => lastFramePrompt(s, l));
    }
    const keyframes = namedKeyframes(s).map(f => {
      const taskId = keyframeTask(s, f.id);
      const task = { ...fields, id: taskId, stage: 'keyframe', label: keyframeLabel(s, f.id), inputs: [] };
      if (f.file) add({ ...task, kind: 'external', sourceFile: f.file, prompts: {} });
      else add({ ...task, kind: 'image', prompts: languageMap(l => keyframePrompt(f, l)), negativePrompts: imageNegatives });
      return { id: f.id, use: languageMap(l => pick(f.use, l)), taskId };
    });
    const duration = Number(s.duration);
    const frameInput = (role, taskId, frame) => ({
      ...input(role, taskId),
      ...(frame ? { use: languageMap((l) => pick(frame.use, l)), ...(frame.file ? { sourceFile: frame.file } : {}) } : {}),
    });
    if (reuseClip(s)) add({ ...fields, id: video, kind: 'still_post', stage: 'video', label: `${shotId} 片段回用`,
      inputs: [{ ...input('source', `${v.from}:video`), use: languageMap((l) => pick(v.use, l)) }],
      duration, render: '回用片段', instructions: videoInputText(s), prompts: {} });
    else if (isStill(s)) add({ ...fields, id: video, kind: 'still_post', stage: 'video', label: `${shotId} 靜幀後製`,
      inputs: [frameInput('first_frame', firstFrame, v?.first)], duration, render: renderOf(s), camera: zhOf(s.camera), instructions: stillNote(s), prompts: {} });
    else {
      const generated = genLength(s);
      if (generated === null) throw new Error(`${shotId} 成片 ${duration} 秒超過工具上限 ${MAX_CLIP} 秒，請先拆鏡`);
      const kind = videoKind(s);
      const inputs = kind === 'i2v' ? [frameInput('first_frame', firstFrame, v?.first)] : [];
      if (videoUsesTail(s)) inputs.push(frameInput('last_frame', tailFrame, v?.last));
      for (const ref of videoReferenceEntries(s)) {
        const asset = ref.asset?.trim();
        const source = ref.ref || refs.find((r) => r.label === asset) || { label: asset, key: 'extra:' + asset };
        const taskId = ref.keyframe ? keyframeTask(s, ref.keyframe) : ref.file ? fileTask(ref.file) : referenceTask(source, null);
        inputs.push({ ...input('reference', taskId), ...mediaField(ref),
          ...(ref.use ? { use: languageMap((l) => pick(ref.use, l)) } : {}),
          ...(ref.ignore ? { ignore: languageMap((l) => pick(ref.ignore, l)) } : {}),
          ...(referenceSubjects(ref).length ? { subjects: referenceSubjects(ref) } : {}) });
      }
      add({ ...fields, id: video, kind: `video_${kind}`, stage: 'video', label: `${shotId} 影片`, inputs,
        ...(v?.model ? { model: v.model } : {}),
        optionalReferences: !v && !tailFrame ? tailRefs : [], prompts: languageMap((l) => videoPrompt(s, l)),
        negativePrompts: NO_NEGATIVE ? {} : languageMap((l) => videoNegative(s, l)), duration: generated ?? duration,
        audioPlan: P.audio_plan || null, nativeAudio: NATIVE_SOUND });
      // 影片的專用首尾幀走自己的欄位、不編號；參考圖依序編號
      if (VRM !== '文字') noteRefs(video, inputs, (x) => x.role === 'reference', (l) => videoPrompt(s, l));
    }
    return { id: shotId, scene: s.scene, setup: s.setup || null, render: reuseClip(s) ? '回用片段' : renderOf(s), duration, firstFrame, tailFrame,
      ...(keyframes.length ? { keyframes } : {}),
      ...((s.keyframe_review ?? ep.keyframe_review) ? {
        keyframeReview: isObj(s.keyframe_review) ? s.keyframe_review : {},
      } : {}),
      ...(frameReports.has(shotId) ? { frameChecks: frameReports.get(shotId) } : {}),
      ...(physicalByShot.get(s)?.length ? { physicalContinuity: physicalByShot.get(s) } : {}),
      ...(s.take_review ? { takeReview: s.take_review } : {}),
      ...(v ? { videoInputMode: v.mode } : {}),
      video, ...(s.tail_reason ? { tailReason: languageMap((l) => pick(s.tail_reason, l)) } : {}),
      post: postNote(s), dub: dubNote(s)||undefined, acceptance: focusOf(s, i) };
  });
  const mergeList = mergeGroups.map((g) => {
    const id = g.id + ':merged-video';
    const memberVideos = new Set(g.members.map((s) => s.id + ':video'));
    const memberRefs = g.members.flatMap(refCandidates);
    const inputs = g.references.map((r) => {
      let taskId;
      if (r.file) {
        taskId = fileTask(r.file);
      } else {
        const label = r.asset.trim();
        const ref = memberRefs.find((candidate) => candidate.label === label);
        taskId = referenceTask(ref || { label, key: 'extra:' + label }, null, true);
      }
      return { ...input('reference', taskId), ...mediaField(r), use: languageMap((l) => pick(r.use, l)),
        ...(langs.some((l) => pick(r.ignore, l)) ? { ignore: languageMap((l) => pick(r.ignore, l)) } : {}),
        ...(referenceSubjects(r).length ? { subjects: referenceSubjects(r) } : {}) };
    });
    if (new Set(inputs.map((r) => r.taskId)).size !== inputs.length) throw new Error(g.id + ' 的不同參考名稱指向同一份幀圖或檔案，請合併其用途');
    const seen = new Set();
    function checkDependency(taskId) {
      if (memberVideos.has(taskId)) throw new Error(g.id + ' 的參考圖依賴組內影片 ' + taskId + '，請用可獨立製作的首尾幀、定稿資產或 file');
      if (seen.has(taskId)) return;
      seen.add(taskId);
      for (const dep of tasks.get(taskId)?.inputs || []) checkDependency(dep.taskId);
    }
    inputs.forEach((r) => checkDependency(r.taskId));
    add({ id, kind: 'video_t2v', stage: 'video', label: g.id + ' 合併生成', mergeId: g.id, videoTool: P.video_tool, aspect, inputs,
      prompts: g.prompts, referenceTemplates: languageMap((l) => mergedPrompt(g, l, true)),
      negativePrompts: g.negativePrompts,
      duration: g.generatedDuration, audioPlan: P.audio_plan || null, nativeAudio: NATIVE_SOUND });
    promptRefs[id] = { inputs: inputs.map((x) => x.taskId), prompts: tasks.get(id).referenceTemplates };
    return { id: g.id, from: g.from, to: g.to, why: g.why, video: id, shots: g.segments, duration: g.duration,
      generatedDuration: g.generatedDuration };
  });
  // refs 也可以明寫其他鏡號。將相依項目提前，遇到循環或無對應的圖就指出來。
  const ordered = [];
  const visiting = new Set();
  const done = new Set();
  function visit(original, substitutions = null) {
    const id = substitutions?.get(original) || original;
    if (done.has(id)) return;
    if (visiting.has(id)) throw new Error(`製作任務互相依賴：${[...visiting, id].join(' → ')}`);
    const task = tasks.get(id);
    if (!task) throw new Error(`缺少製作任務：${id}`);
    visiting.add(id);
    for (const dependency of task.inputs) visit(dependency.taskId, substitutions);
    visiting.delete(id);
    done.add(id);
    if (!substitutions) ordered.push(task);
  }
  for (const id of tasks.keys()) visit(id);
  if (mergeList.length > 1) {
    // 分別可生成的兩組，仍可能互相要求對方片段的末幀。驗證同時使用所有替代影片的相依圖。
    const substitutions = new Map(mergeList.flatMap((g) => g.shots.map((s) => [s.id + ':video', g.video])));
    done.clear();
    for (const g of mergeList) visit(g.video, substitutions);
  }
  // 掛上去的每張編號素材都要在提示詞裡被指到；缺漏記下來，由建置檢查報成錯誤
  for (const [id, entry] of Object.entries(promptRefs)) {
    for (const l of langs) {
      const { missing, extra } = uncitedRefs(entry.prompts[l], entry.inputs.length);
      const lang = langs.length > 1 ? `（${T[l].name}）` : '';
      if (missing.length) citationGaps.push({ id, msg: `${lang}提示詞沒有指到第 ${missing.join('、')} 張素材（${missing.map((n) => entry.inputs[n - 1]).join('、')}）。掛上去的素材都要在提示詞裡用圖號指名，工具才知道它管什麼；不需要就從掛圖拿掉（ref_roles 填 false），需要就寫進 ref_roles、refs 或 video_inputs.references 的用途` });
      if (extra.length) citationGaps.push({ id, msg: `${lang}提示詞引用了不存在的第 ${extra.join('、')} 張素材` });
    }
  }
  const postImages = new Set(ordered.filter(t => t.stage === 'asset' && t.label.includes(' 特效設計圖（後製用）')).map(t => t.id));
  const audit = assetUsageIndex(ordered, mergeList, assetUsage, postImages);
  for (const problem of audit.problems) err('asset_usage', problem);
  return { schemaVersion: 1, clipAcceptance: 1, episode, models: productionModels(P).models,...(PLAN_MERGES&&mergeList.length?{mergeAssumption}:{}), mode: MODE, languages: langs, aspect, shots: shotList, tasks: ordered,
    assetUsage: audit.usage,
    ...(direction ? {actionDirection: direction} : {}),
    ...(choices ? {sceneDirection: choices} : {}),
    ...(supervision ? {directorSupervision: supervision} : {}),
    ...(setupViews.size ? { assetAliases } : {}),
    ...(REF_NUM ? { imageReferenceSyntax: languageMap(l => refToken('{n}', l)) } : {}),
    ...(Object.keys(promptRefs).length ? { referenceTemplates: promptRefs } : {}),
    ...(mergeList.length ? { merges: mergeList } : {}) };
}

// ---------- 重跑時保留使用者在 CSV 手填的欄位 ----------
// 腳本每次重跑都會重寫 CSV。使用者在「模型、seed、抽卡次數、驗收結果」這類欄位填的紀錄，
// 和自己加的欄位，要按鏡號（資產按編號＋類型＋語言）搬到新檔，否則改一鏡、重跑一次，紀錄就全沒了。
/**
 * 讀 CSV 文字，回傳 { rows, problem }。讀得出來但格子可能被切錯時（引號沒配對好）回傳 problem，不猜：
 * 猜錯了，後面好幾列的 seed 會被吞進同一格，重寫之後就找不回來。
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  let fresh = true; // 這一格還沒有任何字：引號只有在格子開頭才算包住整格
  let line = 1;
  let openedAt = 0;
  let multi = false; // 包在引號裡的這一格有換行
  const bad = (why) => ({ rows: [], problem: `第 ${openedAt} 行${why}，腳本分不出哪些字屬於哪一格` });
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch !== '"') {
        if (ch === '\n' || (ch === '\r' && s[i + 1] !== '\n')) { line++; multi = true; }
        f += ch;
      } else if (s[i + 1] === '"') { f += '"'; i++; } else {
        q = false;
        // 跨行的一格關上引號後，後面一定是逗號或換行；不是的話，多半是哪一格少了一個引號，把後面幾列吞進來了
        const next = s[i + 1];
        if (multi && next !== undefined && next !== ',' && next !== '\n' && next !== '\r') return bad('的引號沒有配對好');
      }
    } else if (ch === '"' && fresh) { q = true; fresh = false; openedAt = line; multi = false; }
    else if (ch === ',') { row.push(f); f = ''; fresh = true; }
    else if (ch === '\n' || ch === '\r') {
      // \r\n（Windows）、\n，和只有 \r 的換行（Mac 版 Excel 的「CSV (Macintosh)」）都算一列結束
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = ''; fresh = true; line++;
    } else { f += ch; fresh = false; } // 格子中間的引號（用 5" 螢幕看）照字面留著
  }
  if (q) return bad('有一個引號一直到檔案結尾都沒有關上');
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return { rows: rows.filter((r) => r.some((v) => v.trim() !== '')), problem: '' };
}
/**
 * 讀舊的 CSV，回傳 { table, above }；讀不懂回傳 { problem }。
 * Excel 在中文 Windows 上另存時常存成 Big5 或 GBK，UTF-8 讀不懂就換這兩種試。
 * 標題列不一定在第一列：使用者在上面插了一列說明，或排序時沒勾「有標題列」，標題列被排到中間。
 * 整個檔案裡找標題列，它上面的列也當成資料（above 是幾列），有手填紀錄的照樣按鍵搬，不會丟掉。
 */
function readCsvFile(p, mustHave) {
  const buf = fs.readFileSync(p);
  for (const enc of ['utf-8', 'big5', 'gb18030']) {
    let text;
    try { text = new TextDecoder(enc, { fatal: enc === 'utf-8' }).decode(buf); } catch { continue; }
    const { rows, problem } = parseCsv(text);
    if (problem) return { problem }; // 引號和逗號在三種編碼裡都一樣，換編碼也解不開
    const at = rows.findIndex((r) => mustHave.every((c) => r.map((h) => h.trim()).includes(c)));
    if (at >= 0) return { table: [rows[at], ...rows.slice(0, at), ...rows.slice(at + 1)], above: at };
  }
  return { problem: `找不到「${mustHave.join('、')}」這幾欄的標題列（可能被另存成別的格式）` };
}
const stamp = () => {
  const d = new Date();
  const z = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${z(d.getMilliseconds(), 3)}`;
};
const BACKUP_KEEP = 5; // 最近幾份
const BACKUP_DAYS = 7; // 另外保留最近幾個有備份的日子，每天最後一份
/**
 * 覆蓋前把舊檔複製到 out/backups/。
 * 和最新一份備份一模一樣就不再複製，免得「最近五份」全是同一個版本；
 * 除了最近五份，再留最近七個有備份的日子各自的最後一份，同一天重跑很多次也擠不掉前幾天的版本。
 * keep：這次重寫會拿掉舊檔的欄位（換了設定，舊的產生欄位不再產出）時，另外存一份「-preserved」的備份，
 * 不算在上面的份數裡，永遠不會被自動清掉：那幾欄唯一的副本就在這裡。
 */
function backup(name, keep = false) {
  const dir = path.join(outDir, 'backups');
  const base = name.replace(/\.csv$/i, '');
  // 舊版的檔名沒有毫秒；名字要整個對上，EP01-shots 的備份才不會算到 EP01-shots-removed 這類檔案
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d{8})-(\\d{6})(?:-(\\d{3}))?\\.csv$`);
  try {
    const src = fs.readFileSync(path.join(outDir, name));
    fs.mkdirSync(dir, { recursive: true });
    if (keep) {
      const dest = path.join(dir, `${base}-${stamp()}-preserved.csv`);
      fs.writeFileSync(dest, src);
      return path.relative(outDir, dest);
    }
    const list = () => fs.readdirSync(dir)
      .map((x) => [x, re.exec(x)])
      .filter(([, m]) => m)
      .map(([x, m]) => ({ x, day: m[1], key: `${m[1]}${m[2]}${m[3] || '000'}` }))
      .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0)); // 新的在前
    const latest = list()[0];
    if (latest && fs.readFileSync(path.join(dir, latest.x)).equals(src)) return path.relative(outDir, path.join(dir, latest.x));
    const dest = path.join(dir, `${base}-${stamp()}.csv`);
    fs.writeFileSync(dest, src);
    // 清掉太舊的備份；清不掉（被別的程式開著）不影響這一份已經備份好
    try {
      const all = list();
      const keep = new Set(all.slice(0, BACKUP_KEEP).map((b) => b.x));
      const days = new Set();
      for (const b of all) {
        if (days.has(b.day)) continue;
        if (days.size >= BACKUP_DAYS) break;
        days.add(b.day);
        keep.add(b.x); // 這一天最新的一份
      }
      for (const b of all) if (!keep.has(b.x)) fs.unlinkSync(path.join(dir, b.x));
    } catch {
      // 下次再清
    }
    return path.relative(outDir, dest);
  } catch {
    return '';
  }
}
/** 提示詞版本：同一份提示詞（含掛圖清單）永遠算出同一個六位碼，改了一個字就不同。 */
const promptVersion = (parts) => createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 6);
/** 一鏡的提示詞版本：首幀、尾幀、影片提示詞、負面詞、掛圖清單與影片輸入。生成秒數這類參數不算，記在「生成參數」。 */
function shotVersion(s, i) {
  const lists = referenceLists(s);
  return promptVersion([s.video_inputs ? videoInputText(s) : '', lists.frame, ...(lists.video ? [lists.video] : []), tailRefLabels(s),
    ...namedKeyframes(s).map(f => [f.id, f.file, ...langs.map(l => [pick(f.use, l), f.file ? '' : keyframePrompt(f, l)])]),
    ...langs.map((l) => [reusesLast(s) && shots[i - 1] ? T[l].reuse(shots[i - 1].id) : generatesFirst(s) ? imagePrompt(s, l) : '',
      lastFramePrompt(s, l), videoPrompt(s, l), NO_NEGATIVE ? '' : negativePrompt(s, l), generatesVideo(s) && !NO_NEGATIVE ? videoNegative(s, l) : ''])]);
}
const mergeVersion = (g, refs) => promptVersion([refs, g.prompts, g.negativePrompts]);
// 腳本產生、而且欄名會跟著設定變的欄位（提示詞語言、ref_mode、use_last_frame）。
// 換了設定之後，舊的欄名不能當成「使用者自己加的欄位」一直留下來，也不能把只有這些欄的列算成有手填紀錄。
// 要整個欄名完全相符才算：使用者自己加的「參考圖路徑」「影片提示詞（改）」不能被當成產生的欄位刪掉。
const LANG_SUFFIXES = ['', ...Object.values(T).map((x) => `（${x.name}）`)];
const SHOT_GENERATED = new Set([
  ...['首幀圖像提示詞', '尾幀提示詞（拿首幀圖做圖像編輯）', '關鍵幀圖像提示詞', '影片提示詞', '負面詞', '影片負面詞'].flatMap((b) => LANG_SUFFIXES.map((s) => b + s)),
  '關鍵幀與用途',
  '參考圖',
  '參考圖（依序上傳）',
  '幀圖製作用參考圖（依序上傳）',
  '幀圖製作用參考圖',
  '影片製作用參考圖（依序上傳）',
  '影片製作用參考圖',
  '影片輸入模式',
  '影片掛圖與用途',
]);
/**
 * 把讀進來的表轉成物件。
 * - 沒有欄名、但有內容的欄，補一個名字（「欄位43」），裡面的字才不會在重跑時不見。
 * - 欄名重複的（自己又加了一欄「備註」），後面的加上「(2)」，兩欄的內容都留著。
 * 補的名字不能撞到表裡本來就有的欄名（使用者自己有一欄叫「備註(2)」或「欄位43」），撞到就往下數。
 */
function csvObjects(table) {
  const width = Math.max(0, ...table.map((r) => r.length));
  const raw = Array.from({ length: width }, (_, i) => String(table[0][i] ?? '').trim());
  const taken = new Set(raw.filter(Boolean));
  const used = new Set();
  const head = raw.map((name, i) => {
    let n = name;
    const made = !n; // 腳本補的名字：表裡任何地方本來就有同名的欄都要避開
    if (made) {
      if (!table.slice(1).some((r) => String(r[i] ?? '').trim() !== '')) return '';
      n = `欄位${i + 1}`;
    }
    let out = n;
    for (let k = 2; used.has(out) || ((made || out !== n) && taken.has(out)); k++) out = `${n}(${k})`;
    used.add(out);
    return out;
  });
  return {
    head: head.filter(Boolean),
    objs: table.slice(1).map((r) => Object.fromEntries(head.map((c, i) => [c, r[i] ?? '']).filter(([c]) => c))),
  };
}
/**
 * 把舊檔的手填紀錄搬到新的 rows。只算出要寫的內容，不寫檔：寫檔的順序由 writeCsv 決定。
 * opt.keys：對應同一列用的欄位；opt.manual：腳本留空給使用者填的欄位；
 * opt.generated：腳本產生、欄名會變的欄位（完整欄名）；
 * opt.loose：主鍵對不上時退一步用的欄位（資產換了提示詞語言，「語言」那一欄就變了）；
 * opt.norm：比對前先整理某一欄的值（資產的「類型」拿掉會跟著別的設定變的「（由 X 改）」）；
 * opt.isUserCol(欄名, 舊檔的欄名, 新檔的欄名)：和產生的欄位同名、這次卻不產出的欄，是不是使用者自己加的；
 * opt.gone：對不上的紀錄怎麼說（「已經不在分鏡裡」）。
 * - 舊檔有、新檔沒有的欄位（使用者自己加的、沒有欄名的）也保留，排在最後。
 * - 和腳本產生的欄位同名、這次卻不產出的欄：使用者自己加的（例如「參考圖」）改名成「參考圖（手填）」保留；
 *   其餘是換設定前的提示詞，不搬，舊檔另外留一份不會被清掉的備份。
 * - 同一個鍵有好幾列紀錄（使用者複製一列來記第二次抽卡），每一列都保留，接在一起。
 * - 已經不在新檔裡的列（鏡頭刪了或改了鏡號），有手填紀錄的移到「<檔名>-removed.csv」；鍵回來了，再從那裡搬回來。
 * - 已移除檔裡和舊檔一模一樣的紀錄（上一次寫到一半失敗留下的）不重複算。
 */
function mergeCsv(name, rows, opt) {
  const p = path.join(outDir, name);
  const stem = name.replace(/\.csv$/i, '');
  const englishRemoved = `${stem}-removed.csv`;
  const legacyRemoved = `${stem}-已移除.csv`;
  const removedName = fs.existsSync(path.join(outDir, englishRemoved)) || !fs.existsSync(path.join(outDir, legacyRemoved))
    ? englishRemoved : legacyRemoved;
  const removedPath = path.join(outDir, removedName);
  const res = {
    rows, removedName, notes: [], oldExists: fs.existsSync(p), removedExists: fs.existsSync(removedPath),
    unreadable: '', unreadableWhy: '', hadData: false, dropped: [], before: null, after: null,
  };
  if (!res.oldExists && !res.removedExists) return res;
  const head = [...rows[0]];
  const read = (file, label) => {
    const got = readCsvFile(file, opt.keys);
    if (got.problem) {
      res.unreadable = label;
      res.unreadableWhy = got.problem;
      return null;
    }
    return { ...csvObjects(got.table), above: got.above };
  };
  let old = { head: [], objs: [], above: 0 };
  if (res.oldExists && !(old = read(p, name))) return res;
  let rem = { head: [], objs: [], above: 0 };
  if (res.removedExists && !(rem = read(removedPath, removedName))) return res;
  const generated = opt.generated || new Set();
  const names = new Set([...head, ...old.head, ...rem.head]);
  const renamed = new Map(); // 使用者的欄 → 「X（手填）」
  const adopt = (t, isOld) => {
    const clash = t.head.filter((c) => generated.has(c) && !head.includes(c));
    const mine = clash.filter((c) => opt.isUserCol?.(c, t.head, head));
    if (isOld) res.dropped.push(...clash.filter((c) => !mine.includes(c))); // 換設定前的提示詞欄
    if (!mine.length) return t;
    for (const c of mine) {
      if (renamed.has(c)) continue;
      let n = `${c}（手填）`;
      for (let k = 2; names.has(n); k++) n = `${c}（手填）(${k})`;
      names.add(n);
      renamed.set(c, n);
    }
    const to = (c) => (mine.includes(c) ? renamed.get(c) : c);
    return { ...t, head: t.head.map(to), objs: t.objs.map((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [to(k), v]))) };
  };
  old = adopt(old, true);
  rem = adopt(rem, false);
  const extra = [...new Set([...old.head, ...rem.head])].filter((c) => !head.includes(c) && !generated.has(c));
  const keep = [...opt.manual.filter((c) => head.includes(c)), ...extra];
  const norm = (c, v) => (opt.norm?.[c] ? opt.norm[c](String(v ?? '').trim()) : String(v ?? '').trim());
  const keyOf = (o, cols = opt.keys) => cols.map((c) => norm(c, o[c])).join('|');
  const filled = (o) => keep.some((c) => String(o[c] ?? '').trim() !== '');
  const sig = (o) => [keyOf(o), ...keep.map((c) => String(o[c] ?? '').trim())].join('\u0000');
  const oldRecs = old.objs.filter(filled);
  const oldSigs = new Set(oldRecs.map(sig));
  // 有手填紀錄的列：舊檔的排前面，已移除檔的接在後面
  const records = [
    ...oldRecs.map((o) => ({ o, from: 'old' })),
    ...rem.objs.filter(filled).filter((o) => !oldSigs.has(sig(o))).map((o) => ({ o, from: 'removed' })),
  ];
  res.hadData = oldRecs.length > 0;
  const body = rows.slice(1);
  const rowKey = (r, cols) => cols.map((c) => norm(c, r[head.indexOf(c)])).join('|');
  const matched = body.map(() => []);
  const used = new Set();
  const group = (pick) => {
    const m = new Map();
    records.forEach((rec, j) => {
      if (used.has(j)) return;
      const k = pick(rec);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(j);
    });
    return m;
  };
  const byKey = group((rec) => keyOf(rec.o));
  body.forEach((r, n) => {
    for (const j of byKey.get(rowKey(r, opt.keys)) || []) {
      if (used.has(j)) continue;
      matched[n].push(records[j]);
      used.add(j);
    }
  });
  // 主鍵對不上時，退一步用 opt.loose：新檔只有一列、剩下的紀錄也全是同一個主鍵（可以是好幾列），才搬過去
  if (opt.loose) {
    const newCount = new Map();
    for (const r of body) newCount.set(rowKey(r, opt.loose), (newCount.get(rowKey(r, opt.loose)) || 0) + 1);
    const left = group((rec) => keyOf(rec.o, opt.loose));
    body.forEach((r, n) => {
      if (matched[n].length) return;
      const k = rowKey(r, opt.loose);
      const js = left.get(k);
      if (!js || newCount.get(k) !== 1 || new Set(js.map((j) => keyOf(records[j].o))).size !== 1) return;
      for (const j of js) {
        matched[n].push(records[j]);
        used.add(j);
      }
    });
  }
  const newHead = [...head, ...extra];
  const out = [];
  const multi = [];
  const stale = [];
  let restored = 0;
  body.forEach((r, n) => {
    if (!matched[n].length) {
      out.push([...r, ...extra.map(() => '')]);
      return;
    }
    if (matched[n].length > 1) multi.push(rowKey(r, opt.keys).split('|')[0]);
    for (const rec of matched[n]) {
      const row = [...r, ...extra.map(() => '')];
      for (const c of keep) {
        const i = newHead.indexOf(c);
        if (i >= 0 && !String(row[i] ?? '').trim()) row[i] = rec.o[c] ?? '';
      }
      // 照舊提示詞生成的素材：手填的「生成用提示詞版本」和這次算出來的不同。測試變體本來就和定案的不同，不算
      if (opt.version) {
        const [now, used] = opt.version.map((c) => String(row[newHead.indexOf(c)] ?? '').trim());
        if (used && now && used !== now && !String(rec.o['測試變體'] ?? '').trim()) stale.push(rowKey(r, opt.keys).split('|')[0]);
      }
      out.push(row);
      restored++;
    }
  });
  // 對不上的紀錄移到已移除檔，不丟掉
  const orphans = records.filter((_, j) => !used.has(j));
  const newlyRemoved = orphans.filter((x) => x.from === 'old');
  const comingBack = records.filter((x, j) => used.has(j) && x.from === 'removed');
  const removedText = (list) => {
    const cols = [...new Set([...opt.keys, ...list.flatMap((x) => Object.keys(x.o))])];
    return csv([cols, ...list.map((x) => cols.map((c) => x.o[c] ?? ''))]);
  };
  // 寫檔的順序（writeCsv）：before 在主檔之前寫，after 在主檔寫成功之後才寫。
  // 要離開主檔的紀錄先進已移除檔；要搬回主檔的紀錄，等主檔寫好了才從已移除檔拿掉。
  // 任何一步失敗，每一筆紀錄都至少還在一個檔案裡；兩邊都有的，下次重跑由上面的 oldSigs 去重。
  const final = orphans.length ? { text: removedText(orphans) } : res.removedExists ? { drop: true } : null;
  if (newlyRemoved.length) {
    res.before = { text: removedText([...orphans, ...comingBack]) };
    if (comingBack.length) res.after = final;
  } else {
    res.after = final;
  }
  if (res.hadData || restored) {
    res.notes.push(res.hadData ? `搬回 ${restored} 列手填的紀錄` : `從 ${removedName} 搬回 ${restored} 列紀錄`);
    if (multi.length) res.notes.push(`${[...new Set(multi)].join('、')} 有不只一列紀錄，每一列都保留了`);
    if (stale.length) res.notes.push(`${[...new Set(stale)].join('、')} 的「生成用提示詞版本」和這次的「提示詞版本」不同：提示詞改過，這些素材是照舊提示詞生成的，看驗收結果決定要不要重生`);
    if (extra.length) res.notes.push(`保留自己加的欄位：${extra.join('、')}`);
    if (newlyRemoved.length) {
      res.notes.push(`${newlyRemoved.length} 列${opt.gone}（${[...new Set(newlyRemoved.map((x) => keyOf(x.o).split('|')[0]))].join('、')}），紀錄移到 ${removedName}`);
    }
  }
  for (const [from, to] of renamed) res.notes.push(`「${from}」和腳本產生的欄位同名，改名成「${to}」保留`);
  if (res.dropped.length) {
    res.notes.push(`設定換了（提示詞語言、參考圖模式、尾幀或影片負面詞），舊檔的「${res.dropped.join('、')}」這次不再產出，沒有搬過來；那幾欄裡如果有自己寫的字，在下面這份備份裡`);
  }
  if (old.above) {
    const n = old.objs.slice(0, old.above).filter(filled).length;
    res.notes.push(n
      ? `舊檔的標題列不在第一列（可能是排序時把它排到下面了），上面 ${old.above} 列裡有 ${n} 列手填紀錄，照樣按${opt.keys[0]}搬了`
      : `舊檔標題列上面的 ${old.above} 列沒有手填紀錄，沒有搬過來`);
  }
  res.rows = [newHead, ...out];
  return res;
}
/** 用寫入模式試開一次：檔案在 Excel 裡開著、或被設成唯讀時，在動任何檔案之前就知道寫不進去。 */
function probeWrite(p) {
  if (!fs.existsSync(p)) return null;
  try {
    fs.closeSync(fs.openSync(p, 'r+'));
    return null;
  } catch (e) {
    return e;
  }
}
/**
 * 搬回手填紀錄後寫出 CSV。順序：
 * 1. 試開主檔和已移除檔，寫不進去就什麼都不動。
 * 2. 舊檔內容會變時先備份；舊檔有手填紀錄、卻備份不起來，就不寫。舊檔有欄位這次不搬時，另外留一份不會被清掉的備份。
 *    已移除檔要改寫或刪掉時，也先備份。
 * 3. 寫已移除檔的 before（要離開主檔的紀錄先放進去），再寫主檔，主檔寫成功才寫 after（或刪掉已移除檔）。
 * 舊檔或已移除檔讀不懂（編碼不對、引號沒配對好、找不到標題列）時不覆蓋，請使用者處理。
 */
function writeCsv(name, rows, opt) {
  const p = path.join(outDir, name);
  let m;
  try {
    m = mergeCsv(name, rows, opt);
  } catch (e) {
    writeFailed.push({
      name,
      msg: isLocked(e)
        ? `${LOCKED_MSG}。這次連舊檔都讀不到，為了不蓋掉你手填的紀錄，這個檔案沒有更新`
        : `讀不到舊檔：${e.message}。為了不蓋掉手填的紀錄，這個檔案沒有更新`,
    });
    return null;
  }
  if (m.unreadable) {
    writeFailed.push({
      name,
      msg: `讀不懂 ${m.unreadable}：${m.unreadableWhy}。為了不蓋掉裡面手填的紀錄，${name} 這次沒有更新：在 Excel 裡打開 ${m.unreadable}，檢查那幾列、另存成「CSV UTF-8」，或把它移到別的資料夾（腳本會重新產生），再跑一次`,
    });
    return null;
  }
  const removedPath = path.join(outDir, m.removedName);
  const touchRemoved = !!(m.before || m.after);
  for (const [who, e] of [[name, probeWrite(p)], [m.removedName, touchRemoved ? probeWrite(removedPath) : null]]) {
    if (!e) continue;
    const why = isLocked(e) ? LOCKED_MSG : `寫不進去：${e.message}`;
    writeFailed.push({
      name,
      msg: who === name
        ? `${why}。手填的紀錄都還在原本的檔案裡，這次沒有動`
        : `${who} ${why.replace(/^寫不進去：這個檔案/, '寫不進去：它')}。為了不弄丟紀錄，${name} 這次也沒有更新`,
    });
    return null;
  }
  const text = csv(m.rows);
  let b = '';
  if (m.oldExists) {
    let same = false;
    try {
      same = fs.readFileSync(p).equals(Buffer.from(text, 'utf8'));
    } catch {
      // 讀不到就照樣備份
    }
    if (!same) {
      // 舊檔有欄位這次不搬：那幾欄唯一的副本在備份裡，存成不會被清掉的「-preserved」
      b = backup(name, m.dropped.length > 0);
      if (!b && (m.hadData || m.dropped.length)) {
        writeFailed.push({ name, msg: `舊檔有手填的紀錄或這次不搬的欄位，但備份不起來（out/backups 建不起來或寫不進去），為了保險這次沒有更新` });
        return null;
      }
    }
  }
  if (m.removedExists && touchRemoved && !backup(m.removedName)) {
    writeFailed.push({ name, msg: `${m.removedName} 要改寫，但備份不起來（out/backups 建不起來或寫不進去），為了保險 ${name} 這次也沒有更新` });
    return null;
  }
  if (m.before && !write(m.removedName, m.before.text)) return null; // 什麼都還沒動
  const done = write(name, text);
  if (!done) return null; // 要離開主檔的紀錄已經在已移除檔裡，舊的主檔在 out/backups/；下次重跑會去重
  if (m.before) written.push(path.join(outDir, m.removedName));
  if (m.after?.text != null) {
    try {
      writeText(removedPath, m.after.text);
      if (!m.before) written.push(removedPath);
    } catch {
      // 不算失敗：紀錄都在，只是已移除檔多了已經搬回主檔的幾列
      m.notes.push(`${m.removedName} 沒有更新（可能被別的程式開著），已經搬回主檔的紀錄下次重跑會自動從那裡清掉`);
    }
  } else if (m.after?.drop) {
    try {
      removeFile(removedPath);
    } catch {
      m.notes.push(`${m.removedName} 刪不掉（可能被別的程式開著），裡面的紀錄都已經搬回主檔，下次重跑會再清一次`);
    }
  }
  if (m.notes.length) {
    if (b) m.notes.push(`舊檔備份在 ${b}${m.dropped.length ? '（不會被自動清掉）' : ''}`);
    csvNotes.push(`${name}：${m.notes.join('；')}`);
  }
  return done;
}
// 生成紀錄：哪一天、在哪個平台（端點）、用哪個模型與參數、照哪一版提示詞生成，測試的是哪個變體，結果與失敗原因
const SHOT_MANUAL = ['生成日期', '平台', '模型', 'seed', '生成參數', '生成用提示詞版本', '測試變體', '抽卡次數', '採用版本', '驗收結果', '失敗原因', '備註'];
const ASSET_MANUAL = ['生成日期', '平台', '模型', 'seed', '生成用提示詞版本', '定稿檔名', '備註'];
// 提示詞版本：腳本按這一列的提示詞算出來，提示詞一改就變。重跑時拿它和手填的「生成用提示詞版本」比，找出照舊提示詞生成的素材
const VERSION_COLS = ['提示詞版本', '生成用提示詞版本'];
const REF_COLS = ['參考圖', '參考圖（依序上傳）'];
const langSuffixOf = (c) => LANG_SUFFIXES.find((s) => s && c.endsWith(s)) || '';
/**
 * 和產生的欄位同名、這次卻不產出的欄，什麼時候確定是使用者自己加的：舊檔裡同時有一個不能和它並存的產生欄位。
 * - 參考圖欄一次只會產生其中一個名字；舊檔已經有這次產生的那一個，另一個就是使用者的。
 * - 提示詞欄整份都沒有語言字尾（單一語言），或整份都有（雙語）；舊檔裡這次產生的欄和它一個有字尾、一個沒有，
 *   它就是使用者的（雙語專案裡自己加的「影片提示詞」）。
 * 其他情況（關掉尾幀、換了提示詞語言或參考圖模式）都是換設定前的提示詞。
 */
function shotUserCol(c, oldHead, head) {
  if (REF_COLS.includes(c)) return head.some((h) => REF_COLS.includes(h) && oldHead.includes(h));
  if (!/提示詞|負面詞/.test(c)) return false;
  const shared = head.filter(h => SHOT_GENERATED.has(h) && /提示詞|負面詞/.test(h) && oldHead.includes(h));
  return shared.some(h => Boolean(langSuffixOf(h)) !== Boolean(langSuffixOf(c)));
}
const SHOT_CSV = { keys: ['鏡號'], manual: SHOT_MANUAL, generated: SHOT_GENERATED, isUserCol: shotUserCol, gone: '已經不在分鏡裡', version: VERSION_COLS };
const MERGE_MANUAL = [...SHOT_MANUAL, '來源影片', '實際切點（秒）', '採用鏡號', '重生鏡號', '剪輯備註'];
const MERGE_CSV = { keys: ['組號', '首鏡', '末鏡'], manual: MERGE_MANUAL, generated: SHOT_GENERATED,
  isUserCol: shotUserCol, gone: '已經不在合併生成清單裡', version: VERSION_COLS };
const ANIMATIC_CSV = { keys: ['鏡號'], manual: [], gone: '已經不在分鏡裡' };
// 類型裡的「（由 C01-a 改）」會跟著別的設定變（前面插了一個造型、場景的 space 改了一個字），比對時不算，
// 不然正常改設定檔，定稿檔名就會被當成「不在資產清單裡」搬走
const ASSET_CSV = {
  keys: ['編號', '類型', '語言'], loose: ['編號', '類型'], manual: ASSET_MANUAL, version: VERSION_COLS,
  norm: { 類型: (v) => v.replace(/（由 .+ 改）$/, '') },
  gone: '已經不在資產清單裡（資產刪了、改了編號，或狀態改了名字）',
};

const lenText = EP_LEN ? (EP_LEN[0] === EP_LEN[1] ? EP_LEN[0] + ' 秒' : `${EP_LEN[0]} 到 ${EP_LEN[1]} 秒`) : '';
/** 設定表的「參考圖模式」：照正在用的指稱寫法（影片的那一列用 asVideoRefs 包起來）。 */
function refModeText(rm, max = REF_MAX) {
  if (rm === '混合') return `混合（外貌照文字完整寫，再標上「${langs.map((l) => T[l].refSee(refToken(1, l)).trim()).join('」「')}」這類編號；有掛圖就照分鏡表列的順序上傳${max ? `，一次最多 ${max} 張` : ''}，沒掛圖文字也完整）`;
  if (rm === '參考圖') return `參考圖（提示詞用「${langs.map((l) => refToken(1, l)).join('」「')}」這類編號指向參考圖，每一鏡依分鏡表列的順序上傳${max ? `，一次最多 ${max} 張` : ''}）`;
  return '文字（外貌與造型完整寫進每一鏡的提示詞，參考圖是加強）';
}
// 文字生影片的影片提示詞另有寫法（video_ref_mode、video_ref_syntax 和首幀的不一樣）：設定表另列一行，清單標出兩種編號
const VIDEO_REFS_OWN = VIDEO_REFS_USED && (VRM !== RM || JSON.stringify(VIDEO_SYNTAX ?? null) !== JSON.stringify(P.ref_syntax ?? null));
/** 參考圖清單說明裡「提示詞裡的圖N」：首幀與影片的寫法不一樣時兩種都列。 */
const refNamesN = (l) => [...new Set([RM !== '文字' ? refToken(1, l) : '', VIDEO_REFS_OWN && VRM !== '文字' ? asVideoRefs(() => refToken(1, l)) : ''].filter(Boolean))]
  .map((x) => x.replace(/1/, 'N'));
/**
 * 設定表的「工具限制」：工具未定時不套用任何限制；定了就逐項列出做不好的（false，腳本會檢查）、做得到的（true）與還沒填的，
 * 「{"text": true}」和全部做得到、全部沒填看起來才不會一樣。
 */
function toolLimitText() {
  if (!TOOL_SET) return '未套用（工具未定，提示詞照故事需要寫完整；定了工具再填 tool_limits 與秒數、長度上限）';
  const items = (f) => Object.entries(TL_KEYS).filter(([k]) => (k !== 'multi_shot_reference' || TL[k] != null) && f(TL[k])).map(([, n]) => n);
  const weak = items((x) => x === false);
  const ok = items((x) => x === true);
  const unset = items((x) => x !== true && x !== false && !(PLAN_MERGES && x==='plan'));
  const nums = [
    HAS_CLIP ? `單次秒數 ${RANGE ? `${RANGE[0]} 到 ${RANGE[1]}` : CLIPS.join(' / ')}` : '',
    PLAN_MERGES ? '多鏡試排，參考圖預算和切鏡能力未核實' : '',
    customMergeClips && validMergeClips ? '合併生成秒數 ' + (mergeRange ? mergeRange.join(' 到 ') : orderedMergeLengths.join(' / ')) : '',
    Object.keys(LIMITS).length ? '提示詞長度上限' : '',
    P.video_ref_max != null && REF_MAX ? '圖像參考圖最多 ' + REF_MAX + ' 張' : LIST_NUM && REF_MAX ? `參考圖最多 ${REF_MAX} 張` : '',
    P.video_ref_max != null ? '影片加掛參考圖最多 ' + VIDEO_REF_MAX + ' 張' : '',
  ].filter(Boolean);
  return [
    ...nums,
    weak.length ? `工具做不好：${weak.join('、')}` : '',
    ok.length ? `做得到：${ok.join('、')}` : '',
    unset.length ? `還沒填：${unset.join('、')}${P.tool_limits == null ? '（見檢查結果）' : '（不限制）'}` : '',
  ].filter(Boolean).join('；');
}
const minSec = (sec) => {
  const r = Math.round(sec); // 先取整數再拆分，119.6 秒才不會變成「1 分 60 秒」
  return r >= 60 ? `${Math.floor(r / 60)} 分 ${r % 60} 秒` : `${r} 秒`;
};

// ---------- settings.md / assets.csv（只檢查分集劇本時不寫） ----------
function outputLink(file) {
  const link = path.relative(outDir, file);
  return path.isAbsolute(link) ? pathToFileURL(file).href : link.split(path.sep).map(encodeURIComponent).join('/');
}
const settingsName = profile === undefined ? 'settings.md' : `${EP_ID}-settings.md`;
function settingsReference() {
  if (!usesSharedSettings) return `設定表與資產提示詞見 ${settingsName}`;
  const settings = path.join(episodeLayout.sharedOut, 'settings.md');
  const assetTable = path.join(episodeLayout.sharedOut, 'assets.csv');
  if (sharedTablesReady) {
    return `查閱[共用設定表](${outputLink(settings)})及[共用資產提示詞](${outputLink(assetTable)})`;
  }
  return `參考[共用設定](${outputLink(episodeLayout.bible)})，可單獨建置此設定檔以匯出共用設定表及資產提示詞`;
}
if (!workbenchLinkDir && !usesSharedSettings && scriptText == null && (profile === undefined || (!epBlocked && EP_ID))) {
  const L = [];
  L.push(`# ${P.title || '未命名專案'}　設定表`, '');
  L.push('## 本次參數', '');
  L.push(table(['項目', '內容'], [
    ['形式', FORMAT],
    ...(P.medium ? [['媒材', P.medium]] : []),
    ['畫幅', P.aspect ? `${P.aspect}（在生成工具裡選，提示詞不含畫幅）` : ''],
    ['圖像工具', P.image_tool || '未定'],
    ['影片工具', P.video_tool || '未定'],
    ['工具限制', toolLimitText()],
    ['影片生成方式', MODE === 'i2v' ? '圖生影片（先出首幀圖）' : TEXT_ONLY
      ? '純文字生影片（影片提示詞描述外貌、場景與動作）'
      : '參考生影片（影片提示詞配合指定參考素材）'],
    ...(shots.some(s => s.video_inputs?.mode === 'first_last')
      ? [['首尾幀', `本集 ${shots.filter(s => s.video_inputs?.mode === 'first_last').length} 鏡指定首尾幀`]]
      : MODE === 'i2v' && USE_LAST ? [['首尾幀', '預設使用，逐鏡設定優先']] : []),
    ['聲音方案', P.audio_plan ? `${P.audio_plan}${{ 原生音效: '（環境音與音效由影片工具生成，台詞之後另外配音、對口型）', 原生音訊: '（台詞、環境音與音效都由影片工具生成）' }[P.audio_plan] || ''}` : ''],
    ['提示詞語言', langs.map((l) => T[l].name).join('＋')],
    ['參考圖模式', refModeText(RM)],
    ...(VIDEO_REFS_OWN ? [['影片提示詞的參考圖模式', asVideoRefs(() => refModeText(VRM, VIDEO_REF_MAX))]] : []),
    ['單次可生成秒數', RANGE ? `${RANGE[0]} 到 ${RANGE[1]}` : CLIPS.length ? CLIPS.join(' / ') : '未填'],
    ...(EP_LEN ? [['單集長度', lenText]] : []),
    ...(P.narration ? [['旁白', P.narration]] : []),
    ...(show(P.narrator_voice) ? [['旁白的聲線', show(P.narrator_voice)]] : []),
    ...(P.music ? [['配樂方向', P.music]] : []),
    ...(IMAGE_SUFFIX ? [['圖像提示詞最後的參數', `\`${IMAGE_SUFFIX}\`（待生成幀圖與本集九宮格）`]] : []),
    ...(ASSET_SUFFIX ? [['資產圖最後的參數', `\`${ASSET_SUFFIX}\``]] : []),
    ...(show(VIDEO_SUFFIX) ? [['影片提示詞最後的短指令', `${show(VIDEO_SUFFIX)}${P.video_suffix == null ? `（${P.video_tool} 會自己切鏡頭，預設加上；不要就填 "video_suffix": ""）` : ''}`]] : []),
    ...(NATIVE_SOUND && show(AUDIO_SUFFIX) ? [['聲音的短指令', `${show(AUDIO_SUFFIX)}${P.audio_suffix == null ? '（預設加上，配樂剪接時統一鋪；不要就填 "audio_suffix": ""）' : ''}`]] : []),
    ...(MODE === 'i2v' ? [['一致性提醒', P.consistency_line === false ? '關掉' : `每一鏡的影片提示詞都會加上「${T[langs[0]].keep(true)}」（沒有人入鏡時改成畫面裡的東西）`]] : []),
  ]), '');
  if (Array.isArray(bible.pending) && bible.pending.length) {
    L.push('## 待確認設定', '', '以下是原文沒寫、先補上的暫定值。要改請直接說，改一處所有鏡頭會一起更新。', '');
    for (const p of bible.pending) L.push(`- ${p}`);
    L.push('');
  }
  L.push('## 角色', '');
  // 聲線：角色的、各形態自己的，以及工具裡選定的音色（voice_ref）
  const voiceCell = (c, vs) => [show(c.voice), ...vs.filter((v) => show(v.voice)).map((v) => `${v.id}：${show(v.voice)}`), c.voice_ref ? `音色：${c.voice_ref}` : ''].filter(Boolean).join('<br>');
  const hasVoice = charList.some(({ c, vs }) => voiceCell(c, vs));
  L.push(table(['編號', '名稱', '短稱', '固定外貌', '辨識特徵', '造型變體', ...(hasVoice ? ['聲線'] : [])], charList.map(({ c, vs }) => {
    const extra = [kindOf(c) !== '人' ? kindOf(c) : '', c.mouthless ? '沒有嘴' : ''].filter(Boolean).join('，');
    return [
      c.id, `${c.name || ''}${extra ? `（${extra}）` : ''}`, show(c.tag), show(c.look), show(c.marks),
      vs.map((v) => {
        const own = kindOfForm(c, v) !== kindOf(c) ? `類型：${kindOfForm(c, v)}` : '';
        const desc = [own, show(v.look) ? `外貌：${show(v.look)}` : '', show(v.tag) ? `短稱：${show(v.tag)}` : '', show(v.outfit), show(v.state)].filter(Boolean).join('；');
        return `${v.id}${v.label ? `（${v.label}）` : ''}${desc ? `：${desc}` : ''}`;
      }).join('<br>'),
      ...(hasVoice ? [voiceCell(c, vs)] : []),
    ];
  })), '');
  // 文字色票從設定取材，方便核對母圖角落的無字色塊與逐鏡採用的顏色。
  const COLOR_RE = {
    zh: /黑|白|灰|銀|金(?!屬)|紅|橙|橘|黃(?!昏)|綠|青(?!年|春|少)|藍|紫|粉|棕|褐|咖啡|栗|米色|米白|杏|象牙|墨|赭|琥珀|香檳|駝色|卡其|奶油|玫瑰|珊瑚|薄荷|靛|胭脂|燕麥|焦糖|奶茶|摩卡|可可|沙色|古銅|銅色|芥末|橄欖|藕色|藕荷|亞麻色|蜜色|小麥色|鐵鏽|[深淺]色/,
    en: /\b(black|white|grey|gray|silver|gold(en)?|red|orange|yellow|green|teal|blue|navy|purple|violet|pink|brown|chestnut|auburn|blonde?|beige|ivory|cream|tan|crimson|scarlet|maroon|olive|charcoal|burgundy|khaki|copper|ginger|platinum|champagne|camel|coral|mint|indigo|lavender|mustard|rust|emerald|jade|amber|oatmeal|caramel|mocha|cocoa|taupe|sand|sandy|bronze|mahogany|wine|plum|magenta|turquoise|cyan|sage|slate|ecru|ochre|peach|salmon|mauve|lilac|cobalt|russet|tawny)\b/i,
  };
  const SKIN_RE = /膚|\b(skin|complexion)\b/i;
  const swatchRows = charList.filter(({ c }) => !groupOf(c)).flatMap(({ c, vs }) => vs.filter((v) => PERSON_KINDS.has(kindOfForm(c, v))).map((v) => {
    const cells = [[], [], []];
    for (const l of langs) {
      const look = clausesOf(lookOf(c, v, l), l);
      const add = (k, xs) => { const t = xs.join(l === 'en' ? '; ' : '、'); if (t && !cells[k].includes(t)) cells[k].push(t); };
      add(0, look.filter((x) => HAIR_RE.test(x) && COLOR_RE[l].test(x)));
      add(1, [...look, ...clausesOf(charDetail(c, v, l), l), ...clausesOf(pick(v.detail, l), l)].filter((x) => SKIN_RE.test(x)));
      add(2, clausesOf(pick(v.outfit, l), l).filter((x) => COLOR_RE[l].test(x)));
    }
    return [`${v.id}${v.label ? `（${v.label}）` : ''}`, ...cells.map((x) => x.join('<br>') || '—')];
  }));
  if (swatchRows.some((r) => r.slice(1).some((x) => x !== '—'))) {
    L.push('## 色票', '', '從外貌與服裝的描述挑出寫了顏色的句子，供定稿時核對角色母圖的無字色塊與各鏡的髮色、膚色及服裝顏色。逐鏡裁取角色單圖時把色塊與基準線留在母圖上。「—」表示描述裡沒寫顏色，需固定時補進 look、detail 或 outfit。', '');
    L.push(table(['造型', '髮色', '膚色', '服裝的顏色'], swatchRows), '');
  }
  L.push('## 場景', '');
  const hasPalette = [...scenes.values()].some((s) => show(s.palette));
  // 環境的動態與環境聲填 false 是刻意關掉，表上寫「關掉」
  const showOff = (v) => (v === false ? '關掉' : show(v));
  const hasAmbient = [...scenes.values()].some((s) => showOff(s.ambient));
  const hasAmbSound = [...scenes.values()].some((s) => showOff(s.ambient_sound));
  L.push(table(['編號', '名稱', '空間', '光線', '時間／天氣', ...(hasPalette ? ['色彩'] : []), ...(hasAmbient ? ['環境的動態'] : []), ...(hasAmbSound ? ['環境聲'] : [])], [...scenes.values()].map((s) => [
    s.id, s.name || '', show(s.space), show(s.light), show(s.time), ...(hasPalette ? [show(s.palette)] : []),
    ...(hasAmbient ? [showOff(s.ambient)] : []), ...(hasAmbSound ? [showOff(s.ambient_sound)] : []),
  ])), '');
  if (propDefs.size) {
    L.push('## 道具', '');
    const stList = (d) => Object.entries(d.states && typeof d.states === 'object' ? d.states : {}).map(([k, sv]) => `${k}：${show(sv)}`).join('<br>');
    const hasStates = [...propDefs.values()].some((p) => stList(p));
    L.push(table(['編號', '名稱', '固定描述', ...(hasStates ? ['狀態'] : [])], [...propDefs.values()].map((p) => [
      p.id, p.name || '', show(p.desc), ...(hasStates ? [stList(p)] : []),
    ])), '');
  }
  if (fxDefs.size) {
    const stList = (d) => Object.entries(d.states && typeof d.states === 'object' ? d.states : {}).map(([k, sv]) => `${k}：${show(sv)}`).join('<br>');
    L.push('## 特效', '', '「在哪裡做」是後製的特效不會進提示詞：生成時在畫面上替它留位置，剪接時再加。', '');
    // 分狀態的發光與動態：沒列的狀態用整段的 light／motion；空字串表示這個狀態不發光、不動
    const byState = (f, key) => [
      show(f[key]),
      ...Object.entries(f[`${key}_states`] && typeof f[`${key}_states`] === 'object' ? f[`${key}_states`] : {}).map(([k, sv]) => `${k}：${show(sv) || (key === 'light' ? '不發光' : '不動')}`),
    ].filter(Boolean).join('<br>');
    L.push(table(['編號', '名稱', '外觀', '狀態', '怎麼動', '照亮周圍', '在哪裡做'], [...fxDefs.values()].map((f) => [
      f.id, f.name || '', show(f.desc), stList(f), byState(f, 'motion'), byState(f, 'light'), MAKES.includes(f.make) ? f.make : '生成',
    ])), '');
  }
  L.push('## 風格鎖定句', '', ...langs.map((l) => code(pick(P.style_lock, l))), '');
  if (langs.some((l) => pick(P.negative_global, l))) {
    L.push('## 通用負面詞', '', '貼在工具的負面提示詞欄位，整個專案共用。', '', ...langs.map((l) => code(pick(P.negative_global, l))), '');
  }
  if (HAS_VIDEO_NEG) {
    L.push('## 影片負面詞', '', '貼在影片工具的負面提示詞欄位，已經包含通用負面詞；首幀與尾幀用上面的通用負面詞。', '', ...langs.map((l) => code(joinC([pick(P.negative_global, l), pick(P.negative_video, l)], l))), '');
  }
  if (assets.length) L.push('## 資產提示詞', '');
  let last = '';
  for (const a of assets) {
    const h = `### ${a.id}　${a.kind}（畫幅 ${a.ar}）`;
    if (h !== last) {
      L.push(h, '', `- 驗收重點：${a.focus}`, '');
      last = h;
    }
    L.push(code(a.prompt), '');
  }
  for (const scene of independentGrids.keys()) {
    L.push(`### ${scene}　${gridKind}（畫幅 ${AR.plate}）`, '', '依格號拼接通過實圖驗收的九張獨立機位。', '');
  }
  if (Array.isArray(bible.log) && bible.log.length) {
    L.push('## 進度紀錄', '');
    for (const g of bible.log) L.push(`- ${g}`);
    L.push('');
  }
  if (!ep && !series) appendIssues(L);
  written.push(write(settingsName, L.join('\n')));
  written.push(writeCsv(profile === undefined ? 'assets.csv' : `${EP_ID}-tool-assets.csv`, [
    ['編號', '類型', '建議畫幅', '語言', '提示詞', '提示詞版本', ...ASSET_MANUAL],
    ...assets.map((a) => [a.id, a.kind, a.ar, T[a.lang].name, a.prompt, promptVersion(a.prompt), ...ASSET_MANUAL.map(() => '')]),
  ], ASSET_CSV));
}

// ---------- 分集表輸出 ----------
if (series) {
  const nameOf = (id) => (chars.has(id) ? chars.get(id).c.name || id : id);
  const sceneOf = (id) => (scenes.has(id) ? scenes.get(id).name || id : id);
  const list = (v) => (Array.isArray(v) ? v : []);
  const sum = eps.reduce((n, e) => n + (Number(e.est_seconds) || 0), 0);
  const L = [];
  L.push(`# ${P.title || '未命名專案'}　分集表`, '');
  if (series.source || SOURCE_TYPES.includes(series.source_type)) L.push(`原文${SOURCE_TYPES.includes(series.source_type) ? `（${series.source_type}）` : ''}：${series.source || ''}`, '');
  const span = eps.length ? `${eps[0].episode || ''}${eps.length > 1 ? ` 到 ${eps[eps.length - 1].episode || ''}` : ''}` : '';
  L.push([
    Number(series.total_episodes) > 0 ? `全季 ${series.total_episodes} 集。` : '',
    eps.length ? `這一批是 ${span}，共 ${eps.length} 集，預估約 ${minSec(sum)}。` : '',
    lenText ? `單集長度 ${lenText}。` : '',
    P.narration ? `旁白：${P.narration}。` : '',
  ].join(''), '');
  if (list(series.pending).length) {
    L.push('## 待確認', '', '分集上要你決定的事：', '');
    for (const p of series.pending) L.push(`- ${p}`);
    L.push('');
  }
  if (acts.length) {
    L.push('## 全季結構', '');
    L.push(table(['幕', '名稱', '集數', '結尾的轉折', '這一批排了'], acts.map((a, i) => {
      const r = okRange(a.range) ? a.range.map(Number) : null;
      const n = r ? eps.filter((e) => { const k = epNum(e.episode); return k != null && k >= r[0] && k <= r[1]; }).length : 0;
      return [a.id ?? i + 1, a.name || '', r ? `${r[0]}–${r[1]}（${r[1] - r[0] + 1} 集）` : '', a.turn || '', n ? `${n} 集` : '—'];
    })), '');
  }
  L.push('## 分集表', '', '鉤子是前三秒的畫面，結尾寫懸念或衝突的結果。', '');
  L.push(table(['集數', '標題', '一句話劇情', '鉤子', '爽點／核心事件', '卡點', '秒'], eps.map((e) => [
    e.episode || '', e.title || '', e.logline || '', e.hook || '', e.payoff || '',
    `${e.cliff || ''}${e.cliff_type ? `（${e.cliff_type}）` : ''}${e.paywall ? '<br>**付費／留存卡點**' : ''}`,
    e.est_seconds ?? '',
  ])), '');
  L.push('## 各集細節', '');
  for (const e of eps) {
    L.push(`### ${e.episode || ''}${e.title ? `　${e.title}` : ''}`, '');
    if (e.source) L.push(`- 大綱對應：${e.source}`);
    if (e.thread) L.push(`- 主線推進：${e.thread}`);
    if (e.state) L.push(`- 結束時的狀態：${stateText(e.state)}`);
    if (list(e.cast).length) L.push(`- 出場角色：${list(e.cast).map(nameOf).join('、')}`);
    if (list(e.scenes).length) L.push(`- 場景：${list(e.scenes).map(sceneOf).join('、')}`);
    for (const a of list(e.new_assets)) L.push(`- 新增資產：${a}`);
    for (const a of list(e.added)) L.push(`- 新增或調動：${a}`);
    L.push('');
  }
  const newAssets = eps.flatMap((e) => list(e.new_assets).map((a) => [e.episode || '', a]));
  if (newAssets.length) {
    L.push('## 這一批要新增的資產', '', '設定檔裡還沒有。拆到那一集之前補進 bible.json，並先生成資產圖。', '');
    L.push(table(['集數', '資產'], newAssets), '');
  }
  appendIssues(L);
  written.push(write('series.md', L.join('\n')));
  console.log(`分集表：${eps.length} 集，預估約 ${minSec(sum)}`);
}

// ---------- 分鏡輸出（集數對不上是錯誤，走不到這裡） ----------
if (ep && !epBlocked) {
  const epId = EP_ID;
  const total = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
  const who = (s) => (s.cast || []).map((e) => e.char).join('、') || '—';
  const lineText = (s) => {
    const ln = s.line;
    if (!ln || !ln.text) return '';
    const hit = chars.get(ln.who);
    const name = hit ? hit.c.name || ln.who : ln.who || '';
    return `${ln.type || ''}${name && name !== ln.type ? ` ${name}` : ''}：「${spokenText(ln)}」`; // 旁白的 who 也是「旁白」，不重複寫
  };
  // 這一句台詞用誰的聲線：角色（這一鏡入鏡的形態優先）或旁白
  const speakerVoice = (s) => {
    const ln = s.line;
    if (!ln || !ln.text) return '';
    const hit = chars.get(ln.who);
    if (!hit) return ln.type === '旁白' || ln.who === '旁白' ? zhOf(P.narrator_voice) : '';
    const inShot = (s.cast || []).map((e) => chars.get(e.char)).find((h) => h && h.c.id === hit.c.id);
    const v = voiceOf(hit.c, (inShot || hit).v, langs[0]);
    return v ? `${v}${hit.c.voice_ref ? `（音色：${hit.c.voice_ref}）` : ''}` : '';
  };
  // 聲音欄：場景的環境聲＋這一鏡的音效。給人看的欄位用中文（只出英文提示詞時用英文）
  const HL = langs.includes('zh') ? 'zh' : langs[0];
  const soundText = (s) => soundOf(s, HL);
  // 逐鏡後配可獨立交接。聲音用實說時窗，字幕的分行或估時不替演員決定停口。
  const dubNote = s => {
    if (!needsDub(s)) return '';
    const zh=HL==='zh',voice=speakerVoice(s);
    const cues=lineCues(s).map(cue=>{
      const tone=pick(cue.tone,HL), at=resumeInfo(cue).at;
      if(!tone && !Number.isFinite(at)) return '';
      return [(zh?'至「':'Through “')+cue.after+(zh?'」':'”'),tone,
        Number.isFinite(at)?(zh?'本鏡起算 '+at+' 秒續說':'resume at shot-local '+at+'s'):''].filter(Boolean).join(zh?'，':', ');
    });
    return [(zh?'後配 ':'Dub ')+lineText(s),deliveryTone(s,HL),...cues,
      voice&&(zh?'聲線 ':'Voice ')+voice].filter(Boolean).join(' · ');
  };
  // 導演表的運鏡欄：「固定・升格」「緩慢推近（靜幀運鏡）」
  // 驗收重點：這一鏡生成出來先看哪幾件事。通用的項目（臉像不像設定圖、頭尾變形）見 shared/production/generation-qa.md
  const earlierSetup = (s, i) => (s.setup ? shots.slice(0, i).filter((x) => x.setup === s.setup && !reusesLast(x)).pop() : null);
  const focusText = v => strip(displayText(v, HL).replace(/\s*\n\s*/g, ' '));
  // 舊片的內容驗收簽章包含原驗收陣列。只在閱讀版補入局部角色，保留製作清單的原始判準。
  const focusOf = (s, i, display = false) => {
    const f = [];
    const cast = Array.isArray(s.cast) ? s.cast : [];
    const full = cast.filter((e) => !e.partial && chars.has(e.char));
    const visible = castCount(s);
    if (display && visible > full.length && full.length >= 2) {
      f.push(`核對 ${visible} 名指定角色（含局部入鏡），逐人確認可見的髮色、服裝與局部特徵沒有互串`);
    } else if (full.length >= 2) f.push(`人數正確，${full.length === 2 ? '兩人' : '每個人'}的髮色與服裝沒有互串`);
    const handy = cast.filter((e) => {
      const h = chars.get(e.char);
      if (!h || !isPerson(e)) return false;
      if (isPartialText(e)) return /手|hand/i.test(zhOf(e.partial) + pick(e.partial, 'en'));
      return !e.partial && !!e.hands && !langs.some((l) => NO_HANDS_RE.test(pick(e.hands, l)));
    });
    // 手上真的拿著東西（{P01}，或拿、握、端…）才看道具有沒有變形；空手只看手指
    const holding = handy.some((e) => langs.some((l) => HOLD_RE.test(rawPick(isPartialText(e) ? e.partial : e.hands, l))));
    if (handy.length && !['大遠景', '遠景'].includes(spec(s).size)) f.push(holding ? '手指數量，手上拿的東西沒有變形' : '手指數量正確');
    if (cast.some((e) => langs.some((l) => SCREEN_RE.test(pick(e.pos, l))))) f.push('人物在畫面的左右位置和分鏡一致（軸線）');
    const prev = shots[i - 1];
    if (s.link === '接續' && prev) f.push(`起始畫面和 ${prev.id} 的結尾一致`);
    else {
      const ea = earlierSetup(s, i);
      // 其中一鏡自己改了光或色彩（關燈的那一鏡）：只有背景要一致
      const sameLight = ea && ['light', 'palette'].every((k) => JSON.stringify(s[k] ?? '') === JSON.stringify(ea[k] ?? ''));
      if (ea) f.push(sameLight ? `背景與光線和 ${ea.id} 一致` : `背景和 ${ea.id} 一致`);
      else if (s.setup && setups.has(s.setup)) f.push(`背景和 ${s.setup} 機位背景圖一致`);
    }
    const frame = !reusesLast(s) && focusText(s.frame);
    if (frame) f.push(`${neededFirst.has(s) ? '首幀' : '起始畫面'}構圖符合「${frame}」`);
    if (isStill(s)) {
      if (renderOf(s) === '靜幀運鏡' && !isStatic(s)) f.push(`首幀圖四周留得夠寬，做完「${zhOf(s.camera)}」之後${full.length ? '臉和重點' : '主體'}沒有被裁掉`);
    } else {
      if (!isStatic(s)) f.push(`運鏡的方向、取景與主體相對位置符合「${focusText(s.camera)}」`);
      const end = focusText(s.end);
      if (end) f.push(`${hasEndFrame(s) ? '尾幀與影片收尾' : '影片收尾'}符合「${end}」`);
      if (speedOf(s)?.zh) f.push(`整段都是${speedOf(s).zh}，沒有忽快忽慢`);
      const speakerOnScreen = s.line?.text && s.line.type === '對白' && chars.has(s.line.who) && cast.some((e) => !e.partial && chars.get(e.char)?.c.id === chars.get(s.line.who).c.id);
      if (NATIVE_AUDIO && speakerOnScreen) f.push('台詞一字不差、嘴型對得上，聲線和這個角色前面的鏡頭一致，沒有自己加字幕或配樂');
      else if (speakerOnScreen && DUB_LIPS) f.push('預留對口型的時段內，嘴部清楚可見、嘴唇閉合、頭部穩定；對齊成片字音再驗動作先後');
      else if (s.line?.text && full.some(isPerson)) f.push('嘴唇閉合，沒有自己在說話');
      if (NATIVE_SFX) f.push('只留指定的現場聲與音效，保留本鏡明寫的呼吸等非語言聲，不加對白、旁白、字幕或配樂');
      if (ambientOf(s, langs[0])) f.push('背景的環境動態與影片提示詞一致');
    }
    if (!reusesLast(s) && extrasOf(s, langs[0])) f.push('背景的臨時演員和同一場的前後鏡一致，沒有忽多忽少，也沒有人搶到主體前面');
    for (const { e, d } of fxGen(s)) f.push(`特效「${d.name || d.id}」的位置、顏色${e.state ? `與狀態（${e.state}）` : ''}正確`);
    const postEffects = fxIn(s).filter(({ d }) => isPost(d));
    const post = focusText(s.post);
    for (const effect of postEffects) {
      const { e, d } = effect;
      f.push(`底片替「${focusText(fxLabel(effect))}」留好位置`);
      f.push(`合成的「${d.name || d.id}」符合指定位置與狀態「${focusText(e.state && hasState(d, e.state) ? d.states[e.state] : d.desc)}」`);
    }
    if (post) f.push(`後製完成後核對「${post}」`);
    if (s.risk) f.push('風險項見備註，不行就照備案換拍法');
    return f;
  };
  function workbenchOptions(plan) {
    const assetNames = new Map([
      ...charList.flatMap(({ c, vs }) => [[c.id, c.name], ...vs.map((v) => [v.id, c.name])]),
      ...[...scenes, ...propDefs, ...fxDefs].map(([id, item]) => [id, item.name]),
      ...[...setups.values()].map((setup) => [setup.id, setup.name || scenes.get(setup.scene)?.name]),
    ]);
    return {
      outDir: workbenchOutputDir || outDir, episodeOut: outDir, episode: epId, project: P,
      shots, scenes: [...scenes.values()], setups: [...setups.values()], sourceTitle: ep.source_title,
      input: workbenchInput, issues, plan, planPath, assetNames,
      displayFocus: (shot, i) => focusOf(shot, i, true),
      projectDir: path.resolve(path.dirname(files[0]), episodeLayout ? '../..' : '.'),
    };
  }
  // 累計時間：播到這一鏡結束是第幾秒（用成片秒數，也就是裁完頭尾的長度）
  const ends = [];
  shots.reduce((acc, s) => { ends.push(acc + (Number(s.duration) || 0)); return ends[ends.length - 1]; }, 0);
  const startOf = (i) => (i ? ends[i - 1] : 0);
  const subCues = shots.map((s, i) => ({ s, i })).filter(({ s }) => isObj(s.line) && s.line.text &&
    !(partial && s.line.subtitle_breaks && storyLink?.deferredSpeech.has(s.id))).map(({ s, i }) => {
    const timed=storyLink?.speech.get(s.id);
    if(timed) return {id:s.id,a:timed.start,b:timed.end,text:spokenText(s.line)};
    const a = startOf(i) + 0.2;
    return { id: s.id, a, b: Math.max(a + 0.8, Math.min(ends[i], a + speakSeconds(s.line.text) + 0.3)), text: spokenText(s.line) };
  });
  // 很短的鏡頭撐不到 0.8 秒的字幕時，截到下一句開始之前，字幕才不會疊在一起
  subCues.forEach((c, k) => {
    const next = subCues[k + 1];
    if (next && !storyLink?.speech.has(c.id) && c.b > next.a - 0.05) c.b = Math.max(c.a + 0.1, next.a - 0.05);
  });
  const visibleCues = subCues.flatMap(c => subtitleParts.get(c.id) ?? [c]);
  if (preparedMergedPlan) {
    const cues = new Map(subCues.map(c => [c.id, subtitleParts.get(c.id) ?? [c]]));
    preparedMergedPlan.shots.forEach((s, i) => {
      s.dub = dubNote(shots[i])||undefined;
      s.acceptance = focusOf(shots[i], i);
      s.subtitles = (cues.get(s.id) ?? []).map(c => ({
        start:roundVideoSeconds(c.a - startOf(i)), end:roundVideoSeconds(c.b - startOf(i)), text:c.text
      }));
    });
  }
  if (workbenchLinkDir) {
    await new Promise((resolve) => process.stdout.write(JSON.stringify(workbenchData(workbenchOptions(preparedMergedPlan))), resolve));
    process.exit(0);
  }
  const tc = (sec) => {
    const t = Math.round(sec * 10) / 10;
    const m = Math.floor(t / 60);
    const rest = Math.round((t - m * 60) * 10) / 10;
    const whole = Math.floor(rest);
    const frac = Math.round((rest - whole) * 10);
    return `${m}:${String(whole).padStart(2, '0')}${frac ? `.${frac}` : ''}`;
  };
  const isLast = (i) => i === shots.length - 1;
  const cutOf = (s, i) => (s.cut && !isLast(i) ? (s.cut === true ? '✂' : `✂ ${s.cut}`) : '');
  const cuts = shots.map((s, i) => ({ s, i })).filter(({ s, i }) => s.cut && !isLast(i));

  const L = [];
  L.push(`# ${P.title || '未命名專案'}　${epId}　分鏡表`, '');
  if (ep.source_title) L.push(`原文範圍：${ep.source_title}`, '');
  const stills = shots.filter(isStill).length;
  const split = stills ? `（影片 ${shots.length - stills} 鏡、靜幀 ${stills} 鏡）` : '';
  L.push(`共 ${shots.length} 鏡${split}，成片 ${Number(total.toFixed(2))} 秒${lenText ? `（單集長度 ${lenText}）` : ''}${P.aspect ? `，畫幅 ${P.aspect}（在生成工具裡選）` : ''}。${settingsReference()}。`, '');
  if (supervision) L.push(directorMarkdown(supervision), '');
  if (preparedMergedPlan?.filmReview) L.push(filmMarkdown(preparedMergedPlan.filmReview), '');
  if (choices) L.push(sceneMarkdown(choices), '');
  if (direction) L.push(directionMarkdown(direction), '');
  if (epPlan) {
    L.push('## 這一集要做到的事', '');
    L.push(table(['項目', '內容'], [
      ['一句話劇情', epPlan.logline || ''],
      ['鉤子', epPlan.hook || ''],
      ['爽點／核心事件', epPlan.payoff || ''],
      ['卡點', `${epPlan.cliff || ''}${epPlan.cliff_type ? `（${epPlan.cliff_type}）` : ''}`],
      ['結束時的狀態', stateText(epPlan.state)],
    ].filter((r) => r[1])), '');
  }
  if (Array.isArray(ep.changes) && ep.changes.length) {
    L.push('## 對原文的改動', '');
    for (const c of ep.changes) L.push(`- ${c}`);
    L.push('');
  }
  const shortId = (s) => String(s.id || '').replace(`${epId}-`, '');
  if (plans.length) {
    const anyBeat = shots.some((s) => beatOf(s) && !beatOf(s).bad);
    const anyBlocking = plans.some((p) => p.blocking);
    const anyMood = plans.some(p => p.mood);
    L.push('## 場次設計', '');
    L.push(table(
      ['場次', '場景', '這場戲的目的', '視點', '節拍', '高點', ...(anyBlocking ? ['走位'] : []), ...(anyMood ? ['影像基調'] : [])],
      plans.map((p, i) => {
        const pid = planId(p, i);
        const pk = peakIndex(p);
        const beatCell = beatsOf(p).map((b, j) => {
          const ids = shots.filter((s) => { const x = beatOf(s); return x && !x.bad && x.pid === pid && x.idx === j; }).map(shortId);
          return `${j + 1}. ${b}${j === pk ? ' ★' : ''}${anyBeat ? `（${ids.join('、') || '沒有鏡頭'}）` : ''}`;
        }).join('<br>');
        const purpose = omitted(p) ? '略過：' + p.omit_reason : p.purpose || '';
        return [p.id || i + 1, p.scene || '', purpose, chars.get(p.pov)?.c.name || p.pov || '', beatCell, p.peak || '', ...(anyBlocking ? [p.blocking || ''] : []), ...(anyMood ? [p.mood || ''] : [])];
      }),
    ), '');
  }
  if (setups.size) {
    const usedBy = (id) => shots.filter((s) => s.setup === id).map(shortId).join('、');
    const cropBySetup = new Map(plateCrops.map(crop => [crop.id, crop]));
    L.push('## 機位', '', table(
      ['機位', '場景', '取景', setupViews.size ? '背景素材' : '裁圖來源', '用到的鏡頭'],
      [...setups.values()].map(u => {
        const crop = cropBySetup.get(u.id);
        const view = setupViews.get(u.id);
        return [u.id, u.scene || '', u.desc || show(u.bg), view?.label || (crop ? crop.source + ' 第 ' + crop.cell + ' 格' : ''), usedBy(u.id) || '—'];
      }),
    ), '');
    for (const a of plateAssets) {
      if (a.lang === langs[0]) L.push('### ' + a.id + '　' + a.kind + '（畫幅 ' + a.ar + '）', '', '底圖：' + a.editSource, '');
      if (langs.length > 1) L.push(T[a.lang].name, '');
      L.push(code(a.prompt), '');
    }
  }
  // 節拍欄：「1.4 ★」表示第 1 場的第 4 個節拍，而且是高點
  const beatLabel = (s) => {
    const b = beatOf(s);
    if (!b || b.bad) return s.beat == null ? '' : String(s.beat);
    return `${b.pid}.${b.idx + 1}${b.idx === peakIndex(b.p) ? ' ★' : ''}`;
  };
  const shotDialogue = shots.some(s => lineText(s));
  L.push('## 精簡表', '');
  L.push(table(
    ['鏡號', '秒', '累計', '景別', '動作', ...(shotDialogue ? ['對白／旁白'] : []), ...(cuts.length ? ['切點'] : [])],
    shots.map((s, i) => [s.id, s.duration, tc(ends[i]), sizeLabel(s), zhOf(s.action), ...(shotDialogue ? [lineText(s)] : []), ...(cuts.length ? [cutOf(s, i)] : [])]),
  ), '');
  if (cuts.length) {
    L.push('## 建議切點', '');
    L.push(table(['切在', '累計', '理由'], cuts.map(({ s, i }) => [`${s.id} 之後`, tc(ends[i]), s.cut === true ? '' : s.cut])), '');
  }
  const cues = shots.map((s, i) => ({ s, i })).filter(({ s }) => s.music);
  if (cues.length) {
    L.push('## 配樂提示', '');
    L.push(table(['鏡號', '開始', '提示'], cues.map(({ s, i }) => [s.id, tc(i ? ends[i - 1] : 0), zhOf(s.music)])), '');
  }
  L.push(`[逐鏡完整資料與驗收重點（CSV）](${epId}-shots.csv)`, '');
  L.push('## 各鏡生成資料', '');
  shots.forEach((s, i) => {
    L.push(`### ${s.id}`, '');
    const singleVideoPrompt = videoKind(s) === 't2v' && generatesVideo(s) && !neededFirst.has(s) && !namedKeyframes(s).length;
    if (singleVideoPrompt) {
      if (s.setup) L.push(`- 機位：${s.setup}`);
    } else {
      const start = [];
      if (reusesLast(s) && shots[i - 1]) start.push(T[HL].reuse(shots[i - 1].id));
      for (const e of s.cast || []) {
        const partial = e.enter_at !== undefined ? `（${e.enter_at} 秒入畫）` : isPartialText(e) ? `（局部入鏡：${zhOf(e.partial)}）` : e.partial ? '（局部入鏡）' : '';
        const facing = zhOf(e.facing);
        start.push(`${e.char}${partial}　位置：${zhOf(e.pos) || '—'}${facing ? `｜朝向：${facing}` : ''}｜視線：${zhOf(e.gaze) || '—'}｜手部／道具：${zhOf(e.hands) || '—'}${e.face ? `｜表情：${zhOf(e.face)}` : ''}`);
      }
      if (s.frame) start.push(`構圖：${show(s.frame)}`);
      if (s.props) start.push(`場上道具：${zhOf(s.props)}`);
      const su = s.setup ? setups.get(s.setup) : null;
      if (su) {
        // 同機位、各自生成首幀、而且景別與人數一樣的前一鏡：拿它的首幀圖來改，背景和光線最不會跑掉。
        // 取景不一樣的拿來改，人的大小、位置和動作會跟著那一鏡跑
        const earlier = generatesFirst(s) && shots.slice(0, i).filter((x) => x.setup === s.setup && neededFirst.has(x) && sameFraming(x, s)).pop();
        const tip = earlier ? `；先核對人物落位、遮擋、留白和光線。若確認 ${earlier.id} 用過這個機位，取景也一樣，這一鏡的首幀可以拿它的首幀圖做圖像編輯。取景不符時只借相符的背景細節。不得自行更換掛圖或編號` : '';
        start.push(`機位：${su.id}${su.desc ? `（${su.desc}）` : ''}${tip}`);
      }
      if (s.bg) start.push(`看得到的背景：${zhOf(s.bg)}`);
      else if (su?.bg) start.push(`看得到的背景（來自機位）：${zhOf(su.bg)}`);
      if (extrasOf(s, HL)) start.push(`背景的臨時演員${s.extras ? '' : '（來自機位）'}：${extrasOf(s, HL)}`);
      if (s.light) start.push(`這一鏡的光線：${zhOf(s.light)}`);
      if (s.palette) start.push(`這一鏡的色彩：${zhOf(s.palette)}`);
      if (!start.length && scenes.has(s.scene)) start.push(`場景：${zhOf(scenes.get(s.scene).name) || s.scene}`);
      if (start.length) L.push('- 起點', ...start.map((item) => `  - ${item.replace(/\r?\n/g, '<br>')}`));
      const still = isStill(s);
      const motion = (still ? '' : videoBeats(s).length ? videoParagraphs(videoBeatParagraphs(s, HL), HL) : show(s.motion)) || zhOf(s.action);
      if (motion) L.push(`- 動作：${motion.replace(/\r?\n/g, '<br>')}`);
      if (!isStatic(s) && (!still || renderOf(s) === '靜幀運鏡')) L.push(`- 運鏡：${show(s.camera).replace(/\r?\n/g, '<br>')}`);
      const end = still ? '' : show(s.end);
      if (end) L.push(`- 終點：${end.replace(/\r?\n/g, '<br>')}`);
    }
    for (const x of fxIn(s)) {
      const where = MAKES.includes(x.d.make) ? x.d.make : '生成';
      L.push(`- 特效 ${x.d.id}（${fxLabel(x)}）｜在哪裡做：${where}${isPost(x.d) ? '，不進提示詞，畫面上要替它留位置' : ''}`);
    }
    if (s.transition) L.push(`- 轉場（從上一鏡進來的方式，剪接時做）：${s.transition}`);
    if (isStill(s)) L.push(`- 生成方式：${stillNote(s)}。不跑影片，也不用尾幀`);
    else if (speedOf(s)?.zh) L.push(`- 速度：${zhOf(s.speed)}（影片提示詞寫了「${speedOf(s).zh}」）`);
    else if (speedOf(s)?.post) L.push(`- 速度：${speedOf(s).post}`);
    if (s.post) L.push(`- 後製：${zhOf(s.post)}`);
    if (s.line?.tone || storyLink?.speech.has(s.id)) L.push(`- 台詞語氣：${storyLink?.speech.has(s.id)?deliveryTone(s,langs[0]):zhOf(s.line.tone)}`);
    if (speakerVoice(s)) L.push(`- 聲線：${speakerVoice(s)}`);
    if (s.music) L.push(`- 音樂：${zhOf(s.music)}`);
    const { frame: refs, video: videoRefs } = referenceLists(s);
    const imageRefHeading = s.video_inputs || textOnly(s) ? '首幀製作用參考圖' : '參考圖';
    if (videoRefs?.length) {
      if (refs.length) L.push('- 首幀製作用參考圖：' + uploadList(refs, RM !== '文字'));
      L.push('- 影片製作用參考圖：' + uploadList(videoRefs, VRM !== '文字'));
    } else if (RM !== '文字' && refs.length) {
      L.push(`- ${imageRefHeading}（依這個順序上傳，提示詞裡的「${refNamesN(langs[0]).join('」「')}」就是第 N 張）：${refs.map((r, k) => `${k + 1}. ${r}`).join('；')}`);
    } else if (refs.length) L.push(`- ${imageRefHeading}：${refs.join('＋')}`);
    const tail = tailRefLabels(s);
    if (!singleVideoPrompt && s.tail_reason) L.push(`- 首尾幀取捨：${focusText(s.tail_reason)}`);
    if (tail.length && endMode(s) !== 'existing') L.push(REF_NUM ? `- 尾幀參考圖（拿首幀圖做圖像編輯時依這個順序上傳）：${tail.map((r, k) => `${k + 1}. ${r}`).join('；')}` : `- 尾幀參考圖：${tail.join('＋')}`);
    else if (endRefs(s).length && !s.video_inputs) L.push(`- 結束時的樣子另外參考：${endRefs(s).map((r) => r.label).join('＋')}（這一鏡沒有尾幀圖，影片提示詞的「結束時」已經照文字寫了這個樣子；影片工具能另外掛參考圖時再掛）`);
    const trim = trimAdvice(s);
    if (trim) L.push(`- ${trim}`);
    if (noEndNote(s, 'zh')) L.push(`- 尾幀：${noEndNote(s, 'zh')}`);
    if (!singleVideoPrompt) {
      const focus = focusOf(s, i, true);
      if (focus.length) L.push(`- 驗收重點：${focus.join('；')}`);
    }
    if (s.take_review) {
      L.push('- 關鍵姿勢與聲畫預演（數字為鏡內規劃秒數）');
      for (const event of s.take_review.events) L.push('  - '+eventText(event));
      for (const [first, second, gap] of s.take_review.before ?? []) {
        L.push(`  - 先 ${first}，再 ${second}${gap ? `，至少隔 ${gap} 秒` : ''}`);
      }
    }
    if (!singleVideoPrompt && !reuseClip(s)) L.push(`- 提示詞版本：${shotVersion(s, i)}`);
    L.push('');
    if (s.video_inputs) {
      const details = videoInputText(s);
      L.push(`**影片輸入｜${VIDEO_INPUT_MODES[s.video_inputs.mode]}**${details ? ' · ' + details : ''}`, '');
    }
    for (const f of namedKeyframes(s)) L.push(`- 關鍵幀 ${f.id} · ${focusText(f.use)}${f.file ? '（定稿圖：' + f.file + '）' : ''}`, '');
    for (const l of langs) {
      if (generatesFirst(s)) L.push(`首幀圖像提示詞${langLabel(l)}`, '', code(imagePrompt(s, l)), '');
      if (lastFramePrompt(s, l)) L.push(`尾幀提示詞（拿首幀圖做圖像編輯）${langLabel(l)}`, '', code(lastFramePrompt(s, l)), '');
      for (const f of namedKeyframes(s)) if (!f.file) L.push(`關鍵幀圖像提示詞 · ${f.id}${langLabel(l)}`, '', code(keyframePrompt(f, l)), '');
      if (generatesVideo(s)) L.push(`影片提示詞${langLabel(l)}`, '', code(videoPrompt(s, l)), '');
      if (!NO_NEGATIVE && (generatesVideo(s) || generatesFirst(s) || namedKeyframes(s).some(f => !f.file)) && pick(s.negative, l)) {
        L.push(`這一鏡額外的負面詞${langLabel(l)}`, '', code(pick(s.negative, l)), '');
      }
    }
  });
  const mergeCsvName = epId + '-merges.csv';
  if (mergeGroups.length) L.push('## 合併生成', '', ...(PLAN_MERGES?['多鏡試排，參考圖預算及切鏡能力未核實。僅供離線比較。','']:[]), '以參考圖模式一次生成組內鏡頭。按影片中的實際切點逐鏡驗收，可採用的鏡頭保留，其餘按本表的逐鏡提示詞重生。', '');
  if (mergeGroups.length || fs.existsSync(path.join(outDir, mergeCsvName))) {
    const negativeLangs = langs.filter(l => mergeGroups.some(g => g.negativePrompts[l]));
    const rows = [['組號', '首鏡', '末鏡', '合併理由', '成片秒數', '建議生成秒數', '預定切點與鏡號', '參考圖與用途（依序上傳）',
      ...langs.map((l) => '影片提示詞' + langLabel(l)), ...negativeLangs.map(l => '負面詞' + langLabel(l)), '提示詞版本', ...MERGE_MANUAL]];
    for (const g of mergeGroups) {
      // 影片、聲音另外標出提示詞裡的編號（「影片1」），和圖的編號分開數
      const refs = g.references.map((r, i) => (i + 1) + '. ' + (r.asset || r.file) +
        (mediaOf(r) !== 'image' ? `（${mediaToken(g.references, i, HL)}）` : '') + ' · ' + pick(r.use, HL) +
        (pick(r.ignore, HL) ? '（忽略' + pick(r.ignore, HL) + '）' : ''));
      const timeline = g.segments.map((s) => s.start + '–' + s.end + 's ' + s.id).join(' / ');
      L.push('### ' + g.id + ' · ' + g.from + ' → ' + g.to, '', zhOf(g.why),
        '', '成片 ' + g.duration + ' 秒，建議生成 ' + g.generatedDuration + ' 秒。提示詞版本 ' + mergeVersion(g, refs) + '。', '', timeline, '',
        '**影片參考圖與用途（依序上傳）**', '', ...refs, '');
      for (const l of langs) {
        L.push('合併影片提示詞' + langLabel(l), '', code(g.prompts[l]), '');
        if (g.negativePrompts[l]) L.push('合併影片負面詞' + langLabel(l), '', code(g.negativePrompts[l]), '');
      }
      rows.push([g.id, g.from, g.to, zhOf(g.why), g.duration, g.generatedDuration, timeline, refs.join('；'),
        ...langs.map((l) => g.prompts[l]), ...negativeLangs.map(l => g.negativePrompts[l] || ''), mergeVersion(g, refs), ...MERGE_MANUAL.map(() => '')]);
    }
    written.push(writeCsv(mergeCsvName, rows, MERGE_CSV));
  }
  L.push(`[粗剪時間線](${epId}-animatic.csv)${visibleCues.length ? ` · [字幕](${epId}.srt)` : ''}`, '');
  appendIssues(L);
  written.push(write(`${epId}-storyboard.md`, L.join('\n')));

  const head = ['鏡號', '原文對應', '節拍', '場景', '機位', '角色', '成片秒數', '累計', '生成方式', '建議生成秒數', '景別', '鏡頭類型', '角度', '機位高度', '焦段', '運鏡', '速度', '銜接', '轉場', '動作', '對白／旁白', '台詞語氣', '聲線', '聲音', '音樂', '建議切點'];
  const hasVideoInputs = shots.some((s) => s.video_inputs);
  const hasVideoDetails = shots.some(s => s.video_inputs && videoInputText(s));
  const hasFirstPrompts = shots.some(generatesFirst);
  const hasTailPrompts = shots.some(s => hasEndFrame(s) && endMode(s) !== 'existing');
  const hasKeyframes = shots.some(s => namedKeyframes(s).length);
  const hasKeyframePrompts = shots.some(s => namedKeyframes(s).some(f => !f.file));
  const hasVideoPrompts = shots.some(generatesVideo);
  const imageRequested = s => generatesFirst(s) || hasEndFrame(s) && endMode(s) !== 'existing' || namedKeyframes(s).some(f => !f.file);
  const commonNegative = (s, l) => !NO_NEGATIVE && (imageRequested(s) || generatesVideo(s) && !HAS_VIDEO_NEG) ? negativePrompt(s, l) : '';
  const hasCommonNegative = langs.filter(l => shots.some(s => commonNegative(s, l)));
  const hasVideoNegative = langs.filter(l => HAS_VIDEO_NEG && shots.some(s => generatesVideo(s) && videoNegative(s, l)));
  if (hasVideoInputs) head.push('影片輸入模式');
  if (hasVideoDetails) head.push('影片掛圖與用途');
  if (hasKeyframes) head.push('關鍵幀與用途');
  for (const l of langs) {
    if (hasFirstPrompts) head.push(`首幀圖像提示詞${langLabel(l)}`);
    if (hasTailPrompts) head.push(`尾幀提示詞（拿首幀圖做圖像編輯）${langLabel(l)}`);
    if (hasKeyframePrompts) head.push(`關鍵幀圖像提示詞${langLabel(l)}`);
    if (hasVideoPrompts) head.push(`影片提示詞${langLabel(l)}`);
    if (hasCommonNegative.includes(l)) head.push(`負面詞${langLabel(l)}`);
    if (hasVideoNegative.includes(l)) head.push(`影片負面詞${langLabel(l)}`);
  }
  const refCells = shots.map(s => {
    const { frame, video } = referenceLists(s);
    const tail = endMode(s) === 'existing' ? [] : tailRefLabels(s);
    const endOnly = !tail.length && !s.video_inputs && !textOnly(s) && videoKind(s) === 'i2v' ? endRefs(s).map(x => x.label) : [];
    return [
      frame.length && (video ? '首幀：' : '') + uploadList(frame, RM !== '文字'),
      video?.length && (frame.length ? '影片：' : '') + uploadList(video, VRM !== '文字'),
      tail.length && '尾幀：' + uploadList(tail, REF_NUM),
      endOnly.length && '結束時另外參考：' + endOnly.join('＋'),
    ].filter(Boolean).join('｜');
  });
  const refHeading = !hasFirstPrompts ? '影片製作用參考圖' : shots.every((s) => s.video_inputs || textOnly(s)) ? '幀圖製作用參考圖' : '參考圖';
  const hasRefColumn = refCells.some(Boolean);
  if (hasRefColumn) head.push(LIST_NUM ? `${refHeading}（依序上傳）` : refHeading);
  head.push('風險', '連戲備註', '後製', '驗收重點', '提示詞版本', ...SHOT_MANUAL);
  const rows = shots.map((s, i) => {
    const sp = spec(s);
    const gen = isStill(s) || reuseClip(s) ? '' : genLength(s) ?? '';
    const r = [s.id, s.source || '', beatLabel(s), s.scene, s.setup || '', who(s), s.duration, tc(ends[i]), reuseClip(s) ? '回用片段' : renderOf(s), gen, sp.size || zhOf(s.size), sp.type, sp.angle || '', sp.height || '', sp.lens || '', zhOf(s.camera), zhOf(s.speed), s.link, s.transition || '', zhOf(s.action), lineText(s), storyLink?.speech.has(s.id)?deliveryTone(s,langs[0]):zhOf(s.line?.tone), speakerVoice(s), soundText(s), zhOf(s.music), cutOf(s, i)];
    if (hasVideoInputs) r.push(s.video_inputs ? VIDEO_INPUT_MODES[s.video_inputs.mode] : '');
    if (hasVideoDetails) r.push(s.video_inputs ? videoInputText(s) : '');
    if (hasKeyframes) r.push(namedKeyframes(s).map(f => `${f.id} · ${focusText(f.use)}${f.file ? '（' + f.file + '）' : ''}`).join('\n'));
    for (const l of langs) {
      if (hasFirstPrompts) r.push(generatesFirst(s) ? imagePrompt(s, l) : '');
      if (hasTailPrompts) r.push(lastFramePrompt(s, l));
      if (hasKeyframePrompts) r.push(namedKeyframes(s).filter(f => !f.file).map(f => f.id + '\n' + keyframePrompt(f, l)).join('\n\n'));
      if (hasVideoPrompts) r.push(videoPrompt(s, l));
      if (hasCommonNegative.includes(l)) r.push(commonNegative(s, l));
      if (hasVideoNegative.includes(l)) r.push(generatesVideo(s) ? videoNegative(s, l) : '');
    }
    if (hasRefColumn) r.push(refCells[i]);
    r.push(s.risk || '', s.continuity || '', postNote(s), focusOf(s, i, true).join('；'), shotVersion(s, i), ...SHOT_MANUAL.map(() => ''));
    return r;
  });
  written.push(writeCsv(`${epId}-shots.csv`, [head, ...rows], SHOT_CSV));
  if (plateAssets.length || plateCrops.length || setupViews.size) {
    written.push(writeCsv(`${epId}-assets.csv`, [
      ['編號', '類型', '建議畫幅', '語言', '提示詞', '底圖', '格號', '提示詞版本', ...ASSET_MANUAL],
      ...plateAssets.map(a => [a.id, a.kind, a.ar, T[a.lang].name, a.prompt, a.editSource, '', promptVersion(a.prompt), ...ASSET_MANUAL.map(() => '')]),
      ...plateCrops.map(c => [c.id, '機位背景圖', AR.plate, '', '', c.source, c.cell, promptVersion(c.source + '#' + c.cell), ...ASSET_MANUAL.map(() => '')]),
      ...[...setupViews].flatMap(([setup, view]) => assets
        .filter(a => a.sceneView && a.id + ' ' + a.kind === view.label)
        .map(a => [setup, '機位背景圖', a.ar, T[a.lang].name, a.prompt, a.editSource, view.cell, promptVersion(a.prompt), ...ASSET_MANUAL.map(() => '')])),
    ], ASSET_CSV));
  }

  // 動態分鏡：每一鏡用哪張圖、停多久、怎麼模擬動作，配上台詞、聲線與配樂提示
  const imageFor = (s, i) => {
    const prev = shots[i - 1];
    if (reuseClip(s)) return s.video_inputs.from + ' 的影片片段';
    if (reusesLast(s) && prev) {
      const base = hasEndFrame(prev) ? '尾幀圖' : neededFirst.has(prev) ? '首幀圖' : '影片畫面';
      return `${prev.id} 的${base}（粗剪暫代，正式首幀取前段影片末幀）`;
    }
    if (s.video_inputs?.first?.file) return s.video_inputs.first.file;
    if (neededFirst.has(s)) return `${s.id} 的首幀圖`;
    const frame = namedKeyframes(s)[0];
    if (frame) return frame.file || keyframeLabel(s, frame.id);
    const ref = videoReferenceEntries(s).find(r => mediaOf(r) === 'image');
    return ref ? (ref.asset || ref.file) + '（暫代）' : '鏡號字卡（暫代）';
  };
  const roughOf = (s) => {
    if (reuseClip(s)) return zhOf(s.video_inputs.use);
    if (isStill(s)) return renderOf(s) === '靜幀運鏡' && !isStatic(s) ? `在圖上做${camTerm(s, 'zh')}` : '停住';
    const how = hasEndFrame(s) ? '首幀疊化到尾幀，代替動作' : neededFirst.has(s) ? '首幀停住' : '依鏡長保留代表畫面';
    const cam = isStatic(s) ? '' : `，在圖上做${camTerm(s, 'zh')}代替運鏡`;
    return `${how}${cam}${speedOf(s) ? `（成片是${zhOf(s.speed)}）` : ''}`;
  };
  written.push(writeCsv(`${epId}-animatic.csv`, [
    ['鏡號', '開始', '結束', '秒數', '用哪張圖', '粗剪做法', '對白／旁白', '聲線', '聲音', '音樂', '轉場', '建議切點'],
    ...shots.map((s, i) => [s.id, tc(startOf(i)), tc(ends[i]), s.duration, imageFor(s, i), roughOf(s), lineText(s), speakerVoice(s), soundText(s), zhOf(s.music), s.transition || '', cutOf(s, i)]),
  ], ANIMATIC_CSV));
  // 臨時字幕：每句台詞從鏡頭開始後 0.2 秒起，講完（字數 ÷ 語速）就收，不超過這一鏡
  const srtTime = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  const subs = visibleCues.map((c, k) => `${k + 1}\r\n${srtTime(c.a)} --> ${srtTime(c.b)}\r\n${c.text}\r\n`);
  written.push(write(`${epId}.srt`, subs.join('\r\n')));
  if (planPath || workbench) {
    const ownEpisodeOut = episodeLayout && path.relative(episodeLayout.out, outDir) === '';
    const finalPath = planPath && !partial && !workbenchLinkDir && !writeFailed.length ?
      path.join(outDir, ownEpisodeOut ? 'storyboard_final.md' : `${epId}-storyboard_final.md`) : null;
    let writing = planPath || epId + ' 工作台';
    try {
      if (issues.some((x) => x.level === '錯誤')) throw new Error('請先修正分鏡檢查中的錯誤');
      const plan = preparedMergedPlan || productionPlan(epId, focusOf, postNote, dubNote);
      let finalText;
      if (finalPath) {
        writing = finalPath;
        if (path.relative(planPath, finalPath) === '') throw new Error('正式分鏡與製作清單需使用不同路徑');
        finalText = renderStoryboardFinal(plan);
        writing = planPath;
      }
      if (planPath) writeProductionPlan(plan);
      if (finalText !== undefined) {
        writing = finalPath;
        writeAtomicText(finalPath, finalText);
        written.push(finalPath);
      }
      if (workbench && !(projectWorkbench && deferWorkbench)) {
        writing = epId + ' 工作台';
        const options = workbenchOptions(plan);
        written.push(projectWorkbench ? renderProjectWorkbench({
          bibleFile: files[0], cli: entryPoint, current: workbenchData(options),
          warn: (episode, message) => warn(episode + ' 工作台', message),
        }) : renderWorkbench(options));
      }
    } catch (e) {
      writeFailed.push({ name: writing, msg: e.message });
    }
  }

  console.log(`${epId}：${shots.length} 鏡，成片約 ${Math.round(total)} 秒`);
}

// ---------- 結果 ----------
if (scriptText != null) {
  console.log(`${path.basename(second)}${!filmScript && lenText ? `（單集目標 ${lenText}）` : ''}。語速以中日文字每秒 ${RATE} 字、拉丁字詞和數字每秒 2.8 詞、每句預留 0.3 秒估算。`);
  for (const st of scriptStats) {
    const { dialogue, vo, os } = st.speech;
    console.log(`${st.label}　${st.scenes} 場，台詞 ${st.lines} 句（對白 ${dialogue}、VO ${vo}、OS ${os}），${st.incomplete ? '估時不完整，已辨識的台詞約' : '台詞估時約'} ${st.seconds.toFixed(1)} 秒`);
    console.log(`  以下項目未計入秒數。動作 ${st.visuals} 段、畫面文字 ${st.texts} 處、其他製作標記 ${st.untimed} 處，以及尚未標出時長的停頓和轉場。`);
    if (st.bySpeaker.size) console.log(`  各角色說話時間約為 ${[...st.bySpeaker].map(([w, s]) => `${w} ${s.toFixed(1)} 秒`).join('、')}。`);
    if (st.legacyVoice) console.log('  舊式括注 V.O.／OS 依原稿標記分類，正式聲道以逐鏡設定為準。');
  }
}
if (written.filter(Boolean).length) {
  console.log('已寫出：');
  for (const p of written.filter(Boolean)) console.log(`  ${p}`);
}
if (csvNotes.length) {
  console.log('CSV 的手填紀錄：');
  for (const n of csvNotes) console.log(`  ${n}`);
}
if (writeFailed.length) {
  console.log('沒有寫出：');
  for (const x of writeFailed) console.log(`  [錯誤] ${x.name}：${x.msg}`);
}
await finishChecks(writeFailed.length > 0);
