#!/usr/bin/env node
// Lossless crop or fixed-camera composition of production PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getFfmpeg } from './check_media.mjs';

function png(file) {
  const header = Buffer.alloc(26);
  const fd = fs.openSync(file, 'r');
  try {
    if (fs.readSync(fd, header) !== header.length ||
        header.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        header.toString('ascii', 12, 16) !== 'IHDR') throw new Error('需要 PNG 原圖：' + file);
  } finally { fs.closeSync(fd); }
  if (header[24] !== 8) throw new Error('需要 8-bit PNG：' + file);
  return {w: header.readUInt32BE(16), h: header.readUInt32BE(20), type: header[25]};
}

function compose(argv) {
  const [mode, base, output, ...args] = argv;
  if (!base || !output || !['crop', 'overlay'].includes(mode) || path.extname(output).toLowerCase() !== '.png')
    throw new Error('crop 底圖 輸出.png x y 寬 高；或 overlay 空景 輸出.png 人物.png x y [人物.png x y ...]');
  const size = png(base);
  const integer = raw => {
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error('座標與尺寸要用非負整數：' + raw);
    return Number(raw);
  };
  const inputs = ['-i', path.resolve(base)];
  const filters = [];
  if (mode === 'crop') {
    if (args.length !== 4) throw new Error('crop 需要 x、y、寬、高');
    const [x,y,w,h] = args.map(integer);
    if (!w || !h || x+w > size.w || y+h > size.h) throw new Error('裁區超出底圖');
    filters.push(`[0:v]format=rgba,crop=${w}:${h}:${x}:${y}[result]`);
  } else {
    if (args.length === 0 || args.length % 3) throw new Error('每層需要 PNG、x、y');
    filters.push('[0:v]format=rgb24[base0]');
    for (let i=0; i<args.length; i+=3) {
      const layer = args[i], x = integer(args[i+1]), y = integer(args[i+2]);
      const box = png(layer), n = i / 3 + 1;
      if (![4,6].includes(box.type)) throw new Error('人物層需要帶 alpha 的灰階或 RGBA PNG：' + layer);
      if (x+box.w > size.w || y+box.h > size.h) throw new Error('人物層超出底圖：' + layer);
      inputs.push('-i', path.resolve(layer));
      const dest = i+3 === args.length ? 'result' : 'base'+n;
      filters.push(`[${n}:v]format=rgba[layer${n}]`, `[base${n-1}][layer${n}]overlay=${x}:${y}:format=rgb[${dest}]`);
    }
  }
  const temp = path.join(path.dirname(output), randomUUID()+'.png');
  try {
    const process = spawnSync(getFfmpeg(), ['-nostdin','-v','error','-xerror',...inputs,
      '-filter_complex', filters.join(';'), '-map','[result]','-frames:v','1',temp], {encoding:'utf8', windowsHide:true});
    if (process.error || process.status !== 0) throw new Error(process.error?.message || process.stderr || 'FFmpeg 失敗');
    fs.copyFileSync(temp, output, fs.constants.COPYFILE_EXCL);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return path.resolve(output);
}

try { console.log(compose(process.argv.slice(2))); }
catch (error) { console.error(error.message); process.exitCode = 1; }
