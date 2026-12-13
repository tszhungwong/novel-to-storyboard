import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { getFfmpeg } from '../plugin/skills/novel-to-storyboard/scripts/check_media.mjs';

const runner = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/scripts/run_production.mjs', import.meta.url));
const still = fileURLToPath(new URL('./fixtures/one-frame.png', import.meta.url));
const clip = fileURLToPath(new URL('./fixtures/one-frame.mp4', import.meta.url));
const gateId = 'B:keyframe-review';
const input = (taskId, role) => ({ taskId, role });
const task = (id, kind, ...inputs) => ({ id, kind, inputs });

function setup(t, withTail = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keyframe-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plan = {
    schemaVersion: 1, episode: 'fixture', models: { image_tool: 'FLUX.1 dev', video_tool: 'Veo 3.1' },
    shots: [
      { id: 'A', firstFrame: 'A:first', video: 'A:video' },
      { id: 'B', firstFrame: 'B:first', tailFrame: withTail ? 'B:tail' : null, video: 'B:video', keyframeReview: { checks: ['道具保持在左手'] } },
      { id: 'C', firstFrame: 'C:first', video: 'C:video' },
      { id: 'D', video: 'D:video' },
    ],
    tasks: [task('A:first', 'image'), task('A:video', 'video_i2v', input('A:first', 'first_frame')), task('B:first', 'image'),
      { ...task('B:tail', 'image_edit', input('B:first', 'source')), prompts: { zh: '以圖1為底圖，保持左手握物。' } },
      task('B:video', 'video_i2v', input('B:first', 'first_frame')), task('C:first', 'image_edit', input('B:first', 'source')),
      task('C:video', 'video_i2v', input('C:first', 'first_frame')),
      { ...task('D:video', 'video_t2v'), optionalReferences: [input('B:first', 'reference')] }],
  };
  const file = path.join(dir, 'plan.json');
  const save = () => fs.writeFileSync(file, JSON.stringify(plan));
  save();
  function run(scope, args, pass = true) {
    const proc = spawnSync(process.execPath, [runner, file, ...args, ...scope], { encoding: 'utf8' });
    if (proc.error) throw proc.error;
    if (pass) {
      assert.equal(proc.status, 0, args.join(' ') + '\n' + proc.stderr);
      return JSON.parse(proc.stdout);
    }
    assert.notEqual(proc.status, 0, args.join(' '));
    return proc.stderr;
  }
  const frames = ['--goal', 'frames', '--shots', 'B'];
  const ok = (...args) => run(frames, args);
  const decision = (signature, framesReport, extra = {}, pass = true) => {
    const report = path.join(dir, 'report.json');
    fs.writeFileSync(report, JSON.stringify({ frames: framesReport, ...extra }));
    return run(frames, ['review-keyframes', gateId, report, signature], pass);
  };
  return { dir, ok, run, decision, plan, save };
}

function ffmpeg(program, args, data) {
  const proc = spawnSync(program, ['-nostdin', '-v', 'error', '-xerror', ...args], { input: data, windowsHide: true });
  if (proc.error) throw proc.error;
  assert.equal(proc.status, 0, proc.stderr.toString());
  return proc.stdout;
}

// Two abstract hand markers and a red prop. Only temporary fixture pixels enter this test.
function handImage(program, file, side, backdrop = 'black') {
  const x = side === 'left' ? 4 : 24;
  ffmpeg(program, ['-f', 'lavfi', '-i', 'color=c=' + backdrop + ':s=32x20:r=1',
    '-vf', 'drawbox=x=2:y=8:w=8:h=9:color=white:t=fill,drawbox=x=22:y=8:w=8:h=9:color=white:t=fill,' +
      'drawbox=x=' + x + ':y=8:w=4:h=4:color=red:t=fill', '-frames:v', '1', file]);
  return file;
}

function propSides(program, html) {
  return Array.from(html.matchAll(/src="data:image\/png;base64,([^"]+)"/g), ([, encoded]) => {
    const raw = ffmpeg(program, ['-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], Buffer.from(encoded, 'base64'));
    function redAt(x) {
      const index = (9 * 32 + x) * 3;
      return raw[index] > raw[index + 1] + 90 && raw[index] > raw[index + 2] + 90;
    }
    assert.notEqual(redAt(5), redAt(25), 'fixture must show exactly one hand holding the prop');
    return redAt(5) ? 'left' : 'right';
  });
}

const verdict = (role, verdict, observation) => ({ role, verdict, observation });
const firstOK = verdict('currentFirst', 'accept', '左側手標記仍握紅色物件。');
const tailOK = verdict('currentTail', 'accept', '尾幀的紅色物件在同一隻手。');
const tailBad = verdict('currentTail', 'reject', '尾幀紅色物件跳到右手。');

test('the actual last video frame exposes a hand switch; revision releases consumers and replacement invalidates them', t => {
  const { dir, ok, run, decision } = setup(t);
  const program = getFfmpeg();
  const left = handImage(program, path.join(dir, 'prior-1.png'), 'left');
  const right = handImage(program, path.join(dir, 'prior-0.png'), 'right');
  const left2 = handImage(program, path.join(dir, 'left-2.png'), 'left', 'navy');
  const previousVideo = path.join(dir, 'prior.mp4');
  ffmpeg(program, ['-framerate', '1', '-start_number', '0', '-i', path.join(dir, 'prior-%d.png'),
    '-frames:v', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', previousVideo]);
  const clipScope = ['--goal', 'clips', '--shots', 'B'];
  const derived = ['--goal', 'frames', '--shots', 'C'];
  const optional = ['--goal', 'clips', '--shots', 'D'];
  run(['--shots', 'A'], ['bind', 'A:video', previousVideo]);
  assert.equal(ok('bind', 'B:first', left).status, 'candidate');
  const edit = ok('next').next;
  assert.equal(edit.id, 'B:tail', 'own tail can be edited from its candidate first');
  const started = ok('start', edit.id, edit.signature);
  ok('finish', edit.id, right, '--attempt', started.attemptId);
  assert.equal(ok('next').complete, false);
  const board = ok('keyframe-board', gateId);
  assert.equal(board.keyframeReview.previousTail.source, 'actual-video');
  assert.deepEqual(propSides(program, fs.readFileSync(board.board, 'utf8')), ['left', 'left', 'right']);
  assert.equal(decision(board.signature, [firstOK, tailBad]).status, 'needs_keyframe_repair');
  assert.equal(run(derived, ['next']).next.id, gateId);
  assert.match(run(clipScope, ['bind', 'B:video', clip], false), /關鍵幀/);
  ok('redo-frame', gateId, 'B:tail', board.signature);
  ok('bind', 'B:tail', left);
  const revision = ok('keyframe-board', gateId);
  assert.notEqual(revision.signature, board.signature);
  assert.deepEqual(propSides(program, fs.readFileSync(revision.board, 'utf8')), ['left', 'left', 'left']);
  assert.match(decision(board.signature, [firstOK, tailOK], {}, false), /signature/);
  decision(revision.signature, [firstOK, tailOK]);
  decision(revision.signature, [firstOK, tailOK]); // a retransmitted verdict is counted once
  const report = ok('status').tasks.find(x => x.id === gateId).keyframeReview;
  assert.equal(report.summary.reviewCount, 2);
  assert.equal(report.summary.firstPassAccepted, false);
  assert.equal(report.summary.acceptedSet, true);
  const tail = report.summary.frames.find(f => f.role === 'currentTail');
  assert.equal(tail.firstVerdict, 'reject');
  assert.equal(tail.rejectedReviews, 1);
  assert.equal(tail.observedVersions, 2);
  assert.equal(tail.completedRunnerAttempts, 1);
  assert.equal(tail.acceptedDigest, report.frames[1].digest);
  assert.deepEqual(ok('next').outputs, [left, left]);
  run(clipScope, ['bind', 'B:video', clip]);
  run(derived, ['bind', 'C:first', still]);
  assert.equal(run(clipScope, ['next']).complete, true);
  assert.equal(run(derived, ['next']).complete, true);
  const optionalJob = run(optional, ['next']).next;
  const take = run(optional, ['start', optionalJob.id, optionalJob.signature, '--use-ref', 'B:first']);
  run(optional, ['finish', optionalJob.id, clip, '--attempt', take.attemptId]);
  assert.equal(run(optional, ['next']).complete, true);
  ok('bind', 'B:tail', left2);
  const optionalPending = run(optional, ['next']).next;
  assert.equal(optionalPending.status, 'ready', 'an optional frame can still be omitted');
  assert.equal(optionalPending.optionalReferences[0].file, null);
  for (const scope of [clipScope, derived]) {
    const state = run(scope, ['next']);
    assert.equal(state.complete, false);
    assert.equal(state.next.status, 'needs_keyframe_review');
  }
  const updated = ok('keyframe-board', gateId);
  decision(updated.signature, [firstOK, tailOK]);
  assert.equal(run(clipScope, ['next']).next.id, 'B:video');
  assert.equal(run(derived, ['next']).next.id, 'C:first');
  assert.equal(run(optional, ['next']).complete, false, 'adopted optional reference must retain its review version');
});

test('frame-only review records a missing previous endpoint and reopens when real evidence arrives', t => {
  const { ok, decision } = setup(t, false);
  ok('bind', 'B:first', still);
  const board = ok('keyframe-board', gateId);
  assert.equal(board.keyframeReview.missingPrevious, true);
  assert.doesNotMatch(fs.readFileSync(board.board, 'utf8'), /本鏡尾幀/);
  assert.match(decision(board.signature, [firstOK], {}, false), /previousUnavailable/);
  assert.equal(decision(board.signature, [firstOK], { previousUnavailable: '試件 A 尚未登記末幀。' }).status, 'done');
  assert.equal(ok('next').complete, true);
  ok('bind', board.keyframeReview.supplyPreviousTask, still);
  const reopened = ok('next').next;
  assert.equal(reopened.status, 'needs_keyframe_review');
  assert.equal(reopened.keyframeReview.previousTail.source, 'supplied-actual');
  assert.notEqual(reopened.signature, board.signature);
});

test('named reference keyframes can be reviewed without inventing opening or closing frames', t => {
  const { plan, save, ok, run, decision } = setup(t);
  const shot = plan.shots.find(shot => shot.id === 'B');
  const named = 'B:keyframe:handoff';
  delete shot.firstFrame;
  delete shot.tailFrame;
  shot.keyframes = [{ id: 'handoff', taskId: named, use: { en: 'Keep the letter in the left hand.' } }];
  shot.keyframeReview.previousShot = null;
  plan.tasks.push(task(named, 'external'));
  const video = plan.tasks.find(task => task.id === shot.video);
  video.kind = 'video_t2v';
  video.inputs = [input(named, 'reference')];
  save();
  assert.equal(ok('next').next.id, named);
  assert.equal(ok('bind', named, still).status, 'candidate');
  const board = ok('keyframe-board', gateId);
  assert.deepEqual(board.keyframeReview.frames.map(f => f.role), ['keyframe:handoff']);
  const html = fs.readFileSync(board.board, 'utf8');
  assert.match(html, /本鏡關鍵幀 handoff/);
  assert.match(html, /Keep the letter in the left hand/);
  assert.doesNotMatch(html, /本鏡首幀|本鏡尾幀|上一鏡尾幀/);
  assert.equal(run(['--shots', 'B'], ['next']).next.id, gateId);
  assert.equal(decision(board.signature, [verdict('keyframe:handoff', 'accept', '左手握信。')]).status, 'done');
  const job = run(['--shots', 'B'], ['next']).next;
  assert.deepEqual(job.inputs.map(({ taskId, role, file }) => ({ taskId, role, file })),
    [{ taskId: named, role: 'reference', file: still }]);
});
