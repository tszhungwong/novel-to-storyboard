import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const options = { encoding: 'utf8', windowsHide: true };

function unavailable() {
  const error = new Error('無法啟動 FFmpeg 來驗收媒體。請設定 FFMPEG_PATH、將 ffmpeg 加入 PATH，或使用已安裝 imageio-ffmpeg 的 Python。');
  error.code = 'DECODER_UNAVAILABLE';
  return error;
}

function isFfmpeg(executable) {
  const result = spawnSync(executable, ['-version'], options);
  return result.status === 0 && /^ffmpeg version /i.test(result.stdout);
}

// Use the same executable for the verification pass and local frame extraction.
export function getFfmpeg() {
  if (process.env.FFMPEG_PATH) {
    if (isFfmpeg(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    throw unavailable();
  }
  if (isFfmpeg('ffmpeg')) return 'ffmpeg';
  const python = process.platform === 'win32'
    ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const [command, ...args] of python) {
    const lookup = spawnSync(command, [...args, '-c', [
      'import sys',
      'if sys.path[:1] == [""]: del sys.path[0]',
      'import imageio_ffmpeg',
      'print(imageio_ffmpeg.get_ffmpeg_exe())',
    ].join('\n')], options);
    const executable = lookup.stdout?.trim();
    if (lookup.status === 0 && executable && isFfmpeg(executable)) return executable;
  }
  throw unavailable();
}

// A writer can create ftyp and mdat long before the movie index (moov) exists.
function checkMovieBoxes(fd, end) {
  const head = Buffer.alloc(16);
  let movie = false, media = false, pos = 0;
  while (pos < end) {
    if (fs.readSync(fd, head, 0, 8, pos) !== 8) throw new Error('影片容器尚未寫完');
    const type = head.toString('ascii', 4, 8);
    let size = head.readUInt32BE(0), header = 8;
    if (size === 1) {
      if (fs.readSync(fd, head, 8, 8, pos + 8) !== 8) throw new Error('影片容器尚未寫完');
      size = Number(head.readBigUInt64BE(8)); header = 16;
    } else if (!size) size = end - pos;
    if (!Number.isSafeInteger(size) || size < header || size > end - pos) throw new Error('影片容器不完整');
    if (type === 'moov' && size > header) movie = true;
    if (type === 'mdat' && size > header) media = true;
    pos += size;
  }
  if (!movie || !media) throw new Error('影片缺少索引或媒體資料，請等編碼完成');
}

// FFmpeg can synthesize a missing JPEG end marker. Camera JPEGs may also
// contain a trailer after a real end marker or a thumbnail inside an APP segment.
function hasJpegEnd(fd, end) {
  const tail = Buffer.alloc(2);
  fs.readSync(fd, tail, 0, 2, end - 2);
  if (tail.readUInt16BE() === 0xffd9) return true;
  const data = fs.readFileSync(fd);
  let pos = 2;
  while (pos < data.length) {
    pos = data.indexOf(0xff, pos);
    if (pos < 0) return false;
    while (data[pos] === 0xff) pos++;
    const marker = data[pos++];
    if (marker === 0xd9) return true;
    if (marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > data.length) return false;
    const size = data.readUInt16BE(pos);
    if (size < 2) return false;
    pos += size;
  }
  return false;
}

function inputFormat(file, video) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(12);
    const end = fs.fstatSync(fd).size;
    if (fs.readSync(fd, head, 0, head.length, 0) === head.length) {
      const hex = head.toString('hex');
      if (video) {
        if (head.toString('latin1', 4, 8) === 'ftyp') {
          checkMovieBoxes(fd, end);
          return 'mov';
        }
        if (hex.startsWith('1a45dfa3')) return 'matroska';
      } else {
        if (hex.startsWith('89504e470d0a1a0a')) return 'png_pipe';
        if (hex.startsWith('ffd8ff')) {
          if (!hasJpegEnd(fd, end)) throw new Error('JPEG 缺少結尾標記');
          return 'jpeg_pipe';
        }
        if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') {
          if (head.readUInt32LE(4) + 8 > end) throw new Error('WebP 容器不完整');
          return 'webp_pipe';
        }
      }
    }
    throw new Error(video ? '預期本機 MP4/MOV/WebM 影片' : '預期本機 PNG/JPEG/WebP 圖片');
  } finally { fs.closeSync(fd); }
}

export function checkMedia(file, video) {
  const format = inputFormat(file, video);
  const result = spawnSync(getFfmpeg(), ['-nostdin', '-nostats', '-v', 'error', '-xerror',
    '-err_detect', 'crccheck+explode', '-f', format, '-i', path.resolve(file),
    '-map', '0:V:0', '-progress', 'pipe:1', '-f', 'null', '-'], options);
  if (result.error) {
    if (['ENOENT', 'EACCES'].includes(result.error.code)) throw unavailable();
    throw result.error;
  }
  // Demuxers can report truncation and still exit successfully after outputting frames.
  if (result.status !== 0 || result.stderr.trim()) throw new Error(result.stderr.trim() || '媒體解碼失敗');
  if (!/^frame=\s*[1-9]\d*\s*$/m.test(result.stdout) || !/^progress=end\s*$/m.test(result.stdout)) {
    throw new Error('媒體沒有可完整解碼的影格');
  }
}
