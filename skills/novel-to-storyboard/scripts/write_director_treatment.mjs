#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import layout from './project_layout.cjs';

const sections = [
  ['core', '核心命題'],
  ['emotion', '觀眾的情緒曲線'],
  ['motif', '視覺母題'],
  ['rhythm', '節奏與留白'],
  ['camera', '鏡頭語言'],
  ['lighting', '光線與色彩'],
  ['sound', '聲音設計'],
  ['ending', '最後一格'],
];

function render(treatment) {
  if (!treatment || typeof treatment !== 'object' || Array.isArray(treatment)) {
    throw new Error('導演闡述須為包含 title 和各段文字的 JSON 物件');
  }
  const fields = ['title', ...sections.map(([key]) => key)];
  const missing = fields.filter(key => typeof treatment[key] !== 'string' || !treatment[key].trim());
  const unknown = Object.keys(treatment).filter(key => !fields.includes(key));
  if (missing.length) throw new Error('缺少有效文字：' + missing.join('、'));
  if (unknown.length) throw new Error('未定義的欄位：' + unknown.join('、'));
  if (/[\r\n]/u.test(treatment.title.trim())) throw new Error('title 請填一行標題');

  return [
    '# ' + treatment.title.trim() + '｜導演闡述',
    ...sections.map(([key, heading]) => '## ' + heading + '\n\n' + treatment[key].trim().replace(/\r\n/g, '\n')),
  ].join('\n\n') + '\n';
}

function main([source, flag, outputDir, ...rest]) {
  if (!source || !/\.json$/iu.test(source) ||
      flag && (flag !== '--out' || !outputDir || outputDir.startsWith('--') || rest.length)) {
    throw new Error('用法：node write_director_treatment.mjs <導演闡述.json> [--out <資料夾>]');
  }

  const markdown = render(JSON.parse(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/u, '')));
  const stem = path.parse(source).name;
  const name = (stem.endsWith('-director-treatment') ? stem : stem + '-director-treatment') + '.md';
  const dir = path.resolve(outputDir ?? layout.episodeLayout(source)?.out ?? path.join(path.dirname(source), 'out'));
  const target = path.join(dir, name);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === markdown) return target;

  const temporary = target + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, markdown, { flag: 'wx' });
    fs.renameSync(temporary, target);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return target;
}

try {
  console.log(main(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
