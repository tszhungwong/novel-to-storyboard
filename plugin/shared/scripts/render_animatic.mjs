#!/usr/bin/env node
// Offline proxies only. Never update the production plan or mark a screening verified.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getFfmpeg, checkMedia } from './check_media.mjs';
import { parseAspect } from './aspect_ratio.mjs';
import { checkDeliveryClip } from './merged_media.mjs';

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !allowed.includes(k))) {
    throw new Error('試剪設定只接受欄位 ' + allowed.join('、'));
  }
}

export function editList(plan, spec) {
  fields(spec, ['episode', 'fps', 'audio', 'shots', 'compare']);
  const { episode, fps, shots, compare } = spec;
  if (typeof episode !== 'string' || !episode.trim() || episode !== plan?.episode || !Array.isArray(plan.shots) ||
      !Array.isArray(shots) || !shots.length) throw new Error('請指定同一集的製作清單和連續鏡頭');
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Error('fps 須為 1–120 的整數');
  const ids = plan.shots.map(s => s?.id);
  const first = ids.indexOf(shots[0]?.shot);
  if (first < 0 || new Set(ids).size !== ids.length) throw new Error('鏡號不存在或重複');
  let cursor = 0;
  const A = shots.map((row, i) => {
    fields(row, ['shot', 'image', 'video', 'inFrame']);
    const { shot, inFrame = 0 } = row;
    if (typeof shot !== 'string' || !shot.trim() || ids[first + i] !== shot) throw new Error('請按清單連續選鏡，核對 ' + shot);
    if (('image' in row) === ('video' in row) || ('image' in row && 'inFrame' in row) ||
        !Number.isSafeInteger(inFrame) || inFrame < 0) throw new Error(shot + ' 請選一張圖片或一段影片，僅影片可指定非負整數 inFrame');
    const { duration } = plan.shots[first + i];
    const frames = Math.round(duration * fps);
    if (!Number.isFinite(duration) || !Number.isSafeInteger(cursor + frames) || !Number.isSafeInteger(inFrame + frames) || frames < 1 ||
        Math.abs(duration * fps - frames) > 1e-6) throw new Error(shot + ' 剪輯秒數須對應正整數幀，請核對清單或改選 fps');
    const start = cursor;
    cursor += frames;
    return { shot, start, end: cursor, inFrame };
  });
  if (compare === undefined) return { A };
  fields(compare, ['after', 'shiftFrames']);
  const { after, shiftFrames } = compare;
  const i = A.findIndex(s => s.shot === after);
  if (!A[i + 1] || i < 0 || !Number.isSafeInteger(shiftFrames) || !shiftFrames) {
    throw new Error('比較須指定段內剪點及非零整數 shiftFrames');
  }
  const B = A.map(s => ({ ...s }));
  B[i].end += shiftFrames;
  B[i + 1].start += shiftFrames;
  // Roll edit: preserve both clips' sync with the unchanged temporary mix.
  if ('video' in shots[i + 1]) B[i + 1].inFrame += shiftFrames;
  if (B.some(s => s.end <= s.start || s.inFrame < 0)) throw new Error('移動剪點後鏡頭不足一幀或影片缺少前段素材');
  return { A, B };
}

function digest(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r'), block = Buffer.alloc(1024 * 1024);
  try {
    let size;
    while ((size = fs.readSync(fd, block, 0, block.length, null))) hash.update(block.subarray(0, size));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

export function renderAnimatic(planFile, editFile, output) {
  if (fs.existsSync(output)) throw new Error('請指定全新目錄，不覆寫既有試剪');
  const sources = new Map();
  function record(file) {
    if (!sources.has(file)) sources.set(file, digest(file));
    return sources.get(file);
  }
  const planSha256 = record(planFile), editSha256 = record(editFile);
  const read = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  const plan = read(planFile), spec = read(editFile);
  const edits = editList(plan, spec), { fps } = spec;
  const ratio = parseAspect(plan.aspect)?.ratio;
  if (!ratio) throw new Error('製作清單缺少有效畫幅');
  const width = 2 * Math.round(480 * Math.min(1, ratio));
  const height = 2 * Math.round(480 * Math.min(1, 1 / ratio));
  if (!width || !height) throw new Error('畫幅超出試剪解析度');
  const frames = edits.A.at(-1).end;
  const program = getFfmpeg();
  function run(args) {
    const res = spawnSync(program, ['-nostdin', '-n', '-v', 'error', '-xerror', ...args],
      { windowsHide: true, encoding: 'utf8' });
    if (res.status || res.error || res.stderr.trim()) throw new Error('試剪失敗 ' + (res.error?.message || res.stderr));
  }
  function media(file, kind) {
    if (typeof file !== 'string' || !file.trim()) throw new Error('請提供本機代用素材路徑');
    const src = path.resolve(path.dirname(editFile), file);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error('找不到代用素材 ' + file);
    try { checkMedia(src, kind); } catch (e) { throw new Error(file + ' 素材驗收失敗 ' + e.message); }
    return { file, kind, sha256: record(src) };
  }
  const proxies = spec.shots.map(row => 'video' in row ? media(row.video, 'video') : media(row.image, 'image'));
  const audio = 'audio' in spec ? media(spec.audio, 'audio') : null;
  const evidence = { episode: plan.episode, planSha256, editSha256, fps, frames, width, height, proxies, audio, cuts: {} };
  const input = file => ['-protocol_whitelist', 'file', '-i', path.resolve(path.dirname(editFile), file)];
  fs.mkdirSync(output);
  const pcm = path.resolve(output, 'mix.pcm');
  try {
    if (audio) {
      const samples = Math.round(frames * 48000 / fps);
      run([...input(audio.file), '-map', '0:a:0', '-af', 'aresample=48000,atrim=end_sample=' + samples,
        '-ac', '2', '-f', 's16le', pcm]);
      if (fs.statSync(pcm).size !== samples * 4) throw new Error('暫聲不足整段長度，請先補齊聲軌');
    }
    for (const [name, rows] of Object.entries(edits)) {
      const file = name + '.mp4', dest = path.resolve(output, file);
      const args = proxies.flatMap(p => input(p.file));
      const filters = rows.map(({ start, end, inFrame }, i) => {
        const source = proxies[i].kind === 'image'
          ? 'trim=end_frame=1,loop=loop=-1:size=1:start=0,fps=' + fps
          : 'setpts=PTS-STARTPTS,fps=' + fps;
        return '[' + i + ':V:0]' + source + ',trim=start_frame=' + inFrame + ':end_frame=' + (inFrame + end - start) +
          ',settb=1/' + fps + ',setpts=N,scale=' + width + ':' + height + ':force_original_aspect_ratio=decrease,' +
          'pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v' + i + ']';
      });
      filters.push(rows.map((_, i) => '[v' + i + ']').join('') + 'concat=n=' + rows.length +
        ':v=1:a=0,settb=1/' + fps + ',setpts=N[out]');
      if (audio) args.push('-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcm, '-map', proxies.length + ':a:0', '-c:a', 'aac');
      // setpts=N already assigns each output frame one tick. A second CFR pass
      // can duplicate a frame when the still and video have different rates.
      run([...args, '-filter_complex', filters.join(';'), '-map', '[out]', '-fps_mode', 'passthrough',
        '-enc_time_base:v', '1:' + fps, '-c:v', 'libx264', '-preset', 'veryfast', dest]);
      const { frameEdges } = checkDeliveryClip(dest, { audio: !!audio, includeFrameEdges: true });
      if (frameEdges.length !== frames + 1 || frameEdges.some((v, i) => Math.abs(v - i / fps) > 1e-6)) {
        throw new Error(name + ' 版幀數或時碼不符，請核對影片餘量');
      }
      evidence.cuts[name] = { file, sha256: digest(dest), rows };
    }
    for (const [file, hash] of sources) if (digest(file) !== hash) throw new Error('試剪期間來源已變更 ' + file);
    fs.writeFileSync(path.join(output, 'animatic.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
    return evidence;
  } finally {
    if (audio && fs.existsSync(pcm)) fs.unlinkSync(pcm);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 5) throw new Error('用法：node render_animatic.mjs 製作清單.json 試剪.json 全新輸出目錄');
    renderAnimatic(...process.argv.slice(2));
    console.log(path.join(process.argv[4], 'animatic.json'));
  } catch (e) { console.error('無法完成試剪：' + e.message); process.exitCode = 1; }
}
