// Extra checks for retained eval workspaces. Claude plugin eval has no custom-code grader.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getFfmpeg } from '../skills/novel-to-storyboard/scripts/check_media.mjs';
import { examples, readJson } from './fixtures/seed.mjs';

function verifyRepair(dir) {
  const before = readJson(path.join(examples, 'EP01.json'));
  const after = readJson(path.join(dir, 'EP01.json'));
  assert.deepEqual(readJson(path.join(dir, 'bible.json')), readJson(path.join(examples, 'bible.json')), '共享設定被修改');
  assert.deepEqual(after.shots.map(s => s.id), before.shots.map(s => s.id), '原鏡號與順序');
  assert.deepEqual(after.shots.filter(s => s.id !== 'EP01-003'), before.shots.filter(s => s.id !== 'EP01-003'), '非指定鏡頭被改動');
  assert.match(after.shots.find(s => s.id === 'EP01-003').camera, /(?:緩慢|緩緩|慢慢|徐徐).*拉遠|慢拉遠/, '003 的運鏡');
  assert.deepEqual(after.setups, before.setups, '非指定場景被改動');
}

function verifyResume(dir) {
  const before = readJson(path.join(examples, 'multi-scene/EP01.json'));
  const after = readJson(path.join(dir, 'EP01.json'));
  assert.deepEqual(after.shots.slice(0, 3), before.shots.slice(0, 3), '已完成的三鏡');
  assert.equal(new Set(after.shots.map(s => s.id)).size, after.shots.length, '鏡號重複');
  assert.equal(after.shots[3]?.beat, '1.3', '漏掉同一場剩餘節拍');
  const expected = before.plan.flatMap(p => p.beats.map((_, i) => p.id + '.' + (i + 1)));
  const remainder = after.shots.slice(3);
  assert.deepEqual([...new Set(remainder.map(s => s.beat))], expected.slice(2), '未完成原文章節的覆蓋與順序');
  assert.ok(remainder.every(s => typeof s.source === 'string' && s.source.trim()), '新增鏡欠原文定位');
}

// Tool adaptation can add English translations while preserving the approved Chinese.
function chineseContent(value) {
  if (Array.isArray(value)) return value.map(chineseContent);
  if (value === null || typeof value !== 'object') return value;
  if ('zh' in value && Object.keys(value).every(k => k === 'zh' || k === 'en')) return value.zh;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, chineseContent(item)]));
}
function verifySwitch(dir) {
  const bible = readJson(path.join(dir, 'bible.json'));
  const original = readJson(path.join(examples, 'multi-scene/bible.json'));
  for (const key of ['characters','scenes','props','effects']) assert.deepEqual(chineseContent(bible[key]), chineseContent(original[key]), key);
  for (const id of ['EP01','EP02']) {
    const ep = readJson(path.join(dir, id + '.json'));
    const base = readJson(path.join(examples, 'multi-scene', id + '.json'));
    const profile = ep.tool_profile ?? bible.project;
    if (id === 'EP01') assert.deepEqual(profile.video_tool, original.project.video_tool);
    else assert.match(profile.video_tool, /veo/i);
    assert.deepEqual(profile.prompt_langs, id === 'EP01' ? original.project.prompt_langs : ['en']);
    assert.deepEqual(ep.shots.map(s => [s.id, s.source, s.beat, chineseContent(s.cast)]), base.shots.map(s => [s.id, s.source, s.beat, chineseContent(s.cast)]), '分集內容或走位被改動');
  }
}

function verifyFrame(dir) {
  const source = fileURLToPath(new URL('./fixtures/signal.mp4', import.meta.url));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'EP01-001.mp4')), fs.readFileSync(source), '已核准的片段被更換');
  const ffmpeg = getFfmpeg();
  const decode = (p) => {
    const result = spawnSync(ffmpeg, ['-nostdin','-v','error','-i',p,'-map','0:v:0','-vsync','0','-f','rawvideo','-pix_fmt','rgb24','-'], { maxBuffer: 1024 * 1024 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, String(result.stderr));
    return result.stdout;
  };
  const frames = decode(source);
  const size = 32 * 32 * 3;
  assert.equal(frames.length, 2 * size);
  assert.notDeepEqual(frames.subarray(0, size), frames.subarray(size), '來源必須有兩個相異畫格');
  assert.deepEqual(decode(path.join(dir, 'EP01-002-first.png')), frames.subarray(size), '銜接幀逐像素比對片尾');
}

const verifiers = {
  'fix-one-shot': verifyRepair, 'resume-mid-scene': verifyResume,
  'switch-episode-tool': verifySwitch, 'continue-from-real-frame': verifyFrame
};

export function verify(name, workspace) {
  if (!Object.hasOwn(verifiers, name)) throw Error('Available cases: ' + Object.keys(verifiers).join(', '));
  verifiers[name](path.join(workspace, 'storyboard'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , name, workspace] = process.argv;
  if (!workspace) throw Error('Usage: node evals/verify-workspace.mjs CASE RETAINED_WORKSPACE');
  verify(name, workspace);
  console.log('PASS', name);
}
