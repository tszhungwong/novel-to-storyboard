import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { examples, readJson } from './fixtures/seed.mjs';

const builder = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs', import.meta.url));

test('keyframe_review diagnostics name the bad opt-in setting, prior shot and visible checks', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keyframe-inputs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const episode = readJson(path.join(examples, 'EP01.json'));
  const file = path.join(dir, 'EP01.json');
  const bible = path.join(examples, 'bible.json');
  for (const source of ['EP01-director-treatment.md', 'EP01-performance.md']) {
    fs.copyFileSync(path.join(examples, source), path.join(dir, source));
  }
  function build(...args) {
    fs.writeFileSync(file, JSON.stringify(episode));
    const result = spawnSync(process.execPath, [builder, bible, file, ...args], { cwd: dir, encoding: 'utf8' });
    if (result.error) throw result.error;
    return { code: result.status, text: result.stdout + result.stderr };
  }
  episode.keyframe_review = 'always';
  episode.shots[0].keyframe_review = { previousShot: episode.shots[1].id, checks: [' '] };
  episode.shots[1].keyframe_review = 1;
  const bad = build('--check-only');
  assert.notEqual(bad.code, 0);
  for (const wanted of [/集級實圖審核開關/, /previousShot 必須是本集前面的鏡號/, /checks 請填/, /keyframe_review 請填布林值/]) {
    assert.match(bad.text, wanted);
  }
  episode.keyframe_review = true;
  episode.shots[0].keyframe_review = { previousShot: null, checks: ['確認左手握物'] };
  episode.shots[1].keyframe_review = false;
  episode.shots[2].keyframe_review = { previousShot: episode.shots[0].id };
  const planPath = path.join(dir, 'production.json');
  const accepted = build('--out', path.join(dir, 'out'), '--production-plan', planPath);
  assert.equal(accepted.code, 0, accepted.text);
  const plan = readJson(planPath);
  assert.deepEqual(plan.shots[0].keyframeReview, episode.shots[0].keyframe_review);
  assert.ok(!Object.hasOwn(plan.shots[1], 'keyframeReview'));
  assert.deepEqual(plan.shots[2].keyframeReview, episode.shots[2].keyframe_review);
  assert.deepEqual(plan.shots[3].keyframeReview, {});
});
