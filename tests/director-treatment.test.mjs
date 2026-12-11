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

test('獨立工作台預覽保留平面與分集目錄的正式闡述，亦可覆寫', t => {
  const cwd = sandbox(t);
  const examples = new URL('../skills/novel-to-storyboard/examples/', import.meta.url);
  const builder = path.join(path.dirname(script), 'build_storyboard.mjs');
  for (const grouped of [false, true]) {
    const root = path.join(cwd, grouped ? 'grouped' : 'flat');
    const source = grouped ? path.join(root, 'episodes/EP01/source') : root;
    const bible = path.join(root, grouped ? 'shared/bible.json' : 'bible.json');
    const preview = path.join(root, 'preview');
    fs.mkdirSync(path.dirname(bible), { recursive: true });
    fs.mkdirSync(source, { recursive: true });
    fs.copyFileSync(new URL('bible.json', examples), bible);
    const ep = path.join(source, 'EP01.json');
    fs.copyFileSync(new URL('EP01.json', examples), ep);
    const input = path.join(source, 'EP01-director-treatment.json');
    fs.writeFileSync(input, JSON.stringify(data));
    assert.equal(run(root, [input]).status, 0);
    function treatment() {
      const built = spawnSync(process.execPath, [builder, bible, ep, '--workbench', '--out', preview], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr + built.stdout);
      const html = fs.readFileSync(path.join(preview, 'EP01-workbench.html'), 'utf8');
      const page = JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(html)[1]);
      return page.docs.find(d => d.id === 'treatment');
    }
    const doc = treatment();
    const expected = path.join(grouped ? path.dirname(source) : root, 'out', 'EP01-director-treatment.md');
    assert.equal(path.resolve(preview, decodeURIComponent(doc.url)), expected);
    assert.equal(doc.text, fs.readFileSync(expected, 'utf8'));
    fs.writeFileSync(path.join(preview, 'EP01-director-treatment.md'), '預覽用闡述');
    assert.equal(treatment().text, '預覽用闡述');
    fs.writeFileSync(path.join(source, '核定.md'), '本集核定稿');
    fs.writeFileSync(path.join(source, 'EP01-workbench.json'), JSON.stringify({ documents: { treatment: '核定.md' } }));
    assert.equal(treatment().text, '本集核定稿');
  }
});
