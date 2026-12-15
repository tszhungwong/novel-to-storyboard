import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { checkMedia, getFfmpeg } from './check_media.mjs';
import { parseAspect } from './aspect_ratio.mjs';

const seconds = value => Number(value.toFixed(6));

function ffmpeg(program, args) {
  const result = spawnSync(program, ['-nostdin', '-v', 'error', '-xerror', ...args],
    { windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0 || result.stderr.trim()) throw new Error(result.error?.message || result.stderr || 'FFmpeg 處理失敗');
  return result.stdout;
}

// Decode timestamped frames. Container duration may include an audio-only tail.
function videoFrames(program, file) {
  const log = ffmpeg(program, ['-i', file, '-map', '0:V:0', '-an', '-fps_mode', 'passthrough',
    '-enc_time_base:v', 'demux', '-c:v', 'wrapped_avframe', '-f', 'framecrc', '-']);
  const timeBase = /^#tb 0: (\d+)\/(\d+)\s*$/m.exec(log);
  const frames = log.split(/\r?\n/).filter(line => /^0,/.test(line)).map(line => line.split(',').map(Number));
  if (!timeBase || !frames.length) throw new Error('無法讀取來源影片的影格時間');
  const scale = Number(timeBase[1]) / Number(timeBase[2]);
  const last = frames.at(-1);
  if (last[3] <= 0) throw new Error('來源最後一幀的時長不明');
  const edges = [...frames.map(frame => seconds(frame[2] * scale)), seconds((last[2] + last[3]) * scale)];
  const dimensions = /^#dimensions 0: (\d+)x(\d+)\s*$/m.exec(log);
  const pixelAspect = /^#sar 0: (\d+)\/(\d+)\s*$/m.exec(log);
  return {
    edges, width: Number(dimensions?.[1]), height: Number(dimensions?.[2]),
    pixelRatio: Number(pixelAspect?.[1]) / Number(pixelAspect?.[2]) || 1,
  };
}

const frameEdges = (program, file) => videoFrames(program, file).edges;

export function checkDeliveryClip(file, { aspect, minimum, maximum, audio, includeFrameEdges }) {
  checkMedia(file, 'video');
  const { edges, width, height, pixelRatio } = videoFrames(getFfmpeg(), file);
  const duration = seconds(edges.at(-1) - edges[0]);
  const tolerance = Math.min(.1, edges.at(-1) - edges.at(-2)) + .000001;
  if (!width || !height || duration <= 0) throw new Error('無法驗證影片畫幅或有效片長');
  if (aspect) {
    const parsed = parseAspect(aspect);
    if (!parsed) throw new Error('製作清單畫幅格式不符：' + aspect);
    const { ratio } = parsed;
    if (Math.abs(width * pixelRatio - height * ratio) > Math.max(1.5, ratio * 1.5)) {
      throw new Error('影片畫幅 ' + width + '×' + height + ' 不符合 ' + aspect);
    }
  }
  if ((Number.isFinite(minimum) && duration + tolerance < minimum) ||
      (Number.isFinite(maximum) && duration - tolerance > maximum)) {
    throw new Error('影片實測 ' + duration + ' 秒，不符合片長 ' + (minimum ?? '—') + ' 至 ' + (maximum ?? '—') + ' 秒');
  }
  if (audio) {
    try { checkMedia(file, 'video', { audioTrack: true }); }
    catch (error) { throw new Error('影片需要可解碼的原生音軌：' + error.message); }
  }
  return { duration, width, height, audioChecked: !!audio,
    ...(edges[0] ? { videoOffset: edges[0] } : {}),
    ...(includeFrameEdges ? { frameEdges: edges.map(edge => seconds(edge - edges[0])) } : {}) };
}

function nearest(edges, value) {
  return edges.reduce((best, edge) => Math.abs(edge - value) < Math.abs(best - value) ? edge : best);
}

// Review offsets are relative to the first visible frame, not the container clock.
function readCutTiming(cut, group, index, duration, tolerance) {
  const shot = group.members[index];
  const changed = Math.abs(duration - shot.duration) > tolerance + 1e-6;
  const reason = cut.retimeReason;
  const cues = cut.measuredSubtitles;
  if (!Number.isFinite(shot.duration) || shot.duration <= 0) throw new Error(shot.id + ' 缺少預計鏡長');
  if (changed && group.protectedIds.has(shot.id)) {
    throw new Error(shot.id + ' 改剪影響已排定的影片複核事件，請重排時碼或逐鏡替補');
  }
  if ((changed || reason !== undefined) && !(typeof reason === 'string' && reason.trim())) {
    throw new Error(shot.id + ' 實剪 ' + duration + ' 秒，計畫 ' + shot.duration +
      ' 秒。請確認動作與聲音，改剪須填 retimeReason，含字幕另填 measuredSubtitles，或以 reject 補拍');
  }
  const planned = shot.subtitles || [];
  if (cues !== undefined || (changed && planned.length)) {
    if (!Array.isArray(cues) || cues.length !== planned.length) {
      throw new Error(shot.id + ' 需按原句順序填寫實剪後的 measuredSubtitles');
    }
    let previous = 0;
    for (const cue of cues) {
      if (!cue || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < previous ||
          cue.end > duration || cue.end - cue.start < tolerance - 1e-6 ||
          Math.round(cue.end*1000) <= Math.round(cue.start*1000)) {
        throw new Error(shot.id + ' 實測字幕超界、重疊或沒有有效時間');
      }
      previous = cue.end;
    }
  }
  return { ...(reason ? { retimeReason: reason.trim() } : {}),
    ...(cues ? { measuredSubtitles: cues.map(({start,end}) => ({start,end})) } : {}) };
}

export function reviewCuts(runDir, merge, source, cuts, fingerprint, checkCut = (file) => checkMedia(file, true), group) {
  if (!Array.isArray(cuts) || cuts.length !== merge.shots.length) throw new Error('請按鏡序逐一填寫實測起訖或 reject 原因');
  const program = getFfmpeg();
  const pts = frameEdges(program, source.file);
  const origin = pts[0];
  const edges = pts.map(t => seconds(t - origin));
  let previousEnd = 0;
  const ranges = cuts.map((cut, i) => {
    if (!cut || cut.id !== merge.shots[i].id) throw new Error('實測鏡號或順序錯誤');
    const {id, start, end, reject} = cut;
    if ('reject' in cut) {
      if (typeof reject !== 'string' || !reject.trim() || 'start' in cut || 'end' in cut) throw new Error(id + ' 請單獨填寫具體的 reject 原因');
      return { id, reject: reject.trim() };
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || start < previousEnd || end > edges.at(-1) + 0.000001) {
      throw new Error(id + ' 實測切點超界、逆序或重疊，來源影片結束於 ' + edges.at(-1) + ' 秒');
    }
    previousEnd = end;
    const first = nearest(edges, start), last = nearest(edges, end);
    if (last <= first) throw new Error(id + ' 實測區間未涵蓋一幀');
    const frame = Math.min(.1, last - edges[edges.indexOf(last) - 1]);
    return { id, start: first, end: last,
      ...(origin ? {sourceVideoOffset: origin} : {}),
      ...(group ? readCutTiming(cut, group, i, seconds(last - first), frame) : {}) };
  });
  const shape = ({file, digest, ...range}) => range;
  if (source.review && JSON.stringify(source.review.map(shape)) !== JSON.stringify(ranges)) {
    throw new Error('此版本已驗收為其他切點。修訂裁點請用獨立狀態目錄或綁定新版本來源');
  }
  const created = [];
  try {
    return ranges.map((range, i) => {
      if (range.reject) return range;
      const old = source.review?.[i];
      if (old?.file && fs.existsSync(old.file) && fingerprint(old.file) === old.digest) {
        checkCut(old.file, range.id);
        return old;
      }
      const file = path.join(runDir, 'cut-' + crypto.randomUUID() + '.mp4');
      created.push(file);
      const frames = 'trim=start_frame=' + edges.indexOf(range.start) + ':end_frame=' + edges.indexOf(range.end);
      const audio = 'atrim=start=' + seconds(origin + range.start) + ':end=' + seconds(origin + range.end);
      ffmpeg(program, ['-i', source.file, '-map', '0:V:0', '-map', '0:a:0?',
        '-vf', frames, '-af', audio, '-output_ts_offset', String(-seconds(origin + range.start)),
        '-c:v', 'libx264', '-crf', '16', '-fps_mode', 'passthrough', '-enc_time_base:v', 'demux',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-n', file]);
      checkCut(file, range.id);
      return { ...range, file, digest: fingerprint(file) };
    });
  } catch (error) {
    for (const file of created) if (fs.existsSync(file)) fs.unlinkSync(file);
    throw error;
  }
}

function stamp(seconds) {
  const ms = Math.round(seconds * 1000);
  const pad = value => String(value).padStart(2, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' +
    pad(Math.floor(ms / 1000) % 60) + ',' + String(ms % 1000).padStart(3, '0');
}

export function writeTimeline(runDir, episode, shots, view) {
  let at = 0;
  const subtitles = [], program = getFfmpeg();
  const edits = shots.map(shot => {
    const item = view.get(shot.video);
    if (!Number.isFinite(shot.duration) || shot.duration <= 0) throw new Error(shot.id + ' 缺少正確的剪輯秒數');
    const range = item.cut;
    let duration, videoOffset;
    if (range) {
      duration = seconds(range.end - range.start);
    } else {
      const edges = frameEdges(program, item.file);
      videoOffset = edges[0];
      duration = seconds(edges.at(-1) - videoOffset);
      if (duration > shot.duration && nearest(edges, shot.duration + videoOffset) !== edges.at(-1)) {
        throw new Error(shot.id + ' 逐鏡檔為 ' + duration + ' 秒，成片預計 ' + shot.duration +
          ' 秒。請按本鏡裁切指示保留動作、台詞與銜接幀，再用 bind ' + shot.video + ' 登記實際採用的剪輯檔');
      }
    }
    const start = at;
    at = seconds(start + duration);
    for (const [index,cue] of (shot.subtitles || []).entries()) {
      const measured = range?.measuredSubtitles?.[index];
      const retime = offset => seconds(start + duration * Math.max(0, Math.min(1, offset / shot.duration)));
      const inPoint = measured ? seconds(start + measured.start) : retime(cue.start);
      const outPoint = measured ? seconds(start + measured.end) : retime(cue.end);
      if (outPoint > inPoint && cue.text) subtitles.push({ shotId: shot.id, start: inPoint, end: outPoint, text: cue.text, estimated: !measured });
    }
    return { id: shot.id, file: item.file, digest: item.digest, start, end: at, duration,
      ...(videoOffset ? { videoOffset } : {}),
      ...(range ? { mergeId: item.mergeId, sourceStart: range.start, sourceEnd: range.end,
        sourceFile: item.sourceFile, sourceDigest: item.sourceDigest,
        ...(range.sourceVideoOffset ? {sourceVideoOffset: range.sourceVideoOffset} : {}),
        ...(range.retimeReason ? {retimeReason: range.retimeReason, plannedDuration: shot.duration} : {}) } : {}) };
  });
  const timeline = { episode, duration: at, shots: edits, subtitles };
  const output = JSON.stringify(timeline, null, 2) + '\n';
  const key = crypto.createHash('sha256').update(output).digest('hex').slice(0, 20);
  const dir = path.join(runDir, 'timeline-' + key);
  fs.mkdirSync(dir, { recursive: true });
  const timelineFile = path.join(dir, 'timeline.json');
  fs.writeFileSync(timelineFile, output);
  const subtitlesFile = shots.every(s => Array.isArray(s.subtitles)) ? path.join(dir, 'subtitles.srt') : null;
  if (subtitlesFile) {
    const srt = subtitles.map((c, i) => [i + 1, stamp(c.start) + ' --> ' + stamp(c.end), c.text, ''].join('\n')).join('\n');
    fs.writeFileSync(subtitlesFile, srt);
  }
  return { ...timeline, timelineFile, subtitlesFile };
}
