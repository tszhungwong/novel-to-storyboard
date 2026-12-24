import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { solidFrameSize } from '../plugin/shared/scripts/aspect_ratio.mjs';

const sharedDir = fileURLToPath(new URL('../plugin/shared/', import.meta.url));
const bilingual = (zh, en) => ({ zh, en });
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-continuity-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = JSON.parse(fs.readFileSync(path.join(exampleRoot, 'live-action', 'bible.json'), 'utf8'));
  Object.assign(bible.project, { video_tool: 'fixture', ref_max: 8, clip_range: [2, 10],
    tool_limits: { multi_shot_reference: true }, ref_mode: '混合' });
  fs.writeFileSync(path.join(dir, bible.project.director_plan), '# 《宴會》影片導演方案\n\n' +
    '跟著許曼穿過酒店宴會廳的門檻。用門框和簽到台建立空間，讓觀眾先看到右手中的香檳杯，再從落腳方向認出反打裡的同一個動作。');
  fs.writeFileSync(path.join(dir, 'EP98-director-treatment.md'), '# EP98 門檻｜導演闡述\n\n' +
    '從廳內朝木門看許曼移向畫面右側。她的左腳落地時切到門檻旁反打，人物改朝畫面左側。插入門框空景後，回到她的杯子和左腳踝外側的銅扣。');
  fs.writeFileSync(path.join(dir, 'EP98-performance.md'), '# EP98 門檻｜表演稿\n\n' +
    '許曼用右手握杯，左手放鬆。起步時重量在右腳，跨過門檻才交到左腳，肩背隨之停住。反打接同一次落地，握杯手保持原位。');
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
    { id: 'S01-A', scene: 'S01', grid_cell: 2, desc: '從廳內靠簽到台的一側朝門口拍',
      bg: bilingual('敞開的雙木門和通往較暗走廊的深紅地毯', 'open double doors and a deep red carpet leading into the dim corridor') },
    { id: 'S01-B', scene: 'S01', grid_cell: 1, desc: '從門檻靠簽到台的位置反打廳內',
      bg: bilingual('中央走道兩旁的白布圓桌與暖色吊燈', 'white-clothed tables on either side of the centre aisle under warm chandeliers') },
  ], shots: [origin, reverse, insert, returnShot],
    merges: [{ id: 'G98', from: origin.id, to: reverse.id, why: '落地接反打',
      references: [{ asset: 'S01-A 機位背景圖', use: bilingual('門框位置', 'location of the door') }] }] };
  const out = path.join(dir, 'out'), plan = path.join(out, 'plan.json');
  function run() {
    const b = path.join(dir, 'bible.json'), e = path.join(dir, 'EP98.json');
    fs.writeFileSync(b, JSON.stringify(bible));
    fs.writeFileSync(e, JSON.stringify(ep));
    const r = spawnSync(process.execPath, [path.join(sharedDir, 'scripts', 'build_storyboard.mjs'), b, e,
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
    if (mode === 'i2v') {
      assert.match(prompts(a.firstFrame).en, /weight-bearing foot: right foot/i);
      assert.doesNotMatch(prompts(a.firstFrame).en, /brass buckle|weight-bearing foot: left foot/i);
      assert.match(prompts(a.tailFrame).en, /left ankle: brass buckle.*weight-bearing foot: left foot/i);
      assert.doesNotMatch(prompts(a.tailFrame).en, /weight-bearing foot: right foot/i);
    } else assert.ok(data.shots.every(s => s.firstFrame === null && s.tailFrame === null));
    assert.match(prompts(a.video).en, /at the start.*weight-bearing foot: right foot.*weight-bearing foot: left foot/is);
    assert.match(prompts(b.firstFrame || b.video).en, /weight-bearing foot: left foot.*right hand:.*door.*screen left/is);
    assert.match(prompts(b.video).zh, /承重腳：左腳.*右手：握住.*向門走.*畫面向左/s);
    assert.doesNotMatch(prompts(b.video).en, /screen right|weight-bearing foot: right foot/i);
    assert.match(prompts(back.firstFrame || back.video).en, /left ankle: brass buckle.*right hand:/i);
    assert.doesNotMatch(prompts(insert.firstFrame || insert.video).en, /brass buckle|weight-bearing foot/i);
    const history = back.physicalContinuity.find(e => e.subject === 'C02');
    assert.equal(history.inherit_from, b.id);
    assert.equal(history.start.support_foot.en, 'left foot');
    assert.equal(history.start.right_hand.en, 'holding {P01}');
    const merged = prompts(data.merges[0].video).en;
    const second = merged.split('\n').find(line => line.includes(' | ' + b.id + ' | '));
    assert.ok(second, 'merged prompt includes the second shot time segment');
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

test('dialogue cues interleave exact spoken text and preserve original subtitles', t => {
  const { bible, ep, run, plan, out } = fixture(t);
  const [shot] = ep.shots;
  bible.project.audio_plan = '原生音訊';
  const actor = bible.characters.find(c => c.id === 'C02');
  shot.size = '中景';
  shot.cast[0].face = bilingual('眉線平直，兩眼看同一點', 'level eyebrows, steady gaze');
  shot.motion = bilingual(`${actor.tag.zh}${actor.name}維持首幀視線`, `${actor.tag.en} ${actor.name} holds her opening eyeline`);
  shot.line = { type: '對白', who: 'C02', text: '請先等一下。來這裡，或者——' };
  const dialogue = shot.line.text;
  assert.equal(run().status, 0);
  const subtitles = fs.readFileSync(path.join(out, 'EP98.srt'));
  shot.line.cues = [
    { after: '等一下。', action: bilingual('許曼先放回右手，才接下一句。', 'she lowers her right hand first') },
    { after: '或者——', action: bilingual('許曼把目光移向門檻', 'she shifts her gaze toward the threshold'),
      tone: bilingual('尾音懸著', 'let the last syllable hang') },
  ];
  const quotes = (prompt, l) => [...prompt.matchAll(l === 'zh' ? /“([^”]*)”/g : /"([^"]*)"/g)].map(m => m[1]);
  for (const mode of ['i2v', 't2v']) {
    bible.project.video_mode = mode;
    const result = run();
    assert.equal(result.status, 0, result.output);
    const data = JSON.parse(fs.readFileSync(plan));
    const prompts = id => data.tasks.find(t => t.id === id).prompts;
    const single = prompts(shot.id + ':video');
    const merged = prompts(data.merges[0].video);
    for (const { zh, en } of [single, merged]) {
      assert.deepEqual(quotes(zh, 'zh'), ['請先等一下。', '來這裡，或者——']);
      assert.equal(quotes(en, 'en').join(''), dialogue);
      assert.match(zh, /等一下。”\s*許曼先放回右手，才說：“來這裡，或者——”\s*尾音懸著。許曼把目光移向門檻/u);
      assert.match(en, /lowers her right hand first\.\s*許曼 says: "來這裡，或者——"\s*Let the last syllable hang\./iu);
      assert.doesNotMatch(zh, /兩眼看同一點|。”。|接下一句|（語氣：|（聲線：/u);
      assert.doesNotMatch(en, /steady gaze|[。!?？！—]"\./i);
    }
    assert.match(single.zh, /眉線平直/);
    assert.match(single.zh, /等一下。”\n\n許曼先放回右手，才說：“來這裡，或者——”\n\n尾音懸著/u);
    assert.doesNotMatch(single.zh, /\d+(?:\.\d+)?\s*秒[｜|]/u);
    assert.equal(single.zh.match(/許曼的聲線是/g)?.length, 1);
    assert.match(single.zh, /移向門檻。[\s\S]*\n\n許曼的聲線是/u);
    assert.deepEqual(fs.readFileSync(path.join(out, 'EP98.srt')), subtitles);
    assert.equal(data.shots[0].subtitles[0].text, dialogue);
  }

  bible.project.audio_plan = '原生音效';
  const dubbed = run();
  assert.equal(dubbed.status, 0, dubbed.output);
  const prompt = JSON.parse(fs.readFileSync(plan)).tasks.find(t => t.id === shot.id + ':video').prompts.zh;
  assert.match(prompt, /先放回右手，才接下一句。\n\n許曼把目光移向門檻/);
  assert.doesNotMatch(prompt, /聲線是|尾音懸著/);
  assert.deepEqual(quotes(prompt, 'zh'), []);
  assert.deepEqual(fs.readFileSync(path.join(out, 'EP98.srt')), subtitles);

  const saved = fs.readFileSync(plan);
  shot.line.cues[0].after = '或者——';
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.output, /line.cues\[1\].after.*順序/);
  assert.deepEqual(fs.readFileSync(plan), saved);

  shot.line.cues = [];
  const empty = run();
  assert.notEqual(empty.status, 0);
  assert.match(empty.output, /line.cues.*非空/);

  shot.line.cues = [{ after: '等一下。', action: { zh: '許曼停口' } }];
  const incomplete = run();
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.output, /line.cues\[0\].action.*各提示詞語言/);

  shot.line.type = '畫外音';
  const offScreen = run();
  assert.notEqual(offScreen.status, 0);
  assert.match(offScreen.output, /line.cues.*說話者入鏡/);
});

test('video uses authored time ranges and keeps the sentences within each range together', t => {
  const { ep, run, plan } = fixture(t);
  const [shot] = ep.shots;
  shot.motion = bilingual(
    '0–1.2 秒｜許曼拿起玻璃杯。她握穩杯身。\n1.2–2 秒｜她把杯子放到門旁。',
    '0–1.2 s | Xu Man picks up the glass. She steadies her grip.\n1.2–2 s | She sets it beside the door.',
  );
  const result = run();
  assert.equal(result.status, 0, result.output);
  const { prompts } = JSON.parse(fs.readFileSync(plan)).tasks.find(task => task.id === shot.id + ':video');
  assert.match(prompts.zh, /0–1\.2s \| 許曼拿起玻璃杯。她握穩杯身。\n\n1\.2–2s \| 她把杯子放到門旁。/u);
  assert.match(prompts.en, /0–1\.2s \| Xu Man picks up the glass\. She steadies her grip\.\n\n1\.2–2s \| She sets it beside the door\./u);
});

test('visible start facts are emitted only where needed and moving hands can change shape', t => {
  const { ep, run, plan } = fixture(t);
  const [shot] = ep.shots;
  const [actor, prop] = shot.physical_continuity;
  shot.cast = [{ char: 'C02-a', partial: bilingual('墨青衣袖與右手', 'right hand and teal sleeve'), pos: '門前' }];
  shot.motion = bilingual('右腳承重，右手將杯子放到門旁', 'with her weight on her right foot, she puts the glass beside the door');
  shot.video_inputs = { mode: 'first_frame', first: { use: bilingual('許曼墨青袖右手持杯', 'Xu Man holding the glass in her right hand') } };
  actor.start_includes = { first_use: ['right_hand'], motion: ['support_foot'] };
  prop.start_includes = { first_use: ['holder', 'hand'] };
  actor.end.right_hand = bilingual('空手', 'empty');
  prop.end = { holder: '無人持有' };

  const result = run();
  assert.equal(result.status, 0, result.output);
  const data = JSON.parse(fs.readFileSync(plan));
  const prompts = id => data.tasks.find(t => t.id === id).prompts;
  const first = prompts(shot.id + ':first');
  assert.match(first.en, /right hand: holding.*weight-bearing foot: right foot.*held by:/is);
  const video = prompts(shot.id + ':video');
  assert.match(video.en, /Xu Man holding the glass in her right hand.*her weight on her right foot/is);
  assert.doesNotMatch(video.en, /at the start|hands, sleeves and everything else in frame/i);
  assert.match(video.zh, /衣袖與背景沿用首幀/);
  const merge = prompts(data.merges[0].video).en.split(ep.shots[1].id)[0];
  assert.match(merge, /at the start.*right hand: holding.*held by:.*holding hand: right hand/is);
  assert.doesNotMatch(merge, /weight-bearing foot: right foot/i);
  assert.equal(data.shots[1].physicalContinuity[0].start.right_hand.en, 'empty');

  assert.equal('hand' in data.shots[0].physicalContinuity.find(e=>e.subject==='P01').end,false);

  const afterRelease = data.shots[1].physicalContinuity.find(e=>e.subject==='P01');
  assert.equal('hand' in afterRelease.start,false);
  assert.equal(afterRelease.start.holder,'無人持有');
  assert.deepEqual(afterRelease.visible.start,['holder']);
  assert.doesNotMatch(video.zh,/無人持有[^。\n]*持物手：右手/);

  delete actor.end.right_hand;
  delete prop.end;
  const unchanged = run();
  assert.equal(unchanged.status, 0, unchanged.output);
  assert.match(JSON.parse(fs.readFileSync(plan)).tasks.find(t => t.id === shot.id + ':video').prompts.zh, /手的形狀、衣袖/);

  actor.start_includes.motion.push('left_ankle');
  const invisible = run();
  assert.notEqual(invisible.status, 0);
  assert.match(invisible.output, /start_includes.motion.*left_ankle/);
  actor.start_includes.motion.pop();
  delete shot.video_inputs.first.use.en;
  const missing = run();
  assert.notEqual(missing.status, 0);
  assert.match(missing.output, /start_includes.first_use.*video_inputs.first.use/);
});

test('a pure-color still bypasses image generation and renders locally', t => {
  const { bible, ep, run, plan } = fixture(t);
  bible.project.aspect = '2.39:1';
  const [, , shot] = ep.shots;
  shot.render = '靜幀';
  shot.solid_color = '#29598A';
  const result = run();
  assert.equal(result.status, 0, result.output);
  const id = shot.id + ':first';
  const call = (...args) => spawnSync(process.execPath, [path.join(sharedDir, 'scripts', 'run_production.mjs'),
    plan, ...args, '--goal', 'frames', '--shots', shot.id], { encoding: 'utf8' });
  const next = JSON.parse(call('next').stdout).next;
  assert.equal(next.id, id);
  assert.equal(next.kind, 'solid_frame');
  assert.deepEqual(next.task.prompts, {});
  assert.notEqual(call('start', id, next.signature).status, 0);
  const rendered = call('render-solid', id, next.signature);
  assert.equal(rendered.status, 0, rendered.stderr);
  const png = fs.readFileSync(JSON.parse(rendered.stdout).file);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1912, 800]);
  assert.equal(JSON.parse(call('next').stdout).complete, true);

  shot.solid_color = '#29598';
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.output, /solid_color.*#RRGGBB/);
});

test('solid frame dimensions handle integer, oversized and invalid ratios', () => {
  assert.deepEqual(solidFrameSize('720:486'), [1440, 972]);
  assert.deepEqual(solidFrameSize('3840:2160'), [1920, 1080]);
  assert.deepEqual(solidFrameSize('1 : 2.3917'), [803, 1920]);
  assert.deepEqual(solidFrameSize('2.3917:1'), [1920, 803]);
  for (const invalid of ['0:1', '1:0', '16x9', '1:99999']) assert.equal(solidFrameSize(invalid), null);
});


test('共持同一件道具須在雙語單鏡與合併正文使用造型標記，不留下角色編號',t=>{
  const {bible,ep,run,plan}=fixture(t);
  bible.project.video_mode='t2v';
  const s=ep.shots[0],p=s.physical_continuity[1];
  s.cast.push({...s.cast[0],char:'C01-a',pos:'右側',hands:'左手握住{P01}'});
  p.start={holder:bilingual('C02、C01-a','C01-a and C02')};
  p.visible=['holder'];
  p.end={holder:'C02',hand:bilingual('右手','right hand')};
  const r=run();
  assert.equal(r.status,0,r.output);
  const data=JSON.parse(fs.readFileSync(plan)),m=data.merges[0];
  for(const id of [data.shots[0].video,m.video]){
    const t=data.tasks.find(v=>v.id===id);
    for(const v of [t.prompts,data.referenceTemplates[id].prompts,t.referenceTemplates].filter(Boolean)){
      assert.match(v.zh,/持有人：栗色大波浪長髮的年輕女子、黑色及肩直髮的高瘦女子/);
      assert.match(v.en,/held by: the tall slim woman with straight shoulder-length black hair and the young woman with long chestnut waves/i);
      assert.doesNotMatch(v.zh,/持有人：C0/);
      assert.doesNotMatch(v.en,/held by: C0/i);
    }
  }
  const before=fs.readFileSync(plan);
  s.cast[1].hands='雙手空着';
  s.physical_continuity.push({subject:'C01',start:{left_hand:'握住{P01}'},visible:[]});
  const bad=run();
  assert.notEqual(bad.status,0);
  assert.match(bad.output,/EP98-001.*start.*C01.*左手.*P01/);
  assert.deepEqual(fs.readFileSync(plan),before);
});

test('角色編號與當鏡造型相同時，持有人沿用實際在場的造型標記',t=>{
  const {bible,ep,run,plan}=fixture(t);
  bible.project.video_mode='t2v';
  const actor=bible.characters.find(c=>c.id==='C01');
  actor.variants[1].tag=bilingual('披白披肩的高瘦女子','the slim woman in the white shawl');
  const s=ep.shots[0];
  s.cast.push({...s.cast[0],char:'C01-b',pos:'左側',hands:'左手握住{P01}'});
  const prop=s.physical_continuity[1];
  prop.start={holder:'C01、C02'};
  prop.end={holder:'C02',hand:bilingual('右手','right hand')};
  prop.visible=['holder'];
  const r=run();
  assert.equal(r.status,0,r.output);
  const data=JSON.parse(fs.readFileSync(plan));
  for(const id of [data.shots[0].video,data.merges[0].video]){
    const actual=data.tasks.find(k=>k.id===id).prompts;
    assert.match(actual.zh,/持有人：披白披肩的高瘦女子、栗色大波浪長髮的年輕女子/);
    assert.match(actual.en,/held by: the slim woman in the white shawl and the young woman with long chestnut waves/i);
  }
});
