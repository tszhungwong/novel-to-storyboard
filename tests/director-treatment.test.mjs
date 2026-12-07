import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/novel-to-storyboard/scripts/write_director_treatment.mjs', import.meta.url));
const data = {
  title: 'EP01 會眨眼的簡歷',
  core: '小滿以為紅門是出口，卻走進另一場交易。',
  emotion: '從追趕的不安，到妖市的荒誕，再回到案前的恐懼。',
  motif: '簡歷紙和契紙。',
  rhythm: '雨巷快，案前留白。',
  camera: '先跟小滿，再拉遠看紙牆。',
  lighting: '雨巷冷色，妖市暖光。',
  sound: '關門收住雨聲，留出紙頁聲。',
  ending: '紙眼的淚漫入紙纖維。',
};

function sandbox(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'director-treatment-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function run(cwd, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

test('導演闡述無須設定檔或逐鏡資料，獨立匯出八節', t => {
  const cwd = sandbox(t);
  fs.writeFileSync(path.join(cwd, 'EP01-director-treatment.json'), '\uFEFF' + JSON.stringify(data));
  const result = run(cwd, ['EP01-director-treatment.json', '--out', 'documents']);
  assert.equal(result.status, 0, result.stderr);
  const dir = path.join(cwd, 'documents');
  assert.deepEqual(fs.readdirSync(dir), ['EP01-director-treatment.md']);
  const output = fs.readFileSync(path.join(dir, 'EP01-director-treatment.md'), 'utf8');
  assert.match(output, /^# EP01 會眨眼的簡歷｜導演闡述\n/);
  assert.deepEqual([...output.matchAll(/^## (.+)$/gm)].map(m => m[1]), [
    '核心命題', '觀眾的情緒曲線', '視覺母題', '節奏與留白', '鏡頭語言', '光線與色彩', '聲音設計', '最後一格',
  ]);
  assert.ok(output.endsWith(data.ending + '\n'));
});

test('從同一份來源更新闡述，無效內容保留上一版交付', t => {
  const cwd = sandbox(t);
  const input = path.join(cwd, 'EP01.json');
  const output = path.join(cwd, 'out', 'EP01-director-treatment.md');
  fs.writeFileSync(input, JSON.stringify(data));
  assert.equal(run(cwd, ['EP01.json']).status, 0);
  const next = { ...data, ending: '最後只剩桌面的一點暖光。' };
  fs.writeFileSync(input, JSON.stringify(next));
  assert.equal(run(cwd, ['EP01.json']).status, 0);

  const accepted = fs.readFileSync(output, 'utf8');
  assert.ok(accepted.endsWith(next.ending + '\n'));
  fs.writeFileSync(input, JSON.stringify({ ...next, ending: '   ' }));
  const invalid = run(cwd, ['EP01.json']);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /缺少有效文字：ending/);
  assert.equal(fs.readFileSync(output, 'utf8'), accepted);
});

test('分集目錄的闡述稿匯出到該集 out/', t => {
  const cwd = sandbox(t);
  const source = path.join(cwd, 'storyboard', 'episodes', 'EP01', 'source');
  fs.mkdirSync(source, { recursive: true });
  const input = path.join(source, 'EP01-director-treatment.json');
  fs.writeFileSync(input, JSON.stringify(data));
  const result = run(cwd, [input]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(fs.readFileSync(path.join(source, '../out/EP01-director-treatment.md'), 'utf8'), /## 核心命題/);
  assert.equal(fs.existsSync(path.join(source, 'out')), false);
});
