import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyReading } from './fixtures/verify-reading.mjs';
import { checkChoiceFiles } from '../plugin/shared/scripts/story_choices.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const scripts = join(root, 'plugin/shared/scripts');
const lessons = join(root, 'examples/lessons');
const read = file => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
function run(file, ...args) {
  const r = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
}
for (const id of ['story', 'acting', 'motion', 'space', 'effects', 'delivery']) {
  test('專項原稿、選擇與隔離初讀 ' + id, t => {
    const dir = join(lessons, id);
    const script = join(dir, 'script.md');
    run(join(scripts, 'check_script.mjs'), script);
    checkChoiceFiles(script, join(dir, 'choices.json'));
    const text = join(dir, 'reader.txt');
    const evidence = JSON.parse(read(join(root, 'tests/fixtures/lessons', id + '.json')));
    verifyReading(t, text, join(dir, 'forecast.json'), evidence, read(text));
    if (id === 'story') run(join(scripts, 'check_script.mjs'), join(dir, 'project'));
    if (id === 'acting' || id === 'delivery') {
      run(join(scripts, 'check_performance.mjs'), script, join(dir, id === 'acting' ? 'performance.md' : 'EP01-performance.md'));
    }
    if (['motion','space','effects'].includes(id)) run(join(dir, 'check.mjs'), scripts);
  });
}

test('握手在乾淨目錄重新建置，後配字幕不提前揭底', t => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'comic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = join(lessons, 'delivery');
  fs.cpSync(source, dir, {recursive: true, filter: p => p !== join(source, 'out')});
  const bible = join(dir, 'bible.json');
  run(join(scripts, 'production_preflight.mjs'), bible, 'EP01');
  run(join(scripts, 'build_storyboard.mjs'), bible, join(dir, 'EP01.json'), '--production-plan', join(dir, 'plan.json'));
  assert.ok(JSON.parse(read(join(dir, 'plan.json'))).tasks.length);
  const cues = read(join(dir, 'EP01-post.srt')).trim().split(/\n\n+/);
  assert.deepEqual(cues.map(c => c.split('\n')[2]), ['坐。','看我。','握手。','您不用。']);
  assert.match(cues[3], /00:00:05,100 --> 00:00:05,900/);
  fs.copyFileSync(join(dir, 'EP01-post.srt'), join(dir, 'out/EP01.srt'));
  for (const name of ['assets.csv','EP01-animatic.csv','EP01-shots.csv','EP01-storyboard.md','EP01-storyboard_final.md','EP01.srt','settings.md']) {
    assert.equal(read(join(dir, 'out', name)), read(join(source, 'out', name)), name);
  }
});
