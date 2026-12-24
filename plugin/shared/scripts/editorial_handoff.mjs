import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { checkMedia } from './check_media.mjs';
import { checkDeliveryClip } from './merged_media.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const named = value => typeof value === 'string' && value.trim() !== '';
function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function digest(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const sha = createHash('sha256'), buf = Buffer.allocUnsafe(1024 * 1024);
    let n;
    while ((n = fs.readSync(fd, buf))) sha.update(buf.subarray(0, n));
    return sha.digest('hex');
  } finally { fs.closeSync(fd); }
}

function postInfo(postFile, timelineSha256, frames) {
  if (!postFile) return null;
  const bytes = fs.readFileSync(postFile), post = JSON.parse(bytes);
  const keys = (obj, list) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).every(key => list.includes(key));
  requireValue(keys(post, ['timelineSha256','colorTransform','stems','reviews']) &&
    post.timelineSha256 === timelineSha256, '後期紀錄欄位有誤或時間線版本不符');
  const { colorTransform, stems = [], reviews = [] } = post;
  requireValue((colorTransform === undefined || named(colorTransform)) &&
    Array.isArray(stems) && Array.isArray(reviews), '調色、分軌或審閱欄位有誤');
  function asset(entry, audio) {
    requireValue(named(entry.file), '請指定分軌或審閱報告檔');
    const file = path.resolve(path.dirname(postFile), entry.file);
    requireValue(fs.statSync(file).isFile() && fs.statSync(file).size > 0, '後期檔案為空');
    if (audio) checkMedia(file, 'audio');
    return { ...entry, file, digest: digest(file) };
  }
  return { postSha256: hash(bytes), colorTransform: colorTransform ?? null,
    stems: stems.map(stem => {
      requireValue(keys(stem, ['role','file','syncFrame']) && named(stem.role) &&
        Number.isSafeInteger(stem.syncFrame) && stem.syncFrame >= 0 && stem.syncFrame < frames,
      '聲音分軌缺角色或同步幀超界');
      return asset(stem, true);
    }),
    reviews: reviews.map(review => {
      requireValue(keys(review, ['file','startFrame','endFrame']) &&
        Number.isSafeInteger(review.startFrame) && Number.isSafeInteger(review.endFrame) &&
        review.startFrame >= 0 && review.startFrame < review.endFrame && review.endFrame <= frames,
      '審閱區間有誤');
      return asset(review, false);
    }) };
}

export function conform(timeline, root, rate, io = {digest, checkDeliveryClip}) {
  const { shots, episode, subtitles } = timeline;
  requireValue(named(episode) && Array.isArray(shots) && shots.length && Array.isArray(subtitles),
    '時間線缺少集號、鏡頭或字幕陣列');
  const media = new Map(), byId = new Map();
  function readVideo(name, sha) {
    requireValue(named(name) && typeof sha === 'string' && /^[a-f0-9]{64}$/.test(sha), '缺少來源或摘要，請重建時間線');
    const file = path.resolve(root, name);
    if (!media.has(file)) {
      requireValue(io.digest(file) === sha, '影片摘要不符：' + file);
      const { frameEdges, videoOffset } = io.checkDeliveryClip(file, { includeFrameEdges: true });
      requireValue(!videoOffset, '影片首幀有偏移，請先對齊聲畫：' + file);
      requireValue(frameEdges.every((edge, i) => Math.abs(edge - i / rate) <= 0.0000011),
        '影片非指定固定幀率：' + file);
      media.set(file, { file, digest: sha, frames: frameEdges.length - 1 });
    }
    requireValue(media.get(file).digest === sha, '同檔摘要不一致：' + file);
    return media.get(file);
  }
  let at = 0, frames = 0;
  const edits = shots.map(shot => {
    const use = shot?.useId === undefined ? shot?.id : shot.useId;
    requireValue(named(shot?.id) && named(use) && !byId.has(use), '缺少鏡號或鏡號重複，重放請指定唯一 useId');
    const { id, start, end, duration } = shot;
    requireValue(start === at && Number.isFinite(end) && Number.isFinite(duration) &&
      end > start && duration > 0 && Math.abs(end - start - duration) < 1e-7, id + ' 成片剪點或長度錯誤');
    requireValue([shot.videoOffset, shot.sourceVideoOffset].every(v => v === undefined || v === 0),
      id + ' 影片首幀有偏移，請先對齊聲畫');
    const merged = ['mergeId','sourceFile','sourceDigest','sourceStart','sourceEnd','sourceVideoOffset'].some(k => k in shot);
    if (merged) requireValue(named(shot.mergeId) && Number.isFinite(shot.sourceStart) &&
      Number.isFinite(shot.sourceEnd) && shot.sourceStart >= 0 && shot.sourceEnd > shot.sourceStart &&
      Math.abs(shot.sourceEnd - shot.sourceStart - duration) < 1e-7, id + ' 合併來源剪點錯誤');
    const clip = readVideo(shot.file, shot.digest);
    const { original } = shot;
    if (original !== undefined) requireValue(!merged && original &&
      Number.isSafeInteger(original.startFrame) && Number.isSafeInteger(original.endFrame) &&
      original.startFrame >= 0 && original.startFrame < original.endFrame, id + ' 逐鏡來源幀界錯誤或與合併來源衝突');
    const source = original ? readVideo(original.file, original.digest) :
      merged ? readVideo(shot.sourceFile, shot.sourceDigest) : clip;
    const from = original ? original.startFrame / rate : merged ? shot.sourceStart : 0;
    const to = original ? original.endFrame / rate : merged ? shot.sourceEnd : duration;
    const sourceIn = Math.round(from * rate), sourceOut = Math.round(to * rate);
    const recordIn = frames, recordOut = frames + clip.frames;
    requireValue(Math.abs(sourceIn / rate - from) <= 0.0000011 && Math.abs(sourceOut / rate - to) <= 0.0000011 &&
      sourceOut <= source.frames && sourceOut - sourceIn === clip.frames && Math.round(end * rate) === recordOut,
      id + ' 原片幀界、分切檔或成片幀數不符');
    byId.set(use, shot);
    at = end;
    frames = recordOut;
    return { id, ...(shot.useId ? {useId: use} : {}), mergeId: shot.mergeId, clip, source, sourceIn, sourceOut, recordIn, recordOut,
      headFrames: sourceIn, tailFrames: source.frames - sourceOut };
  });
  requireValue(at === timeline.duration, '時間線總長錯誤');
  const cues = subtitles.map(cue => {
    const shot = byId.get(cue?.shotId);
    const last = cue?.endShotId === undefined ? shot : byId.get(cue.endShotId);
    requireValue(shot && last && named(cue.text) && Number.isFinite(cue.start) && Number.isFinite(cue.end) &&
      cue.start >= shot.start && cue.start < shot.end && cue.start < cue.end && cue.end > last.start && cue.end <= last.end &&
      (cue.estimated === undefined || typeof cue.estimated === 'boolean'), '字幕缺欄或超出鏡頭');
    return { ...cue, estimated: cue.estimated ?? true };
  });
  return { episode, frames, edits, subtitles: cues };
}

function otio(cut, rate, timelineSha256) {
  const time = value => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate });
  const range = (start, length) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start), duration: time(length) });
  const item = (schema, name, source_range = null, metadata = {}) => ({
    OTIO_SCHEMA: schema, name, metadata, source_range, effects: [], markers: [], enabled: true });
  const clips = cut.edits.map(({id, useId, source, sourceIn, sourceOut}) => ({
    ...item('Clip.2', useId ?? id, range(sourceIn, sourceOut - sourceIn), useId ? {shotId: id} : {}),
    active_media_reference_key: 'DEFAULT_MEDIA',
    media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name: path.basename(source.file),
      metadata: { sha256: source.digest }, target_url: pathToFileURL(source.file).href,
      available_range: range(0, source.frames) } }
  }));
  return { OTIO_SCHEMA: 'Timeline.1', name: cut.episode, metadata: { timelineSha256 },
    global_start_time: time(0), tracks: { ...item('Stack.1', 'tracks'),
      children: [{ ...item('Track.1', 'V1'), kind: 'Video', children: clips }] } };
}

function main(args) {
  const verify = args[0] === '--verify';
  const [input, dir, fps, post] = verify ? [args[1], args[2], null, args[3]] : args;
  requireValue([3,4].includes(args.length) && named(input) && named(dir) && (args.length === 3 || named(post)),
    '用法：editorial_handoff.mjs timeline.json 新目錄 fps [post.json] 或 --verify timeline.json 目錄 [post.json]');
  const manifest = path.join(dir, 'handoff.json'), edit = path.join(dir, 'edit.otio');
  const raw = fs.readFileSync(input), timelineSha256 = hash(raw);
  const frameRate = verify ? JSON.parse(fs.readFileSync(manifest)).frameRate : fps;
  requireValue(typeof frameRate === 'string' && /^[1-9]\d*(?:\/[1-9]\d*)?$/.test(frameRate), '幀率請用正整數或分數');
  const [n,d = 1] = frameRate.split('/').map(Number);
  requireValue(Number.isSafeInteger(n) && Number.isSafeInteger(d), '幀率超出範圍');
  const cut = conform(JSON.parse(raw), path.dirname(input), n / d);
  const editorial = json(otio(cut, n / d, timelineSha256));
  const details = json({ schemaVersion: 1, timelineSha256, frameRate, otioSha256: hash(editorial),
    ...cut, post: postInfo(post, timelineSha256, cut.frames) });
  if (verify) {
    requireValue(fs.readFileSync(edit, 'utf8') === editorial && fs.readFileSync(manifest, 'utf8') === details,
      '交接檔與時間線、素材或後期紀錄不符');
  } else {
    fs.mkdirSync(dir);
    fs.writeFileSync(edit, editorial, { flag: 'wx' });
    fs.writeFileSync(manifest, details, { flag: 'wx' });
  }
  console.log(JSON.stringify({ manifest, edit, frames: cut.frames, timelineSha256, action: verify ? 'verified' : 'exported' }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
