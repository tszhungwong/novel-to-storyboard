import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseScript } from './script_parse.mjs';
import names from './episode_names.cjs';
import layout from './project_layout.cjs';
import { readTakeSubmission } from './take_submission.mjs';
import { shotFrames } from './keyframe_review.mjs';
import { evaluateTake, eventText } from './take_review.mjs';
import { reviewCommand } from './review_stages.mjs';

const media = {
  video: /\.(mp4|webm|mov|m4v)$/i,
  image: /\.(png|jpe?g|webp|avif|gif)$/i,
  audio: /\.wav$/i,
  json: /\.json$/i,
  text: /\.(md|markdown|txt)$/i,
};

function localUrl(outDir, file) {
  const relative = path.relative(path.resolve(outDir), file);
  if (path.isAbsolute(relative)) throw new Error('工作台的附件需與輸出位於同一磁碟');
  return relative.split(path.sep).map(encodeURIComponent).join('/');
}

export function episodeMarker(title) {
  const normalized = title.normalize('NFKC').replace(/第\s*([零〇一二兩两三四五六七八九十百千]+)\s*集/gu, (_, number) => {
    const digits = '零一二三四五六七八九';
    let total = 0, digit = 0;
    for (const char of number.replace(/[兩两]/gu, '二').replace(/〇/gu, '零')) {
      if (digits.includes(char)) digit = digit * 10 + digits.indexOf(char);
      else { total += (digit || 1) * ({ 十: 10, 百: 100, 千: 1000 })[char]; digit = 0; }
    }
    return '第' + (total + digit) + '集';
  });
  const token = /(?:^|[^A-Za-z\d])((?:EP(?:isode)?\s*\d+|S\d+E\d+|第\s*\d+\s*集)(?:-\d+)?)(?=$|[^A-Za-z\d])/iu.exec(normalized)?.[1];
  return names.parseEpisodeName(token?.replace(/^ep(?:isode)?\s*/iu, 'EP'));
}

export function manuscriptHeadings(lines) {
  const headings = [], open = [];
  const firstText = lines.findIndex(line => line.trim());
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) continue;
    const match = /^(#{1,6})\s+(.+)$/u.exec(line);
    const title = match?.[2] ?? line;
    const setext = /^\s*(={2,}|-{2,})\s*$/u.exec(lines[index + 1] ?? '');
    let depth = match?.[1].length;
    if (!depth && setext) depth = setext[1][0] === '=' ? 1 : 2;
    if (!depth && index === firstText && episodeMarker(title)) depth = 1;
    if (!depth) continue;
    while (open.length && open[open.length - 1].depth >= depth) open.pop().end = index;
    const row = { index, depth, title, marker: episodeMarker(title), end: lines.length };
    headings.push(row);
    open.push(row);
  }
  return headings;
}

export function documentRange(lines, heading, episode, headings) {
  if (heading == null) return [0, lines.length];
  const outline = headings ?? manuscriptHeadings(lines);
  let candidates = outline.filter(row => lines[row.index].trim() === heading && /^#{1,6}\s+\S/u.test(heading));
  if (!candidates.length) throw new Error('找不到文件標題 ' + heading);
  const target = names.parseEpisodeName(episode);
  if (candidates.length > 1 && target) {
    candidates = candidates.filter(({ index }) => {
      const enclosing = outline.filter(row => row.marker && row.index <= index && row.end > index);
      return enclosing.length && enclosing.every(row => !names.episodesConflict(row.marker, target));
    });
  }
  if (candidates.length !== 1) throw new Error('找不到唯一的文件標題 ' + heading + (episode ? '（' + episode + '）' : ''));
  return [candidates[0].index, candidates[0].end];
}

export function documentText(file) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file));
  if (/[\u0000\uFFFD]/u.test(text)) throw new Error('文件需使用可閱讀的 UTF-8 文字 ' + file);
  return text;
}

function fileDigest(file) {
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function verifyFile(file, expected, digest = fileDigest(file)) {
  if (digest !== expected) throw new Error('驗收附件摘要不符 ' + path.basename(file));
}

// take_review 匯出的 PCM WAV，按畫面欄寬縮成等時距峰值。
function waveform(file) {
  const wav = fs.readFileSync(file);
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return [];
  let format, data;
  for (let at = 12; at + 8 <= wav.length;) {
    const type = wav.toString('ascii', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const start = at + 8;
    if (size > wav.length - start) break;
    if (type === 'fmt ' && size >= 16) format = wav.subarray(start, start + size);
    if (type === 'data') data = wav.subarray(start, start + size);
    at = start + size + (size % 2);
  }
  if (!format || !data || format.readUInt16LE(0) !== 1 || format.readUInt16LE(14) !== 16) return [];
  const stride = format.readUInt16LE(12);
  if (stride < 2 || stride % 2) return [];
  const frames = Math.floor(data.length / stride);
  if (!frames) return [];
  const peaks = Array(Math.min(450, frames)).fill(0);
  for (let i = 0; i < frames; i++) {
    const bin = Math.floor(i * peaks.length / frames);
    for (let channel = 0; channel < stride; channel += 2) {
      peaks[bin] = Math.max(peaks[bin], Math.abs(data.readInt16LE(i * stride + channel)));
    }
  }
  return peaks.map((peak) => Math.round(peak / 32768 * 1000) / 1000);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

export function workbenchManifest(episodeFile, episode) {
  return path.join(path.dirname(path.resolve(episodeFile)), episode + '-workbench.json');
}

export function readWorkbenchConfiguration(episodeFile, episode) {
  const manifest = workbenchManifest(episodeFile, episode);
  return fs.existsSync(manifest) ? readJson(manifest) : {};
}

// Declared paths take precedence over discovered files, including when the declared file is missing.
export function episodeDocuments(episodeFile, episode, outDir, documents, bibleFile, projectPlan) {
  const folder = path.dirname(path.resolve(episodeFile));
  const normalOut = layout.episodeOutputDir(episodeFile);
  const bibleFolder = path.dirname(path.resolve(bibleFile ?? layout.episodeLayout(episodeFile)?.bible ?? episodeFile));
  const episodePlan = Object.prototype.hasOwnProperty.call(documents, 'director_plan');
  const choices = [
    ['script', '劇本', documents.script, folder, [episode + '-script.md']],
    ['treatment', '導演闡述', documents.treatment, folder, [outDir ?? normalOut, normalOut, folder]
      .map(dir => path.resolve(dir, episode + '-director-treatment.md'))],
    ['performance', '表演稿', documents.performance, folder, [path.join('performance', episode + '-performance.md'), episode + '-performance.md',
      path.join('表演稿', episode + '-表演稿.md')]],
    ['director_plan', '影片導演方案', episodePlan ? documents.director_plan : projectPlan, episodePlan ? folder : bibleFolder,
      [path.join(folder, episode + '-director-plan.md'), path.join(bibleFolder, 'director-plan.md')]],
  ];
  return choices.map(([id, label, declared, base, defaults]) => {
    const entry = declared === undefined ? defaults.find(candidate => fs.statSync(path.resolve(base, candidate), { throwIfNoEntry: false })?.isFile()) : declared;
    return { id, label, entry, base };
  });
}

const assetStages = new Set(['asset', 'setup', 'first_frame', 'last_frame', 'keyframe']);
const isImageAsset = (task) => assetStages.has(task.stage) && (!task.media || task.media === 'image');

export function loadWorkbench(episodeFile, episode, shots, outDir, warn, tasks = [], options = {}) {
  const manifest = workbenchManifest(episodeFile, episode);
  const folder = path.dirname(manifest);
  const linkDir = options.linkDir ?? outDir;
  const configuration = readWorkbenchConfiguration(episodeFile, episode);
  const { title, openShot, documents = {}, shots: attachmentMap = {}, assets = {} } = configuration;
  const ids = new Set(shots.map((shot) => shot.id));
  for (const id of [...Object.keys(attachmentMap), ...(openShot ? [openShot] : [])]) {
    if (!ids.has(id)) throw new Error('工作台找不到鏡號 ' + id);
  }
  function resolveFile(value, kind, context, base = folder) {
    if (typeof value !== 'string' || !media[kind].test(value)) {
      throw new Error('工作台附件格式不符 ' + String(value));
    }
    const file = path.resolve(base, value);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      warn(context, '找不到工作台附件 ' + value);
      return null;
    }
    return file;
  }
  const imageIds = new Set(tasks.filter(isImageAsset).map((task) => task.id));
  const assetFiles = new Map();
  if (options.sharedDirectory) {
    const sharedFile = path.join(options.sharedDirectory, 'workbench.json');
    const bindings = fs.existsSync(sharedFile) ? readJson(sharedFile).assets ?? {} : {};
    for (const [name, value] of Object.entries(bindings)) {
      const id = options.assetAliases?.[name] || name;
      if (!id.startsWith('asset:')) throw new Error('共用工作台只接受共用圖片素材 ' + id);
      if (!tasks.some((task) => task.id === id && task.stage === 'asset' && isImageAsset(task))) continue;
      const file = resolveFile(value, 'image', id, options.sharedDirectory);
      assetFiles.set(id, file ? localUrl(linkDir, file) : null);
    }
  }
  for (const [name, value] of Object.entries(assets)) {
    const id = options.assetAliases?.[name] || name;
    if (!imageIds.has(id)) {
      const oldFrame = /^(.*):(?:first|tail|last|keyframe:[\p{L}\p{N}][\p{L}\p{N}_-]*)$/u.exec(id);
      if ((oldFrame && ids.has(oldFrame[1])) || /^external:.+ (?:場景|走位)平面圖$/u.test(id)) {
        warn(id, '本版製作清單未採用這份工作台附件：' + value);
        continue;
      }
      throw new Error('工作台找不到圖片素材 ' + id);
    }
    const file = resolveFile(value, 'image', id);
    assetFiles.set(id, file ? localUrl(linkDir, file) : null);
  }
  const docs = episodeDocuments(episodeFile, episode, outDir, documents, options.bibleFile, options.projectPlan)
    .filter(({ id, entry }) => id !== 'director_plan' || entry !== undefined).map(({ id, label, entry, base }) => {
    if (!entry) return { id, label };
    const file = resolveFile(typeof entry === 'string' ? entry : entry.file, 'text', label, base);
    if (!file) return { id, label, missing: true };
    let text = documentText(file);
    if (entry.heading != null) {
      const lines = text.split(/\r?\n/u);
      text = lines.slice(...documentRange(lines, entry.heading, episode)).join('\n');
    }
    const doc = { id, label, url: localUrl(linkDir, file), text };
    if (id === 'script') {
      const { episodes } = parseScript(text, { defaultEpisode: names.parseEpisodeName(episode)?.number });
      doc.sceneLines = episodes.flatMap((episode) => episode.scenes.map((scene) => scene.lineNo));
    }
    return doc;
  });
  const attachments = Object.fromEntries(Object.entries(attachmentMap).map(([id, entry]) => {
    const currentShot=shots.find(s=>s.id===id);
    const used = new Set();
    const takes = (entry.takes || []).map((take) => {
      const takeId = take.id;
      if (typeof takeId !== 'string' || !takeId.trim() || used.has(takeId) || !take.label?.trim()) {
        throw new Error(id + ' 的試片需要各自的 id 與 label');
      }
      used.add(takeId);
      if (take.status && !['試片', '待返修', '已採用'].includes(take.status)) {
        throw new Error(id + ' 試片狀態須為「試片」、「待返修」或「已採用」');
      }
      const missing = [];
      const attachment = (key, kind, label) => {
        const file = resolveFile(take[key], kind, id + ' ' + take.label);
        if (!file) missing.push(label);
        return file;
      };
      const url = (file) => file ? localUrl(linkDir, file) : null;
      const clip = attachment('clip', 'video', '影片');
      const auditFile = take.audit ? attachment('audit', 'json', '聲畫驗收單') : null;
      const audit = clip && auditFile ? readJson(auditFile) : null;
      const clipDigest = clip && (audit || take.submission !== undefined) ? fileDigest(clip) : null;
      if (audit) {
        if (audit.shotId !== id || !Array.isArray(audit.events) || !Array.isArray(audit.order) ||
            !['pass', 'fail', 'unreviewed'].includes(audit.status)) {
          throw new Error(id + ' 的聲畫驗收單不屬於這個鏡頭或格式不符');
        }
        verifyFile(clip, audit.clipSha256, clipDigest);
        if (currentShot?.take_review && audit.status==='pass') {
          // A saved attachment may predate a change to the edit or timing rules.
          const spec=currentShot.take_review;
          const matches=spec.events.length===audit.events.length && spec.events.every((e,i)=>{
            const old=audit.events[i];
            return old.id===e.id && old.at===e.at && old.frame===e.frame && old.audio===e.audio && old.status==='seen';
          });
          if (matches && Number.isFinite(audit.actualDuration) && audit.actualDuration>0) {
            const actual=Object.fromEntries(audit.events.map(e=>[e.id,e.observed]));
            if (Object.values(actual).every(t=>Number.isFinite(t) && t>=0 && t<audit.actualDuration))
              Object.assign(audit,evaluateTake(spec,audit.actualDuration,actual,currentShot.duration));
            else audit.status='unreviewed';
          } else audit.status='unreviewed';
        }
      }
      let submission;
      if (take.submission !== undefined) {
        try {
          const file = attachment('submission', 'json', '送件紀錄');
          if (file) {
            const record = readTakeSubmission(readJson(file));
            if (record.shotId !== id || record.clipSha256 !== clipDigest) {
              throw new Error('送件紀錄與這版試片的鏡號或影片摘要不符');
            }
            submission = { ...record, url: url(file) };
          }
        } catch (error) {
          missing.push('送件紀錄');
          warn(id + ' ' + take.label, '無法載入此試片的送件紀錄。' + error.message);
        }
      }
      const audio = take.audio ? attachment('audio', 'audio', '音軌') : null;
      if (audio && audit) verifyFile(audio, audit.audio?.sha256);
      const events = audit?.events.map(({ id: eventId, at, observed, frame, audio: description, status }) => ({
        id: eventId, label: take.eventLabels?.[eventId] || eventId, at, observed, frame, audio: description, status,
      }));
      const poster = take.poster ? attachment('poster', 'image', '試片預覽圖') : null;
      const assets = {};
      for (const [key, label] of [['first', '試片首幀'], ['tail', '試片尾幀']]) {
        if (!take[key]) continue;
        const file = attachment(key, 'image', label);
        if (file) assets[key] = url(file);
      }
      let status = take.status || (audit?.status === 'fail' ? '待返修' : '試片');
      if (status === '已採用' && (take.audit || currentShot?.take_review) && audit?.status !== 'pass') {
        status = audit?.status === 'fail' ? '待返修' : '試片';
        warn(id + ' ' + take.label, '聲畫驗收還不能支持採用，工作台先顯示為「' + status + '」');
      }
      return {
        id: takeId, label: take.label, clip: url(clip), status,
        poster: url(poster), duration: clip ? audit?.actualDuration ?? take.duration ?? null : null,
        waveform: audio ? waveform(audio) : [], notes: take.notes || '',
        audit: audit ? { status: audit.status, notes: audit.notes, events, order: audit.order,
          url: url(auditFile) } : null,
        assets, ...(submission ? { submission } : {}), ...(missing.length ? { missing } : {}),
      };
    });
    return [id, { title: entry.title, takes }];
  }));
  return { title, openShot, docs, attachments, assetFiles };
}

// A snapshot only. Never put a ledger, private replies or a signature into a production plan.
export function reviewSnapshot(file, plan, workbenchDir) {
  if (!file || !fs.existsSync(file+'.review.json')) return;
  try {
    const {current,batches} = reviewCommand(file,'status');
    const {stage,state,version,items=[],stale=[]}=current;
    const snapshot={stage,state,version,pending:items.filter(i=>i.state==='pending').length,stale:stale.length};
    // A submitted page is immutable. Keep only local basenames, never paths or user replies.
    const sealed = Object.values(batches).flatMap(b=>b.items)
      .map(i=>path.resolve(path.dirname(file),i.file))
      .filter(p=>/\.html?$/i.test(p) && workbenchDir && !path.relative(workbenchDir,path.dirname(p)))
      .map(p=>path.basename(p));
    if (sealed.length) snapshot.sealed=sealed;
    // --workbench-only can have newer source data than the approved production plan.
    if (batches.board) {
      let disk;
      try { disk=JSON.parse(fs.readFileSync(file,'utf8')); }
      catch { return {...snapshot,state:'unavailable'}; }
      if (JSON.stringify(disk)!==JSON.stringify(plan))
        return {...snapshot,stage:'board',state:'changed',stale:Math.max(1,snapshot.stale)};
    }
    return snapshot;
  } catch {
    return {stage:null,state:'unavailable',pending:0,stale:0};
  }
}

export function workbenchData({ outDir, episodeOut = outDir, episode, project, shots, scenes, setups = [], sourceTitle, plan, planPath, input, issues, assetNames, projectDir, displayFocus }) {
  const cells = new Map(setups.map(s => [s.id, s.grid_cell]));
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  const source = new Map(shots.map((shot) => [shot.id, shot]));
  const sceneNames = new Map(scenes.map((scene) => [scene.id, scene.name]));
  const value = (entry) => typeof entry === 'string' ? entry : entry?.zh || entry?.[plan.languages[0]] || '';
  const localized = entries => Object.fromEntries(plan.languages.filter(lang => entries?.[lang]).map(lang => [lang, entries[lang]]));
  const describeTask = (id) => {
    const task = tasks.get(id);
    if (!task) return null;
    return {
      id: task.id, label: task.label, duration: task.duration, prompts: localized(task.prompts), negatives: localized(task.negativePrompts),
      instructions: task.instructions,
      optional: (task.optionalReferences || []).map(item => ({id: item.taskId, label: tasks.get(item.taskId)?.label ?? item.taskId})),
      inputs: task.inputs.map((item) => ({
        id: item.taskId, role: item.role, label: tasks.get(item.taskId)?.label ?? item.taskId, use: item.use, ignore: item.ignore,
      })),
    };
  };
  const frameUses = new Map(plan.shots.flatMap(shot => (shot.keyframes || []).map(frame => [frame.taskId, frame.use])));
  const library = plan.tasks.filter(isImageAsset).map((task) => {
    const raw = source.get(task.shotId);
    const file = task.sourceFile && media.image.test(task.sourceFile) ? path.resolve(projectDir, task.sourceFile) : null;
    const image = input.assetFiles.has(task.id) ? input.assetFiles.get(task.id)
      : file && fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? localUrl(outDir, file) : null;
    return {
      ...describeTask(task.id), stage: task.stage, kind: task.kind, aspect: task.aspect, shot: task.shotId, image,
      name: value(assetNames.get(task.label.split(' ')[0])),
      design: value(task.stage === 'first_frame' ? raw?.frame : task.stage === 'last_frame' ? raw?.end : frameUses.get(task.id)),
      ...(task.color ? { color: task.color } : {}),
      ...(task.kind === 'crop_grid_cell' ? { cell: task.cell } : task.sceneView ? { cell: task.sceneView.cell } : {}),
    };
  });
  const lastFrames = new Map(library.filter((asset) => asset.kind === 'extract_last_frame').map((asset) => [asset.shot, asset.id]));
  let time = 0;
  const entries = plan.shots.map((shot, index) => {
    const raw = source.get(shot.id);
    const attachment = input.attachments[shot.id];
    const start = time;
    time = Math.round((time + shot.duration) * 1000) / 1000;
    const merges = (plan.merges || []).filter((merge) => merge.shots.some((segment) => segment.id === shot.id));
    const video = describeTask(shot.video);
    const frames = shotFrames(shot).map(({ label, taskId }) => ({ label, id: taskId }));
    return {
      direction: {
        setup: raw.setup, cell: cells.get(raw.setup), lens: value(raw.lens) || raw.lens,
        frame: value(raw.frame), end: value(raw.end), light: value(raw.light), sound: value(raw.sound),
        risk: value(raw.risk), continuity: value(raw.continuity),
        cast: (raw.cast || []).map(c => ({char: c.char, pos: value(c.pos), gaze: value(c.gaze), hands: value(c.hands), face: value(c.face)})),
        video_beats: (raw.video_beats || []).map(b => ({at:b.at, text:value(b.text)})),
      },
      id: shot.id, title: attachment?.title || value(raw.action) || shot.id, start, end: time,
      duration: shot.duration, scene: shot.scene, sceneName: value(sceneNames.get(shot.scene)) || shot.scene,
      angle: value(raw.angle), size: value(raw.size), camera: value(raw.camera), action: value(raw.action),
      line: value(raw.line?.text), startFrame: shot.firstFrame ? value(raw.frame) : '', endFrame: shot.tailFrame ? value(raw.end) : '',
      videoInputs: video?.inputs, videoInstructions: video?.instructions,
      post: shot.dub ? [shot.dub,shot.post].filter(Boolean).join('；') : shot.post,
      acceptance: displayFocus ? displayFocus(raw, index) : shot.acceptance, review: shot.takeReview ?? null,
      ...(shot.takeReview ? {eventNotes:shot.takeReview.events.map(e=>eventText(e))} : {}),
      frameAssets: [
        ...frames,
        { label: '影片末幀', id: lastFrames.get(shot.id) },
      ].filter(({ id }) => tasks.has(id)),
      takes: attachment?.takes ?? [], prompts: [
        { label: '影片', task: video },
        ...frames.map(({ label, id }) => ({ label, task: describeTask(id) })),
        ...merges.map((merge) => ({ label: merge.id + ' 合併', task: describeTask(merge.video) })),
      ].filter(({ task }) => task && Object.keys(task.prompts).length),
    };
  });
  // Use the merged rail only when each shot belongs to exactly one playable group in order.
  const segments = (plan.merges || []).flatMap(group => group.shots.map(part => ({ part, group })));
  const fullGroups = segments.length > 0 && segments.length === entries.length && segments.every(({part, group}, i) =>
    part.id === entries[i].id && entries[i].prompts.some(p => p.task.id === group.video));
  const exports = [['分鏡表', '-storyboard.md'], ['逐鏡表', '-shots.csv'], ['粗剪時間線', '-animatic.csv'], ['臨時字幕', '.srt']]
    .map(([label, suffix]) => ({ label, file: path.resolve(episodeOut, episode + suffix) }))
    .filter(({ file }) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat?.isFile() && (!file.endsWith('.srt') || stat.size > 0);
    })

    .map(({ label, file }) => ({ label, url: localUrl(outDir, file) }));
  return {
    title: input.title || value(project.title) || '小說轉分鏡', episode, sourceTitle, duration: time,
    aspect: plan.aspect, languages: plan.languages, shots: entries, docs: input.docs, issues: [...issues], library,
    assetUsage: plan.assetUsage, fullGroups,
    ...(plan.filmReview ? {filmReview:plan.filmReview} : {}),
    ...(plan.actionDirection ? {actionDirection: plan.actionDirection} : {}),
    ...(plan.sceneDirection ? {sceneDirection: plan.sceneDirection} : {}),
    ...(plan.directorSupervision ? {directorSupervision:plan.directorSupervision,
      directorReview:reviewSnapshot(planPath,plan,outDir)} : {}),
    merges: (plan.merges || []).map(({id, from, to, duration, generatedDuration, video, why, shots}) => ({
      id, from, to, duration, generatedDuration, video, why: (plan.mergeAssumption ? '多镜试排，图数和切镜能力待核。' : '') + value(why),
      shots: shots.map(({id, start, end}) => ({id, start, end})),
    })),
    openShot: input.openShot ?? entries.find((entry) => entry.takes.length)?.id ?? entries[0]?.id,
    exports,
  };
}

function writeWorkbench(destination, payload) {
  const sealed = new Set((payload.episodes || [payload]).flatMap(ep=>ep.directorReview?.sealed || [])
    .map(name=>name.toLowerCase()));
  if (sealed.has(path.basename(destination).toLowerCase())) {
    const stem=destination.slice(0,-5);
    let suffix=1;
    do {
      destination=stem+'.preview'+(suffix===1?'':'-'+suffix)+'.html';
      suffix++;
    } while (sealed.has(path.basename(destination).toLowerCase()));
  }
  const readTemplate = (name) => fs.readFileSync(new URL('./workbench/' + name, import.meta.url), 'utf8');
  const inserts = {
    STYLES: readTemplate('workbench.css'),
    SCRIPT: ['workbench.js', 'document-reader.js', 'asset-library.js', 'studio.js'].map(readTemplate).join('\n'),
    DATA: JSON.stringify(payload).replace(/</g, '\\u003c'),
  };
  const html = readTemplate('index.html').replace(/<!-- (STYLES|SCRIPT|DATA) -->/g, (_, key) => inserts[key]);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, html, { flag: 'wx' });
    fs.renameSync(temporary, destination);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return destination;
}

export function renderWorkbench(options) {
  return writeWorkbench(path.join(options.outDir, options.episode + '-workbench.html'), workbenchData(options));
}

export function projectWorkbenchPath(bibleFile) {
  const shared = path.dirname(path.resolve(bibleFile));
  return path.basename(shared) === 'shared' && path.basename(bibleFile) === 'bible.json'
    ? path.join(shared, 'out', 'workbench.html') : null;
}

export function renderProjectWorkbench({ bibleFile, cli, current, warn }) {
  const destination = projectWorkbenchPath(bibleFile);
  if (!destination) throw new Error('全劇工作台需要 shared/bible.json 與同層的 episodes/ 資料夾。');
  const episodesDir = path.resolve(path.dirname(bibleFile), '../episodes');
  const sources = fs.readdirSync(episodesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({ name, file: path.join(episodesDir, name, 'source', name + '.json') }))
    .filter(({ file }) => names.classifyProjectFile(file) === 'episode' && fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const episodes = [];
  const unavailable = [];
  const shared = new Map();
  for (const { name, file } of sources) {
    let data = current?.episode === name ? current : null;
    if (!data) {
      const result = spawnSync(process.execPath, [cli, bibleFile, file, '--workbench-data', path.dirname(destination)],
        { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
      if (result.status === 0) {
        data = JSON.parse(result.stdout);
      } else {
        const lines = (result.stderr || result.stdout || '').split(/\r?\n/u).filter(Boolean);
        const errors = lines.filter((line) => /^\s*\[錯誤\]/u.test(line));
        const reason = result.error?.message || (errors.length ? errors.slice(0, 8) : lines.slice(-8)).join('\n');
        unavailable.push({ episode: name, reason });
        warn(name, '工作台未載入此集。' + (reason ? '\n' + reason : ''));
        continue;
      }
    }
    const library = [];
    for (const item of data.library) {
      if (item.stage !== 'asset' || !item.id.startsWith('asset:')) {
        library.push(item);
        continue;
      }
      if (!shared.has(item.id)) shared.set(item.id, new Map());
      const variants = shared.get(item.id);
      const key = JSON.stringify(item);
      if (!variants.has(key)) variants.set(key, { item, episodes: [] });
      variants.get(key).episodes.push(name);
    }
    episodes.push({ ...data, library });
  }
  if (!episodes.length) throw new Error('找不到可載入的正式分鏡集數。');
  return writeWorkbench(destination, {
    title: episodes[0].title,
    episodes, unavailable, sharedAssets: Array.from(shared.values(), (variants) => Array.from(variants.values())),
  });
}
