import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const bilingual = (zh, en) => ({ zh, en });
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-continuity-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = JSON.parse(fs.readFileSync(path.join(skill, 'examples', 'live-action', 'bible.json'), 'utf8'));
  Object.assign(bible.project, { video_tool: 'fixture', ref_max: 8, clip_range: [2, 10],
    tool_limits: { multi_shot_reference: true }, ref_mode: '混合' });
  const cast = [{ char: 'C02-a', pos: '門前', facing: '正面', gaze: '朝門口', hands: '手靠在身側' }];
  function shot(number, subject, camera, visible) {
    return { id: 'EP98-00' + number, scene: 'S01', setup: camera, duration: 2, size: '全景', camera: '固定',
      link: '切', source: '踏過門檻', action: '在門邊站定', motion: bilingual('慢慢站定', 'steadies herself'),
      end: bilingual('肩背停住', 'her shoulders settle'), cast: subject ? structuredClone(cast) : [],
      ...(visible ? { physical_continuity: visible } : {}) };
  }
  const origin = shot(1, true, 'S01-A', [
    { subject: 'C02', start: { left_hand: bilingual('空手', 'empty'), right_hand: bilingual('握住{P01}', 'holding {P01}'),
      left_ankle: bilingual('銅扣在外側', 'brass buckle on the outside'), support_foot: bilingual('右腳', 'right foot'),
      direction: bilingual('向門走', 'toward the door'), screen_direction: bilingual('畫面向右', 'screen right') },
      end: { support_foot: bilingual('左腳', 'left foot') },
      visible: { start: ['right_hand', 'support_foot'], end: ['left_ankle', 'support_foot'] } },
    { subject: 'P01', start: { holder: 'C02', hand: bilingual('右手', 'right hand') }, visible: ['holder', 'hand'] },
  ]);
  const reverse = shot(2, true, 'S01-B', [
    { subject: 'C02-a', start: { screen_direction: bilingual('畫面向左', 'screen left') },
      changes_at_cut: { screen_direction: '反打看回門內' },
      visible: ['support_foot', 'right_hand', 'direction', 'screen_direction'] },
    { subject: 'P01', visible: ['hand'] },
  ]);
  const insert = shot(3, false, 'S01-B');
  const returnShot = shot(4, true, 'S01-B', [
    { subject: 'C02', inherit_from: reverse.id, visible: ['left_ankle', 'right_hand'] },
    { subject: 'P01', inherit_from: reverse.id, visible: [] },
  ]);
  const ep = { episode: 'EP98', setups: [
    { id: 'S01-A', scene: 'S01', bg: '大門與廊道' }, { id: 'S01-B', scene: 'S01', bg: '窗與牆面' },
  ], shots: [origin, reverse, insert, returnShot],
    merges: [{ id: 'G98', from: origin.id, to: reverse.id, why: '落地接反打',
      references: [{ asset: 'S01-A 機位背景圖', use: bilingual('門框位置', 'location of the door') }] }] };
  const out = path.join(dir, 'out'), plan = path.join(out, 'plan.json');
  function run() {
    const b = path.join(dir, 'bible.json'), e = path.join(dir, 'EP98.json');
    fs.writeFileSync(b, JSON.stringify(bible));
    fs.writeFileSync(e, JSON.stringify(ep));
    const r = spawnSync(process.execPath, [path.join(skill, 'scripts', 'build_storyboard.mjs'), b, e,
      '--out', out, '--production-plan', plan], { encoding: 'utf8' });
    return { status: r.status, output: r.stdout + r.stderr };
  }
  return { bible, ep, run, plan, out };
}
test('builder preserves physical left/right across first, tail, both video modes, merge, and explicit re-entry', t => {
  const { bible, run, plan, out } = fixture(t);
  for (const mode of ['i2v', 't2v']) {
    bible.project.video_mode = mode;
    const result = run();
    assert.equal(result.status, 0, result.output);
    const data = JSON.parse(fs.readFileSync(plan));
    const [a, b, insert, back] = data.shots;
    const prompts = task => data.tasks.find(x => x.id === task).prompts;
    assert.match(prompts(a.firstFrame).en, /weight-bearing foot: right foot/i);
    assert.doesNotMatch(prompts(a.firstFrame).en, /brass buckle|weight-bearing foot: left foot/i);
    if (mode === 'i2v') {
      assert.match(prompts(a.tailFrame).en, /left ankle: brass buckle.*weight-bearing foot: left foot/i);
      assert.doesNotMatch(prompts(a.tailFrame).en, /weight-bearing foot: right foot/i);
    }
    assert.match(prompts(a.video).en, /at the start.*weight-bearing foot: right foot.*weight-bearing foot: left foot/is);
    assert.match(prompts(b.firstFrame).en, /weight-bearing foot: left foot.*right hand:.*door.*screen left/is);
    assert.match(prompts(b.video).zh, /承重腳：左腳.*右手：握住.*向門走.*畫面向左/s);
    assert.doesNotMatch(prompts(b.video).en, /screen right|weight-bearing foot: right foot/i);
    assert.match(prompts(back.firstFrame).en, /left ankle: brass buckle.*right hand:/i);
    assert.doesNotMatch(prompts(insert.firstFrame).en, /brass buckle|weight-bearing foot/i);
    const history = back.physicalContinuity.find(e => e.subject === 'C02');
    assert.equal(history.inherit_from, b.id);
    assert.equal(history.start.support_foot.en, 'left foot');
    assert.equal(history.start.right_hand.en, 'holding {P01}');
    const merged = prompts(data.merges[0].video).en;
    const second = merged.slice(merged.indexOf(b.id));
    assert.match(second, /weight-bearing foot: left foot.*screen left/is);
    assert.doesNotMatch(second, /screen right|weight-bearing foot: right foot/i);
    for (const artifact of ['EP98-storyboard.md', 'EP98-shots.csv'])
      assert.match(fs.readFileSync(path.join(out, artifact), 'utf8'), /左腳踝：銅扣在外側/);
  }
});
test('CLI rejects an inherited prop on the opposite hand and leaves the previous plan intact', t => {
  const { ep, run, plan } = fixture(t);
  assert.equal(run().status, 0);
  const saved = fs.readFileSync(plan);
  ep.shots[1].cast[0].hands = '左手握住{P01}';
  const bad = run();
  assert.notEqual(bad.status, 0);
  assert.match(bad.output, /EP98-002.*start.*P01.*C02/);
  assert.deepEqual(fs.readFileSync(plan), saved);
});

test('end prose can cover visible facts without dropping them from continuity or the shared plate', t => {
  const { ep, run, plan } = fixture(t);
  const [source, , , reuse] = ep.shots;
  source.end = bilingual('左腳著地，重心落在左腳', 'her left foot lands and bears her weight');
  source.physical_continuity[0].end_includes = ['support_foot'];
  reuse.post = '用 002 的木格遮罩重對眼睛';
  const missing = run();
  assert.equal(missing.status, 0, missing.output);
  assert.match(missing.output, /EP98-004：後製沿用 EP98-002 的遮罩或底片/);
  const before = JSON.parse(fs.readFileSync(plan));
  const tail = before.tasks.find(task => task.id === 'EP98-001:tail');
  assert.match(tail.prompts.en, /her left foot lands and bears her weight/);
  assert.doesNotMatch(tail.prompts.en, /weight-bearing foot: left foot/);
  assert.match(tail.prompts.en, /left ankle:/);
  assert.equal(before.shots[1].physicalContinuity[0].start.support_foot.en, 'left foot');

  reuse.first_edit = { from: 'EP98-002', change: bilingual('保留木格', 'keep the panel grid') };
  const fixed = run();
  assert.equal(fixed.status, 0, fixed.output);
  assert.doesNotMatch(fixed.output, /EP98-004：後製沿用 EP98-002/);
  const after = JSON.parse(fs.readFileSync(plan));
  assert.deepEqual(after.tasks.find(task => task.id === 'EP98-004:first').inputs[0],
    { role: 'source', taskId: 'EP98-002:first' });

  source.physical_continuity[0].end_includes.push('gaze');
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.output, /end_includes.*gaze/);

  source.physical_continuity[0].end_includes.pop();
  delete source.end;
  const missingEnd = run();
  assert.notEqual(missingEnd.status, 0);
  assert.match(missingEnd.output, /end_includes.*鏡頭 end 正文/);
});

test('fixed-gaze face cues stay on the first image when the video turns the gaze', t => {
  const { ep, run, plan } = fixture(t);
  const [shot] = ep.shots;
  shot.size = '中景';
  shot.cast[0].face = bilingual('眉線平直，兩眼看同一點', 'level eyebrows, steady gaze');
  shot.motion = bilingual('目光先轉去門檻', 'shifts her gaze toward the threshold');
  const result = run();
  assert.equal(result.status, 0, result.output);
  const tasks = JSON.parse(fs.readFileSync(plan)).tasks;
  const prompt = suffix => tasks.find(task => task.id === shot.id + suffix).prompts;
  assert.match(prompt(':first').zh, /兩眼看同一點/);
  assert.match(prompt(':video').zh, /眉線平直/);
  assert.doesNotMatch(prompt(':video').zh, /兩眼看同一點/);
  assert.doesNotMatch(prompt(':video').en, /steady gaze/);
});

test('a pure-color still bypasses image generation and renders locally', t => {
  const { ep, run, plan } = fixture(t);
  const [, , shot] = ep.shots;
  shot.render = '靜幀';
  shot.solid_color = '#29598A';
  const result = run();
  assert.equal(result.status, 0, result.output);
  const id = shot.id + ':first';
  const call = (...args) => spawnSync(process.execPath, [path.join(skill, 'scripts', 'run_production.mjs'),
    plan, ...args, '--goal', 'frames', '--shots', shot.id], { encoding: 'utf8' });
  const next = JSON.parse(call('next').stdout).next;
  assert.equal(next.id, id);
  assert.equal(next.kind, 'solid_frame');
  assert.deepEqual(next.task.prompts, {});
  assert.notEqual(call('start', id, next.signature).status, 0);
  const rendered = call('render-solid', id, next.signature);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.equal(JSON.parse(call('next').stdout).complete, true);

  shot.solid_color = '#29598';
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.output, /solid_color.*#RRGGBB/);
});
