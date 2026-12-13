import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFfmpeg } from '../plugin/skills/novel-to-storyboard/scripts/check_media.mjs';

test('fixed-camera repair changes only the chosen patch and preserves the left/right placement', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-pixel-lock-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const script = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/scripts/compose_keyframe.mjs', import.meta.url));
  const fixture = name => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
  const plate = fixture('one-frame.png'), blue = fixture('blue-frame.png');
  const patch = path.join(dir, 'patch.png'), frame = path.join(dir, 'frame.png');
  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args], {encoding:'utf8'});
    assert.equal(result.status, 0, result.stderr);
  };
  const ffmpeg = getFfmpeg();
  const pixels = file => {
    const result = spawnSync(ffmpeg, ['-v','error','-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
  };
  run('crop', blue, patch, '0','0','3','5');
  run('overlay', plate, frame, patch, '1','7');
  const background = pixels(plate), overlay = pixels(patch), actual = pixels(frame);
  assert.equal(overlay.length, 3 * 5 * 3);
  const expected = Buffer.from(background);
  for (let y=0; y<5; y++) overlay.copy(expected, ((y+7)*16+1)*3, y*9, (y+1)*9);
  assert.notDeepEqual(background, expected);
  assert.deepEqual(actual, expected);
});
