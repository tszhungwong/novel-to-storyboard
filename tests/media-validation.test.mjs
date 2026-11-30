import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkMedia, getFfmpeg } from '../skills/novel-to-storyboard/scripts/check_media.mjs';

const fixture = (name) => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
const png = fixture('one-frame.png');
const webm = fixture('one-frame.webm');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-media-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function replaceEnv(t, key, value) {
  const previous = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}

test('未指定 FFMPEG_PATH 也會實際解碼圖片與影片，並拒收截斷檔', (t) => {
  const dir = scratch(t);
  const decoder = getFfmpeg();
  if (path.isAbsolute(decoder)) {
    const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    // The imageio wheel gives its bundled executable a versioned name.
    const executable = path.join(dir, name);
    try { fs.linkSync(decoder, executable); }
    catch { fs.copyFileSync(decoder, executable); }
    replaceEnv(t, 'PATH', dir + path.delimiter + process.env.PATH);
  }
  replaceEnv(t, 'FFMPEG_PATH', undefined);
  for (const [file, video] of [[png, false], [webm, true], [fixture('one-frame.mp4'), true]]) {
    checkMedia(file, video);
    const bytes = fs.readFileSync(file);
    for (const length of [12, bytes.length - 1]) {
      const incomplete = path.join(dir, path.basename(file));
      fs.writeFileSync(incomplete, bytes.subarray(0, length));
      assert.throws(() => checkMedia(incomplete, video), '截斷檔不應通過 ' + incomplete);
    }
    assert.throws(() => checkMedia(file, !video), /預期本機/);
  }
});

test('檔頭完整但像素或影片資料已破壞、沒有影格，均不通過', (t) => {
  const dir = scratch(t);
  const bytes = fs.readFileSync(png);
  const pixels = bytes.indexOf('IDAT');
  assert.ok(pixels > 0);
  bytes[pixels + 4] ^= 0xff; // Break the zlib header without disturbing any container lengths.
  const image = path.join(dir, 'broken.png');
  fs.writeFileSync(image, bytes);
  assert.throws(() => checkMedia(image, false));

  const clip = fs.readFileSync(webm);
  const block = clip.indexOf(Buffer.from('a3ab8100008082498342', 'hex'));
  assert.ok(block > 0, 'fixture has one VP9 SimpleBlock');
  const movie = path.join(dir, 'broken.webm');
  clip[block] = 0xec; // An EBML Void of the same size preserves the track but contains no frame.
  fs.writeFileSync(movie, clip);
  assert.throws(() => checkMedia(movie, true));
  clip[block] = 0xa3;
  clip.fill(0xff, block + 6, block + 45); // Restore the block header, destroy its encoded frame.
  fs.writeFileSync(movie, clip);
  assert.throws(() => checkMedia(movie, true));
});

test('JPEG 與 WebP 可讀取像素；缺少結尾時會拒收', (t) => {
  const dir = scratch(t);
  const decoder = getFfmpeg();
  for (const ext of ['jpg', 'webp']) {
    const file = path.join(dir, ' with space.' + ext);
    const encoded = spawnSync(decoder, ['-nostdin', '-v', 'error', '-i', png, '-frames:v', '1', '-update', '1', file], { encoding: 'utf8' });
    assert.equal(encoded.status, 0, encoded.stderr);
    checkMedia(file, false);
    if (ext === 'jpg') {
      const jpeg = fs.readFileSync(file);
      fs.appendFileSync(file, 'camera trailer');
      checkMedia(file, false);
      // A thumbnail's end marker cannot complete the parent image.
      const thumbnailSegment = Buffer.from('ffe10006ffd8ffd9', 'hex');
      fs.writeFileSync(file, Buffer.concat([jpeg.subarray(0, 2), thumbnailSegment, jpeg.subarray(2, -2)]));
      assert.throws(() => checkMedia(file, false), /JPEG 缺少結尾標記/);
      fs.writeFileSync(file, jpeg);
    }
    fs.truncateSync(file, fs.statSync(file).size - 2);
    assert.throws(() => checkMedia(file, false));
  }
});

test('指定的 FFmpeg 無法啟動時保留原檔並告知如何啟用解碼器', (t) => {
  replaceEnv(t, 'FFMPEG_PATH', path.join(scratch(t), 'missing-ffmpeg'));
  for (const [file, video] of [[png, false], [webm, true]]) {
    const original = fs.readFileSync(file);
    assert.throws(() => checkMedia(file, video), { code: 'DECODER_UNAVAILABLE', message: /FFMPEG_PATH/ });
    assert.deepEqual(fs.readFileSync(file), original);
  }
});
