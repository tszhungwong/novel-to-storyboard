#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import names from './episode_names.cjs';
import layout from './project_layout.cjs';
import { documentRange, documentText, episodeDocuments, episodeMarker, manuscriptHeadings, readWorkbenchConfiguration } from './project_workbench.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isEpisodeId = id => typeof id === 'string' && id.trim() === id && !!id && !/[\\/:*?"<>|\u0000-\u001f]/u.test(id) && !/^\.+$/u.test(id);
const textFile = /\.(md|markdown|txt)$/iu;
const placeholder = /\b(?:tbd|todo|tba|placeholder|unknown|pending|unspecified|undecided|unconfirmed|not (?:chosen|set|selected)|to be (?:determined|confirmed|written))\b|待(?:填|補|补|定|確認|确认|選|选)|未(?:定|指定|選|选|確認|确认|決定|决定)|尚未(?:決定|决定)|佔位|占位/iu;
const bareTool = /^(?:n\/?a|none|null|auto(?:matic)?|default(?: model)?|generic|any|either|(?:image|video)?[\s_-]*(?:tool|model|generator)|(?:圖片|图片|圖像|图像|影像|影片|视频)?(?:工具|模型)|不限(?:工具|模型)?|通用|預設|默认|自動|自动|無|无)$/iu;
const platforms = new Set(['libtv', 'comfyui', 'openai', 'google', 'google ai studio', 'chatgpt', 'replicate', 'fal.ai',
  'runway', 'runwayml', 'flow', 'google flow', '即夢', '即梦', 'dreamina', '可靈', '可灵', 'kling', '豆包', 'doubao',
  '小雲雀', '小云雀', 'byteplus dramagic', 'dramagic', 'seko', 'updream', '嗶哩嗶哩 updream', '哔哩哔哩 updream']);

function usableText(value) {
  return typeof value === 'string' && /\p{L}/u.test(value) &&
    !placeholder.test(value) && !/^\s*(?:<[^>]+>|\{.+\}|\[.+\])\s*$/u.test(value);
}

function readJson(file) {
  try { return JSON.parse(documentText(file)); }
  catch (error) { throw new Error(file + '：' + error.message); }
}

export function concreteModel(value) {
  if (!usableText(value) || /[\u0000-\u001f\u007f]/u.test(value.trim())) return false;
  const name = value.trim().normalize('NFKC').toLowerCase();
  const platform = name.replace(/(?:[\s_-]*(?:畫布|画布|平台|canvas|platform|ai|圖像|图像|圖片|图片|影片|视频|image|video|模型|model))+$/iu, '').trim();
  return !bareTool.test(name) && !platforms.has(name) && !platforms.has(platform);
}

export function productionModels(profile, scope = 'models') {
  const models = {};
  const errors = [];
  for (const [key, label] of [['image_tool', '圖片模型'], ['video_tool', '影片模型']]) {
    const value = profile?.[key];
    if (concreteModel(value)) models[key] = value.trim();
    else errors.push('請確認' + label + '名稱並寫入 ' + scope + '.' + key);
  }
  return { models, errors };
}

function checkEpisode(marker, target) {
  if (names.episodesConflict(marker, target)) throw new Error('集數不符，文件標為 ' + marker.id + '，本次為 ' + target.id);
}

function episodeSections(lines, heading, episode, file) {
  const target = names.parseEpisodeName(episode);
  checkEpisode(episodeMarker(path.basename(file, path.extname(file))), target);
  const headings = manuscriptHeadings(lines);
  const [start, end] = documentRange(lines, heading, episode, headings);
  const ancestors = headings.filter(row => row.index < start && row.end > start);
  for (const row of ancestors) checkEpisode(row.marker, target);
  let ranges = [[start, end]];
  const tagged = headings.filter(row => row.index >= start && row.index < end && row.marker);
  if (target && tagged.length) {
    const depth = Math.min(...tagged.map(row => row.depth));
    const episodeRows = tagged.filter(row => row.depth === depth);
    const matches = episodeRows.filter(row => !names.episodesConflict(row.marker, target));
    if (!matches.length) throw new Error('找不到 ' + episode + ' 的段落，文件標為 ' + episodeRows.map(row => row.marker.id).join('、'));
    ranges = matches.map(row => [row.index, Math.min(end, row.end)]);
  }
  const contextTitles = headings.filter(row => ranges.some(([index]) => row.index < index && row.end > index)).map(row => row.title);
  return { ranges, contextTitles, headingRows: new Set(headings.map(row => row.index)) };
}

function hasManuscriptBody(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/gu, '').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').split(/\r?\n/u);
  return lines.some((line, i) => {
    if (/^\s*(?:#{1,6}\s|[~`]{3}|\[[^\]]+\]\([^)]+\)\s*$)/u.test(line) || /^\s*\|?\s*:?-{3}/u.test(lines[i + 1] ?? '')) return false;
    const content = line.trim().replace(/^[>\-+*\s]+/u, '').replace(/[【{<][^】}>]+[】}>]/gu, '').trim();
    if (/^(?:專案|项目|片名|原稿|原文|劇本版本|剧本版本|來源|来源|project|source|script version)\s*[：:]/iu.test(content)) return false;
    const value = content.split(/[：:]/u).pop().replace(/^[\s|*`]+|[\s|*`]+$/gu, '');
    return usableText(value);
  });
}

const roleNames = {
  director_plan: /director(?:'s)?[-_\s]*plan|video direction plan|(?:影片|視頻|视频)?導演(?:方案|計畫|计划|策劃|規劃)|导演(?:方案|计划|策划|规划)/iu,
  treatment: /director[-_\s]*treatment|\btreatment\b|導演闡述|导演阐述/iu,
  performance: /\bperformance\b|表演稿/iu,
};

function checkDocumentRole(id, file, heading, text) {
  const title = heading ?? /^\s*#{1,6}\s+(.+)$/mu.exec(text)?.[1] ?? '';
  const roles = value => Object.keys(roleNames).filter(role => roleNames[role].test(value));
  const marked = roles(title);
  if (!marked.length) marked.push(...roles(path.basename(file, path.extname(file))));
  if (marked.length && !marked.includes(id)) throw new Error('文件標示的用途與本項不符 ' + (title || path.basename(file)));
}

function documentFile({ entry, base }) {
  const name = typeof entry === 'string' ? entry : entry?.file;
  if (typeof name !== 'string' || !name.trim() || !textFile.test(name)) throw new Error('請指定現有的 Markdown 或文字文件');
  return path.resolve(base, name);
}

function hasStoryAnchor(text, bible, episodeData, script) {
  const anchors = [bible.project?.title, episodeData?.source_title];
  for (const rows of [bible.characters, bible.scenes, bible.props]) {
    if (Array.isArray(rows)) anchors.push(...rows.map(row => row?.name));
  }
  if (script?.entry) {
    const scriptFile = documentFile(script);
    if (fs.statSync(scriptFile, { throwIfNoEntry: false })?.isFile()) anchors.push(path.basename(scriptFile));
  }
  const candidates = anchors.filter(usableText).map(value => value.trim().toLowerCase());
  if (candidates.some(value => text.toLowerCase().includes(value))) return true;
  // During intake a bible can contain only the two models. A named source line identifies the script.
  const source = /^\s*(?:[-*>]\s*)?(?:專案|项目|片名|原稿|來源劇本|来源剧本|劇本版本|剧本版本|project|source(?: script)?|script(?: version)?)\s*[：:]\s*(.+)$/imu.exec(text)?.[1];
  return !candidates.length && usableText(source);
}

function checkDocuments(context, documents, errors) {
  const { bible, episodeData, episode } = context;
  const checked = [];
  const script = documents.find(({ id }) => id === 'script');
  for (const doc of documents.filter(({ id }) => id !== 'script')) {
    try {
      if (doc.entry === undefined) throw new Error('缺少文件，請補上或指定已有稿件的路徑');
      const file = documentFile(doc);
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('找不到 ' + file);
      const lines = documentText(file).split(/\r?\n/u);
      const heading = isObject(doc.entry) ? doc.entry.heading : undefined;
      const { ranges, contextTitles, headingRows } = episodeSections(lines, heading, episode, file);
      const excerpt = ranges.flatMap(([start, end]) => lines.slice(start, end).map((line, i) => ({ line, index: start + i })));
      const text = excerpt.map(row => row.line).join('\n');
      if (!hasManuscriptBody(excerpt.filter(row => !headingRows.has(row.index)).map(row => row.line).join('\n'))) {
        throw new Error('缺少可閱讀的正文，請補齊所選段落 ' + file);
      }
      checkDocumentRole(doc.id, file, heading, text);
      if (doc.id === 'director_plan' && !hasStoryAnchor([path.basename(file), ...contextTitles, text].join('\n'), bible, episodeData, script)) {
        throw new Error('請以專案名稱、劇本檔名或本作角色、場景、道具標明這份拍法的原稿依據 ' + file);
      }
      const canonical = fs.realpathSync(file);
      const same = checked.find(other => samePassage(other, { canonical, ranges }));
      if (same) throw new Error('與' + same.label + '指到同一份內容，請指定各自可閱讀的稿件或不同標題段落');
      checked.push({ id: doc.id, label: doc.label, file, heading, canonical, ranges });
    } catch (error) {
      errors.push(doc.label + '：' + error.message);
    }
  }
  return checked;
}

function samePassage(a, b) {
  return a.canonical === b.canonical && a.ranges.some(([start, end]) => b.ranges.some(([from, to]) => start < to && from < end));
}

export function productionPreflight({ bibleFile, bible, episode, episodeFile, episodeData, outDir, modelsOnly = false, allowHistoricalExport = false }) {
  const errors = [];
  const result = { models: {}, documents: [], errors };
  try {
    if (!isObject(bible)) throw new Error('設定檔需要 project 物件 ' + bibleFile);
    const project = isObject(bible.project) ? bible.project : {};
    let documents = [];
    if (episode && !modelsOnly) {
      const manifest = readWorkbenchConfiguration(episodeFile, episode);
      if (!isObject(manifest) || (manifest.documents !== undefined && !isObject(manifest.documents))) throw new Error('工作台的 documents 需要物件');
      documents = episodeDocuments(episodeFile, episode, outDir, manifest.documents ?? {}, bibleFile, project.director_plan);
    }
    if (allowHistoricalExport && project.director_plan === undefined &&
        !documents.some(doc => doc.id === 'director_plan' && doc.entry !== undefined) &&
        !fs.existsSync(path.join(path.dirname(path.resolve(bibleFile)), 'director-plan.md'))) return result;
    // The builder treats an episode's tool_profile as a complete snapshot.
    const profile = episodeData?.tool_profile;
    if (profile !== undefined && !isObject(profile)) errors.push('tool_profile 必須是本集的工具設定物件');
    const selected = productionModels(profile === undefined ? project : profile, profile === undefined ? 'project' : 'tool_profile');
    result.models = selected.models;
    errors.push(...selected.errors);
    if (documents.length) result.documents = checkDocuments({ bible, episodeData, episode }, documents, errors);
  } catch (error) { errors.push(error.message); }
  return result;
}

function episodeContext(bibleFile, input) {
  const dir = path.dirname(path.resolve(bibleFile));
  const givenFile = /\.json$/iu.test(input);
  let id = givenFile ? path.parse(input).name : input;
  if (!isEpisodeId(id)) throw new Error('集數無效 ' + input);
  const source = path.basename(dir) === 'shared' ? path.resolve(dir, '../episodes', id, 'source') : dir;
  const file = givenFile ? path.resolve(input) : path.join(source, id + '.json');
  const episodeData = fs.existsSync(file) || givenFile ? readJson(file) : undefined;
  if (episodeData !== undefined && !isObject(episodeData)) throw new Error('分鏡來源需要物件 ' + file);
  const declared = typeof episodeData?.episode === 'string' ? episodeData.episode.trim() : episodeData?.episode;
  const grouped = layout.episodeLayout(file);
  if (declared != null && declared !== '') {
    if (!isEpisodeId(declared)) throw new Error('分鏡來源的集數無效 ' + file);
    checkEpisode(names.parseEpisodeName(declared), names.parseEpisodeName(id));
    if (!givenFile && id !== declared && (!names.parseEpisodeName(id) || !names.parseEpisodeName(declared))) throw new Error('集數不符 ' + declared);
    if (givenFile) id = declared;
  } else if (givenFile) {
    id = names.parseEpisodeName(id)?.id ?? grouped?.episode;
    if (!id) throw new Error('請在分鏡來源標明 episode，檔名無法辨識集數 ' + file);
  }
  if (grouped && grouped.episode !== id) throw new Error('分集資料夾與集數不符 ' + file);
  return { episode: id, episodeFile: file, episodeData };
}

function main(args) {
  const modelsOnly = args.includes('--models-only');
  const [bibleFile, ...episodes] = args.filter(arg => arg !== '--models-only');
  if (!bibleFile || args.some(arg => arg.startsWith('-') && arg !== '--models-only')) {
    throw new Error('用法：node production_preflight.mjs [--models-only] <bible.json> [EP01 EP02 …]');
  }
  const bible = readJson(bibleFile);
  const assigned = [];
  for (const input of episodes.length ? episodes : [null]) {
    try {
      const target = input ? episodeContext(bibleFile, input) : {};
      const result = productionPreflight({ bibleFile, bible, ...target, modelsOnly });
      const label = target.episode ?? '專案';
      if (result.errors.length) throw new Error(result.errors.join('\n'));
      const episodeDocs = result.documents.filter(doc => doc.id !== 'director_plan');
      for (const doc of episodeDocs) {
        const other = assigned.find(record => record.episode !== target.episode && samePassage(record.doc, doc));
        if (other) throw new Error(doc.label + '與 ' + other.episode + ' 使用同一段，請指定本集的稿件或標題');
      }
      assigned.push(...episodeDocs.map(doc => ({ episode: target.episode, doc })));
      console.log('[' + label + '] 圖片模型 ' + result.models.image_tool + '｜影片模型 ' + result.models.video_tool);
      for (const doc of result.documents) console.log(doc.label + ' ' + doc.file + (doc.heading ? ' ' + doc.heading : ''));
    } catch (error) {
      console.error('[' + (input ?? '專案') + '] ' + error.message);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
