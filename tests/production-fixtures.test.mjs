// Workflow checks on isolated project fixtures.
import { test } from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { seed, examples, readJson } from './fixtures/seed.mjs';
import { verify } from './verify-production-fixture.mjs';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';

const runner = fileURLToPath(new URL('../plugin/shared/scripts/run_production.mjs', import.meta.url));
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-production-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('repair, resume and tool-switch verifiers catch collateral edits, gaps and lost profile', t => {
  for (const name of ['fix-one-shot','resume-mid-scene','switch-episode-tool']) {
    const cwd = temp(t);
    seed(name, cwd);
    const id = name === 'switch-episode-tool' ? 'EP02' : 'EP01';
    const file = path.join(cwd, 'storyboard', id + '.json');
    const ep = readJson(file);
    let candidate = ep;
    if (name === 'fix-one-shot') ep.shots[2].camera = '緩慢拉遠';
    if (name === 'resume-mid-scene') candidate = readJson(path.join(examples,'multi-scene/EP01.json'));
    if (name === 'switch-episode-tool') ep.tool_profile = { video_tool: 'Veo', prompt_langs: ['en'] };
    fs.writeFileSync(file, JSON.stringify(candidate));
    verify(name, cwd);
    if (name === 'fix-one-shot') candidate.shots[1].camera = '環繞';
    if (name === 'resume-mid-scene') candidate.shots = candidate.shots.filter(s => s.beat !== '1.3');
    if (name === 'switch-episode-tool') delete candidate.tool_profile;
    fs.writeFileSync(file, JSON.stringify(candidate));
    assert.throws(() => verify(name, cwd));
  }
});

mediaTest('real-frame production fixture distinguishes the first frame from the decoded terminal frame', t => {
  const name = 'continue-from-real-frame';
  const cwd = temp(t);
  seed(name, cwd);
  const dir = path.join(cwd,'storyboard');
  const ffmpeg = getFfmpeg();
  const plan = path.join(dir,'production.json');
  const scope = ['--goal','frames','--shots','EP01-002'];
  function invoke(cmd,args) {
    const result = spawnSync(cmd,args,{ encoding: 'utf8', env: { ...process.env, FFMPEG_PATH: ffmpeg } });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout;
  }
  const clip = path.join(dir,'EP01-001.mp4');
  const delivered = path.join(dir,'EP01-002-first.png');
  invoke(process.execPath,[runner,plan,'bind','video-1',clip,...scope]);
  invoke(process.execPath,[runner,plan,'extract','join-2',...scope]);
  const result = JSON.parse(invoke(process.execPath,[runner,plan,'next',...scope]));
  assert.equal(result.complete,true);
  fs.copyFileSync(result.outputs[0],delivered);
  verify(name,cwd);
  invoke(ffmpeg,['-v','error','-y','-i',clip,'-frames:v','1',delivered]);
  assert.throws(()=>verify(name,cwd), /片尾/);
});
