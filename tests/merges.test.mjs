import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const sharedDir = fileURLToPath(new URL('../plugin/shared/', import.meta.url));
const fixture = (name, variant) => JSON.parse(fs.readFileSync(path.join(exampleRoot, variant, name), 'utf8'));
const group = () => ({ id: 'G01', from: 'EP01-002', to: 'EP01-003', why: '跟隨她往下看的視線' });
const external = () => ({ file: 'frames/confirmed.png', use: { zh: '信的位置', en: 'position of the envelope' } });

function project(t, variant = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-merge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = fixture('bible.json', variant), ep = fixture('EP01.json', variant);
  const p = bible.project;
  p.tool_limits.multi_shot_reference = true;
  p.ref_max = 12;
  ep.merges = [group()];
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  const out = (name) => path.join(dir, 'out', name);
  const read = (name) => fs.readFileSync(out(name), 'utf8');
  function build(check = false) {
    write('bible.json', bible);
    write('EP01.json', ep);
    const proc = spawnSync(process.execPath, [path.join(sharedDir, 'scripts', 'build_storyboard.mjs'),
      path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'), ...(check ? ['--check-only'] : ['--production-plan', path.join(dir, 'plan.json')])], { encoding: 'utf8' });
    return { status: proc.status, text: proc.stdout + proc.stderr };
  }
  const plan = () => JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  return { dir, bible, ep, p, out, read, build, plan };
}

test('24fps 合併只在輸出切點取六位，累計不進位到較長檔位', t => {
  const { ep, p, build, plan, read } = project(t);
  const members = ep.shots.slice(1, 4);
  for (const s of members) s.duration = 49 / 24;
  ep.merges[0].to = members[2].id;
  ep.merges[0].references = [external()];
  p.merge_clip_lengths = [6.125, 7];
  const result = build();
  assert.equal(result.status, 0, result.text);
  const data = plan(), g = data.merges[0];
  assert.deepEqual(g.shots.map(s => [s.start,s.end]), [[0,2.041667],[2.041667,4.083333],[4.083333,6.125]]);
  assert.deepEqual([g.duration,g.generatedDuration], [6.125,6.125]);
  assert.match(data.tasks.find(v => v.id === g.video).prompts.zh, /4\.083333–6\.125s \| EP01-004/);
  assert.match(read('EP01-merges.csv'), /4\.083333–6\.125s EP01-004/);
});

test('指定合併尾部餘量只延長生成，切點不變，工具放不下時拒絕',t=>{
  const {ep,p,build,plan,read}=project(t);
  ep.shots[1].duration=2.6;
  ep.shots[2].duration=1.3;
  p.merge_clip_lengths=[4,6];
  const group=ep.merges[0];
  group.tail_seconds=1;
  const pass=build();
  assert.equal(pass.status,0,pass.text);
  const data=plan(),g=data.merges[0],video=data.tasks.find(v=>v.id===g.video);
  assert.deepEqual([g.duration,g.generatedDuration,video.duration],[3.9,6,6]);
  assert.equal(g.shots.at(-1).end,3.9);
  assert.match(video.prompts.zh,/3.9–6s/);
  assert.ok(read('EP01-merges.csv').includes('3.9–6s'));
  for(const value of [-1,null,'1',3]){
    group.tail_seconds=value;
    const result=build(true);
    assert.notEqual(result.status,0);
    assert.match(result.text,/tail_seconds|尾部餘量/);
  }
  group.tail_seconds=0;
  assert.equal(build().status,0);
  assert.equal(plan().merges[0].generatedDuration,4);
});

test('共享掛圖、雙語分段、實際任務與原逐鏡素材對得上，3.9 秒用 4 秒生成', (t) => {
  const { ep, p, build, read, plan } = project(t);
  const [a, b] = ep.shots.slice(1, 3);
  a.duration = 2.6; b.duration = 1.3;
  p.clip_range = [4, 30];
  p.prompt_langs = ['zh', 'en'];
  p.video_ref_mode = '混合';
  p.video_ref_syntax = { zh: '@圖片{n}', en: '@image{n}' };
  p.style_lock = { zh: '鉛筆線條', en: 'clean pencil lines' };
  p.audio_plan = '原生音訊';
  p.speech_lang = { zh: '中文', en: 'Mandarin' };
  p.video_suffix = { zh: '單一連續鏡頭，中間不切換鏡頭，柔焦 --ar {ar} --duration {dur}', en: 'a single continuous shot, no scene cuts, soft focus --ar {ar} --duration {dur}' };
  p.negative_global = 'glitches'; a.negative = 'distorted fingers'; b.negative = 'distorted fingers';
  a.frame = { zh: '靠左站', en: 'stand to the left' };
  a.cast[0].hands = { zh: '右手移向桌緣', en: 'right hand reaches toward the table' };
  a.motion = { zh: '她抬眼，整段不切鏡', en: 'she lifts her eyes in a single continuous shot' };
  a.line = { type: '對白', who: 'C01', text: '有人嗎？' };
  b.line = null;
  b.end = { zh: '停在信封上方', en: 'stop just above the envelope' };
  b.sound = { zh: '門軸聲', en: 'hinge creak' };
  b.props = { zh: '信封封口向右', en: 'the envelope flap faces right' };
  b.continuity = '下一鏡反打追兵，牆的位置由 009 的背抵確認';
  b.transition = { zh: '視線剪輯', en: 'eyeline match' };
  const references = [
    { asset: a.id + ' 的首幀圖', use: { zh: '構圖', en: 'opening composition' }, ignore: { zh: '文字', en: 'lettering' } },
    external(), { asset: 'S01-A 機位背景圖', use: { zh: '空間', en: 'room layout' } },
  ];
  delete ep.merges;
  const single = build();
  assert.equal(single.status, 0, single.text);
  const standalone = Object.fromEntries(['EP01-shots.csv', 'EP01-animatic.csv', 'EP01.srt'].map((f) => [f, read(f)]));
  const basePlan = plan();
  ep.merges = [{ ...group(), references }];
  const result = build();
  assert.equal(result.status, 0, result.text);
  for (const [f, expected] of Object.entries(standalone)) assert.equal(read(f), expected, f);
  const data = plan(), g = data.merges[0], v = data.tasks.find((x) => x.id === g.video);
  assert.equal(g.duration, 3.9); assert.equal(g.generatedDuration, 4);
  assert.deepEqual(g.shots, [{ id: a.id, start: 0, end: 2.6 }, { id: b.id, start: 2.6, end: 3.9 }]);
  assert.equal(v.kind, 'video_t2v'); assert.equal(v.duration, 4);
  assert.deepEqual(v.inputs.map((r) => r.role), ['reference', 'reference', 'reference']);
  assert.equal(v.inputs[0].taskId, a.id + ':first');
  assert.equal(data.tasks.find((x) => x.id === v.inputs[1].taskId).sourceFile, 'frames/confirmed.png');
  assert.equal(v.inputs[2].taskId, 'asset:S01-A 機位背景圖');
  assert.equal(v.inputs[0].ignore.en, 'lettering');
  for (const dep of v.inputs) assert.ok(data.tasks.findIndex((x) => x.id === dep.taskId) < data.tasks.indexOf(v));
  for (const [lang, expected] of Object.entries({
    zh: [`1. @圖片1（${a.id} 的首幀圖）只用於構圖`, '2. @圖片2（confirmed.png）只用於信的位置', '靠左站', '右手移向桌緣', '她抬眼', '有人嗎？', '門軸聲', '停在信封上方', '信封封口向右', '轉場：視線剪輯'],
    en: [`1. Use @image1 (${a.id} first frame) for opening composition`, 'ignoring lettering', 'stand to the left', 'right hand reaches toward the table', 'she lifts her eyes', '有人嗎？', 'hinge creak', 'stop just above the envelope', 'the envelope flap faces right', 'Transition: eyeline match'],
  })) {
    for (const str of expected) assert.ok(v.prompts[lang].toLowerCase().includes(str.toLowerCase()), str);
    for (const t of ['0–2.6s', '2.6–3.9s', '3.9–4s']) assert.ok(v.prompts[lang].includes(t));
    assert.match(v.prompts[lang], /--ar 9:16 --duration 4$/);
    assert.doesNotMatch(v.prompts[lang], /連續鏡頭|不切換鏡頭|不切鏡|no scene cuts|single continuous shot|下一鏡|following shot|009/i);
    assert.deepEqual(v.referenceTemplates[lang].match(/\{\{ref:\d+\}\}/g), ['{{ref:1}}', '{{ref:2}}', '{{ref:3}}']);
    assert.doesNotMatch(v.prompts[lang], /\{\{ref:/);
    assert.equal(v.negativePrompts[lang], 'glitches' + (lang === 'zh' ? '，' : ', ') + 'distorted fingers');
    const groupSection = read('EP01-storyboard.md').split('## 合併生成')[1];
    assert.ok(groupSection.includes(v.negativePrompts[lang]), '文件需保留製作清單的負面詞');
    assert.ok(read('EP01-merges.csv').includes(v.negativePrompts[lang]), 'CSV 與清單應一致');
  }
  assert.equal(v.prompts.en.match(/clean pencil lines/gi).length, 1);
  assert.equal(v.prompts.en.match(/no subtitles/gi).length, 1);
  assert.equal(v.prompts.en.match(/soft focus/gi).length, 1);
  assert.match(v.prompts.en, /2 shots of the same scene in 4 seconds, with 3\.9 seconds of action/);
  assert.match(v.prompts.zh, /4 秒影片.*2 鏡.*3\.9 秒/);
  assert.match(v.prompts.en, /carry the existing movement.*without starting another event or shot/);
  assert.deepEqual(data.tasks.find((x) => x.id === a.id + ':video'), basePlan.tasks.find((x) => x.id === a.id + ':video'));
  assert.match(basePlan.tasks.find((x) => x.id === a.id + ':video').prompts.en, /single continuous shot/);
  assert.equal(data.shots.find((s) => s.id === a.id).subtitles[0].text, '有人嗎？');
  assert.deepEqual(data.shots.find((s) => s.id === b.id).subtitles, []);
  assert.match(read('EP01-storyboard.md'), /## 合併生成[\s\S]*G01[\s\S]*0–2\.6s/);
  assert.match(read('EP01-shots.csv'), /下一鏡反打追兵/);
  assert.match(read('EP01-merges.csv'), /"來源影片","實際切點（秒）","採用鏡號","重生鏡號"/);
});

test('i2v 合併自動收齊定稿首尾幀及另掛圖，保留各鏡 use／ignore，同檔與幀圖別名只綁一次', (t) => {
  const { ep, build, plan } = project(t, 'en-action');
  const [a, b] = ep.shots.slice(1, 3);
  const loose = 'Approved neon reflection study';
  a.video_inputs = { mode: 'first_frame', first: { file: 'frames/puddle.png', use: 'shoe and puddle composition' },
    references: [{ asset: loose, use: 'neon at shoe level', ignore: 'roof framing' }] };
  b.video_inputs = { mode: 'first_last', first: { file: 'frames/./puddle.png', use: 'matching reflected color' },
    last: { file: 'frames/runner.jpg', use: 'runner near the brick wall' }, references: [
      { asset: loose, use: 'color at the horizon', ignore: 'foreground splashes' },
      { asset: a.id + ' first frame', use: 'pavement material', ignore: 'tight framing' },
    ] };
  const ok = build(); assert.equal(ok.status, 0, ok.text);
  const data = plan(), task = data.tasks.find((v) => v.id === data.merges[0].video);
  assert.deepEqual(task.inputs.map((r) => [r.role, r.taskId]),
    [['reference', a.id + ':first'], ['reference', 'external:' + loose], ['reference', b.id + ':tail']]);
  assert.match(task.inputs[0].use.en, /EP01-002 shoe and puddle composition.*EP01-003 matching reflected color.*EP01-003 pavement material/);
  assert.match(task.inputs[0].ignore.en, /EP01-003 tight framing/);
  assert.match(task.inputs[1].use.en, /EP01-002 neon at shoe level.*EP01-003 color at the horizon/);
  assert.match(task.inputs[1].ignore.en, /EP01-002 roof framing.*EP01-003 foreground splashes/);
  assert.match(task.prompts.en, /neon at shoe level/);
  assert.match(task.prompts.en, /runner near the brick wall/);
});

test('參考模式可推導全段不重複的資產和各鏡用途；離散秒數向上取最近檔，沒有音訊時保留字幕作後配', (t) => {
  const { ep, p, build, plan } = project(t);
  p.video_mode = 't2v'; p.video_ref_mode = '文字'; p.clip_lengths = [4, 8, 12]; delete p.clip_range;
  p.tool_limits.negative = false;
  for (const [i, s] of ep.shots.slice(1, 3).entries()) {
    s.ref_roles = { 'C01-a 設定圖': { use: i ? '衣領' : '髮型' } };
  }
  const result = build();
  assert.equal(result.status, 0, result.text);
  const data = plan(), g = data.merges[0], v = data.tasks.find((x) => x.id === g.video);
  assert.equal(g.duration, 5); assert.equal(v.duration, 8);
  assert.equal(v.inputs.length, new Set(v.inputs.map((x) => x.taskId)).size);
  assert.ok(v.inputs.some((r) => /EP01-002 髮型.*EP01-003 衣領/.test(r.use.zh)));
  assert.match(v.prompts.zh, /C01-a 設定圖只用於/);
  assert.doesNotMatch(v.prompts.zh, /圖1只用於|她不敢拆。|門軸聲從遠處傳來/);
  assert.deepEqual(v.negativePrompts, {});
});

test('共用造型跟著段內最寬的有效取景，只有較近的鏡頭時不把鞋寫回去',t=>{
  const {bible,ep,p,plan,build}=project(t);
  p.video_mode='t2v';p.video_ref_mode='混合';
  bible.characters[0].variants[0].outfit='米白色高領毛衣，深灰色長裙，棕色短靴';
  for (const s of ep.shots.slice(1,3)) {
    s.video_inputs={mode:'reference',references:[{asset:'C01-a 設定圖',use:'人物衣著'}]};
  }
  const prompt=size=>{
    Object.assign(ep.shots[1],{size,frame:'人物面向鏡頭，櫃子在左'});
    const r=build();assert.equal(r.status,0,r.text);
    const data=plan();return data.tasks.find(v=>v.id===data.merges[0].video).prompts.zh;
  };
  const knee=prompt('中全景');assert.match(knee,/深灰色長裙/);assert.doesNotMatch(knee,/棕色短靴/);
  assert.doesNotMatch(prompt('近景'),/深灰色長裙|棕色短靴/);
  assert.match(prompt('全景'),/深灰色長裙，棕色短靴/);
});

test('全能參考合併保留逐鏡素材，組級清單只補充，同檔合併用途後才核對上限', (t) => {
  const { ep, p, build, plan } = project(t);
  const [a, b] = ep.shots.slice(1, 3);
  a.video_inputs = { mode: 'reference', references: [
    { file: 'frames/./confirmed.png', use: '門前走位' },
    { file: 'scene/detail.png', use: '低機位地面透視' },
  ] };
  b.video_inputs = { mode: 'reference', references: [
    { file: 'frames/confirmed.png', use: '角色身份', ignore: '站姿' },
    { file: 'face/detail.png', use: '眉眼表情' },
  ] };
  ep.merges[0].references = [external(), { file: 'frames/./confirmed.png', use: '共用色調' }];
  p.video_ref_max = 3;
  const result = build();
  assert.equal(result.status, 0, result.text);
  const data = plan();
  const video = data.tasks.find(task => task.id === data.merges[0].video);
  assert.deepEqual(video.inputs.map(r => path.normalize(data.tasks.find(t => t.id === r.taskId).sourceFile)),
    ['frames/confirmed.png', 'scene/detail.png', 'face/detail.png'].map(file => path.normalize(file)));
  assert.match(video.inputs[0].use.zh, /信的位置.*共用色調.*EP01-002 門前走位.*EP01-003 角色身份/);
  assert.match(video.inputs[0].ignore.zh, /EP01-003 站姿/);
  assert.equal(video.inputs[1].use.zh, 'EP01-002 低機位地面透視');
  assert.equal(video.inputs[2].use.zh, 'EP01-003 眉眼表情');
  assert.deepEqual(video.referenceTemplates.zh.match(/\{\{ref:\d+\}\}/g), ['{{ref:1}}', '{{ref:2}}', '{{ref:3}}']);
  p.video_ref_max = 2;
  const overLimit = build(true);
  assert.notEqual(overLimit.status, 0);
  assert.match(overLimit.text, /整組參考圖 3 張超過 video_ref_max 2/);
});

test('限制與角色綁定核對發生在寫檔前，--check-only 同樣拒絕失效 DAG', (t) => {
  const { ep, p, build, out, read } = project(t);
  ep.merges[0].references = [external()];
  const ok = build();
  assert.equal(ok.status, 0, ok.text);
  const good = read('EP01-merges.csv');
  ep.merges[0].references = [{ ...external(), use: 'costume for {P999}' }];
  const unknown = build(true);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.text, /references\[0\]\.use.*P999/);
  assert.equal(read('EP01-merges.csv'), good);
  const cases = [
    [{ asset: '不存在的角色圖', use: '衣服' }], [{ asset: 'EP01-002 的最後一幀', use: '角度' }],
    [{ asset: 'EP01-002 的首幀圖', use: '角度' }, { asset: 'EP01-002 first frame', use: '細節' }],
    [{ file: 'folder/../frame.png', use: '角度' }, { file: 'frame.png', use: '輪廓' }],
  ];
  for (const [i, refs] of cases.entries()) {
    ep.merges[0].references = refs;
    const result = build(i % 2 === 1);
    assert.notEqual(result.status, 0);
    assert.match(result.text, [ /找不到對應的資產/, /依賴組內影片/, /同一份幀圖或檔案/, /同一份幀圖或檔案/ ][i]);
    assert.equal(read('EP01-merges.csv'), good);
  }
  ep.shots[2].refs.push('EP01-002 的最後一幀');
  ep.merges[0].references = [{ asset: 'EP01-003 的首幀圖', use: '參考機位' }];
  assert.match(build(true).text, /依賴組內影片 EP01-002:video/);
  ep.shots[2].refs.pop();
  ep.shots[3].link = '切';
  ep.merges = [
    { ...group(), references: [{ asset: 'EP01-004 的最後一幀', use: '姿勢' }] },
    { ...group(), id: 'G02', from: 'EP01-004', to: 'EP01-005', references: [{ asset: 'EP01-002 的最後一幀', use: '姿勢' }] },
  ];
  assert.match(build(true).text, /製作任務互相依賴/);
  ep.merges.pop();
  ep.merges[0].references = [{ asset: 'EP01-003 的尾幀圖', use: '取景' }];
  assert.match(build(true).text, /不是已規劃的首幀、尾幀或實際末幀/);
  ep.merges[0].references = [external()];
  p.style_lock = '{{ref:1}}';
  assert.match(build(true).text, /保留給執行器/);
  assert.ok(fs.existsSync(out('EP01-storyboard.md')));
});

test('手填 source、可用鏡、重生鏡和實際切點在重跑、刪組與恢復均被保留', (t) => {
  const { ep, build, out, read } = project(t);
  const g = ep.merges[0];
  g.references = [external()];
  const ok = build(); assert.equal(ok.status, 0, ok.text);
  const csv = read('EP01-merges.csv');
  fs.writeFileSync(out('EP01-merges.csv'), csv.replace(/(?:,""){5}\r\n$/, ',"take.mov","2.9","EP01-002","EP01-003","縮短停頓"\r\n'));
  const used = '"take.mov","2.9","EP01-002","EP01-003","縮短停頓"';
  assert.equal(build().status, 0); assert.ok(read('EP01-merges.csv').includes(used));
  delete ep.merges;
  assert.equal(build().status, 0); assert.ok(!read('EP01-merges.csv').includes(used));
  assert.ok(read('EP01-merges-removed.csv').includes(used));
  ep.merges = [g]; assert.equal(build().status, 0); assert.ok(read('EP01-merges.csv').includes(used));
});

test('拒絕無法使用的範圍、時序、後製或掛圖；完整涵蓋合併欄位診斷', (t) => {
  const { ep, p, build } = project(t);
  const base = structuredClone(ep), profile = structuredClone(p);
  const invalid = (modify, expected) => {
    Object.assign(ep, structuredClone(base)); Object.assign(p, structuredClone(profile));
    modify(ep, p, ep.merges[0]);
    const result = build(true);
    assert.notEqual(result.status, 0, result.text);
    for (const re of expected) assert.match(result.text, re);
  };
  invalid((e) => { e.merges = {}; }, [/merges 要填合併組清單/]);
  invalid((e) => { e.merges = [null]; }, [/每個合併組要填物件/]);
  invalid((_e, _p, g) => { g.id = 'bad/id'; g.why = ''; g.from = g.to; }, [/合併組 id/, /why 需說明/, /既有鏡號/]);
  invalid((_e, _p, g) => { g.to = 'EP99-099'; }, [/既有鏡號/]);
  invalid((_e, _p, g) => { [g.from, g.to] = [g.to, g.from]; }, [/既有鏡號/]);
  invalid((e) => { e.merges.push({ ...group(), to: 'EP01-004' }); }, [/唯一的/, /範圍重疊/]);
  invalid((_e, p) => { p.video_tool = ''; }, [/請指定 video_tool/]);
  invalid((_e, p) => { delete p.tool_limits.multi_shot_reference; }, [/一般首尾幀模式/]);
  invalid((_e, p) => { p.video_mode = 't2v'; p.tool_limits.multi_shot_reference = false; }, [/請指定 video_tool/]);
  invalid((_e, p) => { p.video_mode = 't2v'; delete p.tool_limits.multi_shot_reference; }, [/請指定 video_tool/]);
  invalid((_e, p, g) => { p.ref_max = 0; g.references = []; }, [/正整數 ref_max/, /references 至少一張/]);
  invalid((_e, p) => { p.ref_max = 1; }, [/整組參考圖.*超過 ref_max/]);
  invalid((_e, p) => { p.clip_range = [1, 4]; }, [/沒有可容納的 clip_range/]);
  invalid((_e, p) => { delete p.clip_range; }, [/沒有可容納的 clip_range/]);
  invalid((e) => { e.shots[2].scene = 'S02'; e.shots[2].action = '次日，人物下樓'; }, [/不能跨場景/, /時間跳躍或回憶/]);
  invalid((e) => { e.shots[2].link = '接續'; }, [/前鏡的實際末幀接續/]);
  invalid((e) => { e.shots[1].link = '接續'; }, [/前鏡的實際末幀接續/]);
  invalid((e) => {
    e.merges[0].to = e.shots[3].id;
    e.plan.push({ ...e.plan[0], id: '2', beats: ['另一場對話'] });
    delete e.shots[1].beat;
    e.shots[2].beat = '1.1';
    e.shots[3].link = '切';
    e.shots[3].beat = '2.1';
    e.shots[3].transition = '时间跳跃，两天后';
  }, [/時間跳躍或回憶/]);
  invalid((e) => { e.shots[2].render = '靜幀'; }, [/請保留逐鏡製作/]);
  invalid((e) => { e.shots[2].video_inputs = { mode: 'reuse', from: 'EP01-002', use: '回用素材' }; }, [/請保留逐鏡製作/]);
  invalid((e) => { e.shots[2].speed = '定格'; }, [/請保留逐鏡製作/]);
  invalid((e) => { e.shots[2].post = '加上可讀文字'; }, [/請保留逐鏡製作/]);
  invalid((e, p) => { p.prompt_langs = ['en']; e.shots[2].post = { zh: '合成淚滴', en: 'fine details' }; }, [/請保留逐鏡製作/]);
  invalid((e, p) => { p.prompt_langs = ['en']; e.shots[2].frame = { zh: '看清牌子上的字', en: 'sign to one side' }; }, [/請保留逐鏡製作/]);
  invalid((e, p) => { p.prompt_langs = ['en']; e.shots[2].continuity = { zh: '切入回憶', en: 'soft lighting' }; }, [/時間跳躍或回憶/]);
  invalid((_e, _p, g) => { g.references = [{ ...external(), asset: 'A' }]; }, [/references 至少一張/]);
  invalid((_e, _p, g) => { g.references = [{ file: 'f.mp4', use: '錯的素材' }]; }, [/references 至少一張/]);
  invalid((_e, _p, g) => { g.references = [{ file: 'f.heic', use: '尚未轉檔' }]; }, [/PNG\/JPEG\/WebP/]);
  invalid((_e, _p, g) => { g.references = [external(), external()]; }, [/只掛一次/]);
  invalid((_e, _p, g) => { g.references = [{ asset: 'C01-a 設定圖' }]; }, [/必填 use/]);
});

test('超過四鏡提示；首鏡淡入、組內動作剪輯及逐鏡 reference 模式有效', (t) => {
  const { ep, p, build, plan } = project(t);
  const [a, b] = ep.shots.slice(1, 3);
  const members = ep.shots.slice(1, 6);
  ep.merges[0].to = members.at(-1).id;
  ep.merges[0].references = [external()];
  for (const s of members) {
    s.link = '切'; delete s.transition;
    s.video_inputs = { mode: 'reference', references: [{ asset: 'C01-a 設定圖', use: '造型' }] };
  }
  a.transition = '淡入'; b.transition = '動作剪輯';
  b.post = '不加字幕';
  const ok = build();
  assert.equal(ok.status, 0, ok.text);
  assert.match(ok.text, /合併超過 4 鏡/);
  assert.equal(plan().merges[0].shots.length, 5);
});

test('同場景且時間連續時，疊化和畫面接續可合併並沿用各自的提示', (t) => {
  const { ep, p, build, plan } = project(t);
  p.video_mode = 't2v';
  p.prompt_langs = ['zh', 'en'];
  const [a, b, c] = ep.shots.slice(1, 4);
  a.beat = '1.1'; b.beat = '1.1'; c.beat = '2.1';
  ep.plan.push({ ...ep.plan[0], id: '2', beats: ['接續同一段動作'], peak: '接續同一段動作' });
  b.transition = { zh: '疊化兩秒', en: 'dissolve over two seconds' };
  c.link = '接續'; delete c.transition;
  for (const s of [a, b, c]) {
    s.video_inputs = { mode: 'reference', references: [external()] };
  }
  ep.merges[0].to = c.id;
  ep.merges[0].references = [external()];
  const result = build();
  assert.equal(result.status, 0, result.text);
  const data = plan();
  assert.deepEqual(data.merges[0].shots.map(s => s.id), [a.id, b.id, c.id]);
  const video = data.tasks.find(task => task.id === data.merges[0].video);
  assert.match(video.prompts.zh, /EP01-003｜轉場：疊化兩秒/);
  assert.match(video.prompts.zh, /EP01-004｜延續前鏡畫面與動勢/);
  assert.match(video.prompts.en, /EP01-003 \| Transition: dissolve over two seconds/);
  assert.match(video.prompts.en, /EP01-004 \| Continue the previous framing and movement/);
  assert.doesNotMatch(video.prompts.en, /hard cuts only/i);
});

import { assetUsageIndex } from '../plugin/shared/scripts/reference_selection.mjs';

function fxProject(t) {
  const p = project(t);
  p.bible.effects = [
    { id: 'F01', name: '弧光', desc: '一道淡青細弧', detail: '亮邊' },
    { id: 'F02', name: '細霧', desc: '淺灰煙霧', detail: '淡邊' },
    { id: 'F03', name: '星光', desc: '白星', make: '後製' },
  ];
  p.p.video_ref_max = 12;
  for (const s of p.ep.shots.slice(1, 3)) {
    s.video_inputs = { mode: 'reference', references: [{ asset: 'C01-a 設定圖', use: '造型' }] };
    s.fx = [{ id: 'F01', pos: '畫左' }];
  }
  return p;
}

test('全能參考自動補特效，沿用明列用途，合併去重，引用紀錄不重複計組', t => {
  const { ep, build, plan } = fxProject(t);
  const [a,b] = ep.shots.slice(1,3);
  a.video_inputs.references.push({ asset: 'F01 特效參考圖', use: '只取藍光' });
  b.ref_roles = { 'F01 特效參考圖': { use: '右側亮度', ignore: '黑底' } };
  const r = build();
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /本集特效圖尚未分配/);
  const result = plan(), id = 'asset:F01 特效參考圖';
  for (const [taskId, purpose] of [[a.id+':video','只取藍光'],[b.id+':video','右側亮度'],['G01:merged-video','右側亮度']]) {
    const task = result.tasks.find(v=>v.id===taskId);
    assert.equal(task.inputs.filter(r=>r.taskId===id).length, 1);
    assert.equal(task.inputs[1].taskId,id);
    assert.ok(task.prompts.zh.includes(purpose), task.prompts.zh);
  }
  assert.deepEqual(result.assetUsage[id],{mode:'image',count:3,shots:[a.id,b.id],merges:['G01'],consumers:[],optional:[]});
  assert.equal(result.assetUsage['asset:F03 特效設計圖（後製用）'].mode,'post');
});

test('指定文字與備用不掛圖，ref_roles false 只關閉當鏡，圖片額度仍受檢查', t => {
  const {ep, p, build, plan} = fxProject(t);
  const [a,b]=ep.shots.slice(1,3);
  const id='asset:F01 特效參考圖';
  ep.asset_usage = { [id]:'text', 'asset:F02 特效參考圖':'spare' };
  let r=build();
  assert.equal(r.status,0,r.text);
  assert.doesNotMatch(r.text,/不認得「asset_usage」/);
  assert.equal(plan().assetUsage[id].count,0);
  assert.equal(plan().assetUsage[id].mode,'text');
  assert.equal(plan().assetUsage['asset:F02 特效參考圖'].mode,'spare');
  assert.match(plan().tasks.find(v=>v.id===a.id+':video').prompts.zh,/淡青細弧/);
  a.ref_roles = { 'F01 特效參考圖':false };
  ep.asset_usage[id]='image';
  r=build();
  assert.equal(r.status,0,r.text);
  assert.deepEqual(plan().assetUsage[id].shots,[b.id]);
  p.video_ref_max=1;
  r=build(true);
  assert.notEqual(r.status,0);
  assert.match(r.text,/超過影片 video_ref_max/);
});

test('特效狀態取對應圖，後製設計不混入參考圖，重複宣告不重掛', t => {
  const {bible,ep,build,plan}=fxProject(t);
  bible.effects[0].states={暗:'暗弧',亮:'亮弧'};
  const [a,b]=ep.shots.slice(1,3);
  a.fx[0].state='暗';
  b.fx[0].state='亮';
  a.end='畫左出現{F01:亮}';
  const r=build();
  assert.equal(r.status,0,r.text);
  const refs=plan().tasks.find(v=>v.mergeId==='G01').inputs.map(i=>i.taskId);
  assert.deepEqual(refs.filter(id=>id.startsWith('asset:F')),['asset:F01 特效參考圖・暗','asset:F01 特效參考圖・亮']);
});

test('資產用途校驗涉及未知、矛盾與漏掛，不讓備用圖偷偷送件',t=>{
  const {ep,build}=fxProject(t);
  ep.asset_usage=[];
  assert.match(build(true).text,/請用圖片任務 ID/);
  ep.asset_usage={'asset:F00 不存在':'spare','asset:F02 特效參考圖':'image','asset:C01-a 設定圖':'post'};
  const r=build(true);
  assert.notEqual(r.status,0);
  assert.match(r.text,/請核對圖片任務 ID 與用途/);
  assert.match(r.text,/與用途 post 衝突/);
  assert.match(r.text,/指定圖片參考但沒有使用者/);
});

test('工作台顯示已綁定但未引用的特效，含單鏡和合併索引',t=>{
  const {dir,build,read}=fxProject(t);
  fs.writeFileSync(path.join(dir,'guide.png'),'placeholder');
  fs.writeFileSync(path.join(dir,'EP01-workbench.json'), JSON.stringify({assets:{'asset:F02 特效參考圖':'guide.png'}}));
  const r=build();
  assert.equal(r.status,0,r.text);
  assert.match(r.text,/F02 特效參考圖.*圖片已綁定，本集尚無引用/);
  const html=read('EP01-workbench.html');
  const data=JSON.parse(html.split('id="data">')[1].split('</script>')[0]);
  assert.deepEqual(data.assetUsage['asset:F01 特效參考圖'].merges,['G01']);
  assert.equal(data.assetUsage['asset:F02 特效參考圖'].mode,'unassigned');
});

test('實際合併圖缺失會被檢出，不把製圖來源或可選圖算成已上傳',()=>{
  const image='asset:F01 特效參考圖', ref={taskId:image};
  const tasks=[{id:image,stage:'asset',inputs:[]},{id:'frame',stage:'keyframe',inputs:[ref]},
    {id:'A:video',kind:'video_t2v',stage:'video',shotId:'A',inputs:[ref],optionalReferences:[{taskId:'frame'}]}];
  const {usage,problems}=assetUsageIndex(tasks,[{id:'G',shots:[{id:'A'}]}],{},new Set());
  assert.match(problems.join(' '),/合併後缺少 A/);
  assert.deepEqual(usage[image].consumers,['frame']);
  assert.equal(usage.frame.mode,'optional');
  assert.equal(usage.frame.count,0);
});

test('分鏡明寫特效名卻未連圖會提醒，不靠散文猜測送件圖', t => {
  const { ep, build, plan } = fxProject(t);
  const shot = ep.shots[1];
  shot.action = '細霧升起';
  const r = build();
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /文字提到特效 F02/);
  assert.equal(plan().assetUsage['asset:F02 特效參考圖'].count, 0);
});

test('視覺後製、讀字與聲音後記各自判讀，簡繁同義', t=>{
  const p=project(t),s=p.ep.shots[1];
  const tests=[
    ['聲響合成一次回敲。',0],['两个脚步声合成一次落地。',0],['不做画面合成。',0],
    ['两次碰响在听觉上合成一次动作。',0],['兩聲在聽覺上合成一次動作，畫面另合成一片霧。',1],['屏上不显示任何字幕。',0],
    ['不加字幕，但要讀清信封上的字。',1],['画面合成一层风沙。',1],['后制特效，叠加光。',1],['後製特效，疊加光。',1],
    ['必须读清画面文字。',1],['必須讀清畫面文字。',1],['屏上写着必须读出的告示。',1],
    ['按屏角跟踪，把“八点集合”贴在消息气泡。',1],['將「明早集合」貼在頁頂。',1],
    ['从0.6至3.2秒按同一模板贴“乙”和“明早集合”，两条均为右侧发送气泡。',1],
    ['她把手机贴在耳边。',0],['纸条贴在窗上，字迹模糊。',0],['无字幕，画面合成雪花。',1],
    ['Audio only. No subtitles.',0],['The address must be legible.',1]
  ];
  const unexpected=[];
  for(const [post,want] of tests) {
    s.post=post;
    const r=p.build(true);
    if(r.status!==want||/請保留逐鏡製作/u.test(r.text)!==Boolean(want))unexpected.push([post,r.status,r.text.slice(-180)]);
  }
  assert.deepEqual(unexpected,[]);
});

test('明寫預設剪接不產生未知轉場，亂寫仍報',t=>{
  const p=project(t),s=p.ep.shots[2];
  for(const [value,warn] of [['硬切',false],['hard cut',false],['切',false],['湯匙',true]]) {
    s.transition=value;
    const r=p.build(true);
    assert.equal(r.status,0,r.text);
    assert.equal(r.text.includes('transition「'+value+'」不在用詞表'),warn);
  }
});

test('九格用途與本鏡高度矛盾時，單鏡與組內改用地標、光向，不索取錯誤透視',t=>{
 const {ep,bible,p,build,plan}=project(t);
 bible.scenes[0].grid_views=Array.from({length:9},(_,i)=>'入口朝向貨架 '+(i+1));
 ep.setups.forEach((s,i)=>s.grid_cell=i+1);
 const s=ep.shots[1],cell=ep.setups.find(u=>u.id===s.setup).grid_cell;
 p.video_mode='t2v';p.video_ref_mode='混合';p.video_ref_max=12;
 s.height='低機位';
 s.video_inputs={mode:'reference',references:[{asset:'S01 場景定稿圖',use:'入口相對位置'}]};
 for(const [mark,mismatch] of [['距地三十厘米向南',true],['機位離地約30公分',true],['離地約一公尺',false],['入口有三十厘米高的木箱',false]]){
   bible.scenes[0].grid_views[cell-1]=mark;
   const r=build();
   assert.equal(r.status,0,r.text);
   const a=plan();
   for(const v of [a.shots[1].video,a.merges[0].video]){
    const task=a.tasks.find(t=>t.id===v);
    assert.equal(task.prompts.zh.includes('以本鏡機位為準'),mismatch,task.prompts.zh);
    if(mismatch)assert.doesNotMatch(task.prompts.zh,/本鏡背景與透視參照/);
   }
 }
});

function scanMerges(t) {
  const f=project(t);
  const {p,ep,dir}=f;
  p.video_ref_mode='混合';p.video_ref_max=12;
  p.clip_range=[4,15]; delete p.clip_lengths;
  ep.shots[1].duration=2.6;
  ep.shots[2].duration=1.3;
  delete ep.merges;
  for(const s of ep.shots.slice(1,3)) {
    s.video_inputs={mode:'reference',references:[{asset:'C01-a 設定圖',use:'人物衣著'}]};
    s.link='切';
  }
  const scan=()=>{
    for(const [k,v] of [['bible',f.bible],['EP01',ep]])fs.writeFileSync(path.join(dir,k+'.json'),JSON.stringify(v));
    const cmd=[path.join(sharedDir,'scripts','build_storyboard.mjs'),'bible.json','EP01.json','--merge-review'];
    const r=spawnSync(process.execPath,cmd,{cwd:dir,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr+r.stdout);
    assert.deepEqual(fs.readdirSync(dir).sort(),['EP01.json','bible.json']);
    const report=JSON.parse(r.stdout);
    assert.equal(report.cuts.length,ep.shots.length-1);
    return report;
  };
  return {...f,scan};
}
test('無人登記合併仍檢查每個切點，候選不覆寫原件，實際重建與估算相符', t=>{
  const {ep,scan,build,plan}=scanMerges(t);
  const r=scan(), pair=r.cuts[1];
  assert.equal(pair.from,'EP01-002');
  assert.equal(pair.to,'EP01-003');
  assert.equal(pair.state,'available',JSON.stringify(pair));
  assert.equal(pair.generatedDuration,4);
  assert.ok(r.recommended.some(g=>g.from===pair.from&&g.to===pair.to));
  ep.merges=r.recommended;
  const applied=scan();
  assert.equal(applied.cuts[1].state,'grouped');
  assert.deepEqual(applied.recommended,[]);
  const b=build();
  assert.equal(b.status,0,b.text);
  const job=plan().merges.find(g=>g.from===pair.from);
  assert.equal(job.generatedDuration,pair.generatedDuration);
});
test('漏合併掃描排除回憶、精準接幀、明示分開、工具超長、參考上限和超字',t=>{
  const {ep,p,scan}=scanMerges(t);
  const b=ep.shots[2], source=b.source;
  const reject=re=>{
    const result=scan();
    assert.equal(result.cuts[1].state,'separate');
    assert.match(result.cuts[1].reason,re);
    assert.ok(!result.recommended.some(g=>g.from<=b.id&&g.to>=b.id&&g.from!==b.id));
  };
  b.source='三年後，回憶'; reject(/跳躍|回憶/);
  b.source=source; b.separate_generation='必須保住聽者停頓';reject(/聽者/);
  delete b.separate_generation;
  p.merge_clip_range=[2,3];reject(/秒/);
  delete p.merge_clip_range;
  p.prompt_limits={video:{zh:8}};reject(/上限/);
  delete p.prompt_limits;
  b.video_inputs.references[0].asset='C02-a 設定圖';
  p.video_ref_max=1;reject(/參考圖/);
  p.video_ref_max=12;b.video_inputs={mode:'first_frame',first:{use:'構圖'}};
  reject(/首幀/);
});

test('實際建置拒絕空的單獨製作理由及與已選合併段互斥的鏡頭',t=>{
  const {ep,build}=scanMerges(t);
  ep.shots[1].separate_generation=' ';
  const empty=build(true);
  assert.notEqual(empty.status,0);
  assert.match(empty.text,/separate_generation.*理由/);
  ep.shots[1].separate_generation='聽者先掩住口';
  ep.merges=[group()];
  const conflict=build(true);
  assert.notEqual(conflict.status,0);
  assert.match(conflict.text,/EP01-002 已指定單獨製作.*聽者先掩住口/);
  delete ep.merges;
  const separate=build(true);
  assert.equal(separate.status,0,separate.text);
});

test('取景實算原機位的數字高度與借用格不同，單獨或合併都不借錯透視',t=>{
 const {ep,bible,p,build,plan}=project(t);
 bible.scenes[0].grid_views=Array.from({length:9},(_,i)=>'入口朝向貨架 '+(i+1));
 ep.setups.forEach((s,i)=>s.grid_cell=i+1);
 const s=ep.shots[1],cell=ep.setups.find(u=>u.id===s.setup).grid_cell;
 p.video_mode='t2v';p.video_ref_mode='混合';p.video_ref_max=12;
 s.height='2.1m';
 s.video_inputs={mode:'reference',references:[{asset:'S01 場景定稿圖',use:'入口相對位置'}]};
 for(const [mark,mismatch] of [['鏡心離地3.6公尺',true],['鏡心高210厘米',false],['離地約一公尺',true]]){
   bible.scenes[0].grid_views[cell-1]=mark;
   const r=build();
   assert.equal(r.status,0,r.text);
   const a=plan();
   for(const v of [a.shots[1].video,a.merges[0].video]){
    const task=a.tasks.find(t=>t.id===v);
    assert.equal(task.prompts.zh.includes('以本鏡機位為準'),mismatch,task.prompts.zh);
   }
 }
});

test('交接複核給出本鏡的實際證據，保留作者的等待和刻意提前',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[4];
  p.audio_plan='原生音訊';
  s.line={type:'對白',who:'C01',text:'等一下。放下。',tone:'沿用剛才的語氣'};
  s.cast[1].face='低頭欲言';
  s.camera='跟拍';
  delete s.motion;
  s.video_beats=[{at:0,text:'男子望門邊，等她說該去哪裡。'},{at:s.duration-.25,text:'她收手。他轉開臉。'}];
  s.sound='接上鏡未完的一聲長嘆';
  const flags=()=>scan().staging.handoff.filter(x=>x.shot===s.id);
  const rows=flags();
  for(const key of ['speech','tone','camera','response','sound','cut']) assert.ok(rows.some(x=>x.kind===key),key);
  assert.equal(rows.find(x=>x.kind==='cut').seconds,.25);
  assert.equal(s.line.text,'等一下。放下。');
  s.video_beats=[{at:0,text:'攝影機跟拍男子到門口，他停下。'}];
  s.line.text='等一下。';s.line.tone='尾音落低';
  s.sound='門軸響了一聲';
  assert.deepEqual(flags(),[]);
  s.line.text='等一下。放下。';
  s.line.cues=[{after:'等一下。',action:'1s | 他停口。'}];
  assert.ok(flags().some(x=>x.kind==='resume' && x.after[0]==='等一下。'));
  s.line.cues[0].after='放下。';
  assert.ok(!flags().some(x=>x.kind==='resume'));
});

test('逐人檢查裁線外的衣著參考，有意拍鞋的插入鏡保留原詞',t=>{
  const {ep,scan}=scanMerges(t),s=ep.shots[2];
  const ref=s.video_inputs.references[0];
  ref.use='髮型、臉頰和棕色短靴';
  const flags=()=>scan().staging.handoff.filter(h=>h.kind==='refCrop' && h.shot===s.id);
  assert.deepEqual(flags().map(h=>[h.asset,h.evidence]),[[ref.asset,ref.use]]);
  s.frame='側臉與抬到臉旁的鞋尖同框';
  assert.deepEqual(flags(),[]);
  s.frame='前景壓著畫面下沿';
  s.type='插入';
  assert.deepEqual(flags(),[]);
});

test('視線只填物件或人物時，單鏡與合併起幅都明說在看什麼，保留原有動詞',t=>{
  const {ep,p,build,plan}=project(t),s=ep.shots[1];
  p.video_mode='t2v';p.video_ref_mode='混合';p.video_ref_max=12;
  s.video_inputs={mode:'reference',references:[{asset:'C01-a 設定圖',use:'衣領和髮型'}]};
  const compile=(gaze)=>{
    s.cast[0].gaze=gaze;
    const r=build();assert.equal(r.status,0,r.text);
    const p=plan();
    return [p.shots[1].video,p.merges[0].video].map(id=>p.tasks.find(t=>t.id===id).prompts.zh);
  };
  for(const target of ['前排的船員','窗沿的紙角','畫右框外的來客','手中的印泥'])
    for(const text of compile(target)) assert.ok(text.includes('目光投向'+target),text);
  for(const fragment of ['銅釦','傳送帶末端','玻璃後小林','自动售票机','怔住'])
    for(const text of compile(fragment)){
      assert.ok(text.includes('視線：'+fragment),text);
      assert.ok(!text.includes('目光投向'+fragment),text);
    }
  for(const phrase of ['望著前排的人','閉著眼睛','臉埋在手臂裡','視線越過桌沿','頭低著，望向信封','朝向門口','雙眼失焦','右移半寸','低頭避開對方','向右找出口','眉心擰緊，低頭','上挑一下','左顧右盼','前方一片模糊，隨即閉眼'])
    for(const text of compile(phrase)){
      assert.ok(text.includes(phrase),text);
      assert.ok(!text.includes('目光投向'+phrase),text);
      assert.ok(!text.includes('視線：'+phrase),text);
    }
});

test('方位指代有多位候選才列出原詞與站位，衣著點名、對側和畫外分開看', t=>{
  const {ep,bible,scan}=scanMerges(t),s=ep.shots[4];
  const [guest,owner]=s.cast;
  const other=structuredClone(bible.characters[1]);
  bible.characters.push({...other,id:'C03',name:'來客',tag:'灰衣男子',variants:[{...other.variants[0],id:'C03-a'}]});
  guest.pos='畫面中間前景';owner.pos='畫面最左側';
  const far={...guest,char:'C03-a',pos:'畫右偏後'};s.cast.push(far);
  const rows=()=>scan().staging.handoff.filter(h=>h.kind==='gazeChoice' && h.shot===s.id);
  owner.gaze='看向右側的男子';
  const [first]=rows();
  assert.deepEqual(first?.candidates,[{char:guest.char,pos:guest.pos},{char:far.char,pos:far.pos}]);
  assert.equal(first.from,owner.char);assert.equal(first.evidence,owner.gaze);
  owner.gaze='右边男子';assert.equal(rows().length,1);
  owner.gaze='畫右的灰衣男子';assert.deepEqual(rows(),[]);
  owner.gaze='看右邊框外的男子';assert.deepEqual(rows(),[]);
  owner.gaze='右邊的男子';owner.pos='畫面中央';guest.pos='畫左前景';
  assert.deepEqual(rows(),[]);
});

test('聲畫落點要分辨雙側，單側清楚或整組齊落不拆成兩次',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[1];p.audio_plan='原生音訊';
  delete s.motion;
  s.video_beats=[{at:0,text:'她把右手移到桌沿。'},{at:1.4,text:'左掌按住信封。'}];
  const rows=()=>scan().staging.handoff.filter(h=>h.kind==='impactSide' && h.shot===s.id);
  s.sound='手掌拍桌一聲，水杯輕響。';
  assert.deepEqual(rows().map(r=>[r.field,r.evidence,r.cues]),[['sound',s.sound,s.video_beats]]);
  s.sound='右手掌拍桌一聲，水杯輕響。';assert.deepEqual(rows(),[]);
  s.sound='雙手掌同時拍桌。';assert.deepEqual(rows(),[]);
  s.sound='手掌拍桌一聲。';s.video_beats[0].text='她收起右腳。';assert.deepEqual(rows(),[]);
  s.sound=false;s.video_beats[0].text='她踩下右腳。';s.video_beats[1].text='左腳踏在踏板上。';
  s.post='皮靴重落一下。';assert.equal(rows()[0]?.field,'post');
  s.post='右皮靴重落一下。';assert.deepEqual(rows(),[]);
});

test('交替拍點按上一鏡的首側和數量接續，明示換手、停拍、全片時碼不推斷',t=>{
  const {ep,scan}=scanMerges(t),a=ep.shots[1],b=ep.shots[2];
  a.post='本鏡 0.3、0.9、1.5 秒左手起交替敲桌。';
  b.post='接上鏡節拍，0.1、0.7 秒兩響。之後空拍，讓它靜下來。';
  delete b.motion;
  b.video_beats=[{at:0,text:'她抬手。'},{at:.1,text:'左手輕敲桌面。'},{at:.7,text:'右手落下。'}];
  const rows=()=>scan().staging.handoff.filter(h=>h.kind==='cadence' && h.shot===b.id);
  assert.deepEqual(rows().map(r=>[r.prior,r.at,r.expected,r.observed,r.evidence]),[
    [a.id,.1,'右','左',b.video_beats[1].text],[a.id,.7,'左','右',b.video_beats[2].text]]);
  b.video_beats[1].text='右手輕敲桌面。';b.video_beats[2].text='左手落下。';assert.deepEqual(rows(),[]);
  b.video_beats[1].text='左手沒有落下。';assert.deepEqual(rows(),[]);
  b.video_beats[1].text='左手落下。';b.post='接上鏡節拍，刻意換手，0.1、0.7 秒左起交替敲桌。';
  b.video_beats[2].text='右手落下。';assert.deepEqual(rows(),[]);
  b.post='另起一輪，0.1、0.7 秒。';assert.deepEqual(rows(),[]);
  b.post='接上鏡節拍，全片 0.1、0.7 秒。';assert.deepEqual(rows(),[]);
});

test('同鏡明寫交替起腳，核對同時刻的接觸側，跳步處不自動指定落腳',t=>{
  const {ep,scan}=scanMerges(t),s=ep.shots[1];
  delete s.motion;
  s.video_beats=[{at:0,text:'她停步。'},{at:.6,text:'左靴落地。'},{at:1,text:'近側左靴踩實。'}];
  s.post='0.6、1、1.4秒左脚起轮流踩地。';
  const rows=()=>scan().staging.handoff.filter(h=>h.kind==='cadence');
  assert.deepEqual(rows().map(r=>[r.at,r.expected,r.observed]),[[1,'右','左']]);
  s.video_beats[2].text='近側右靴踩實。';assert.deepEqual(rows(),[]);
  s.video_beats[2].text='近側左靴踩實。';s.post='0.6、1、1.4秒左起交替踏步，中途跳拍。';
  assert.deepEqual(rows(),[]);
});

test('視線命名未入鏡者時提示畫外，已交代畫外或真的同框不追問', t=>{
  const {ep,scan}=scanMerges(t);
  const solo=ep.shots[3],pair=ep.shots[4];
  solo.cast[0].gaze='看向畫面左側的林晚';
  pair.cast[0].gaze='看向林晚的手';
  const find=()=>scan().staging.handoff.filter(h=>h.kind==='gaze');
  assert.deepEqual(find().map(h=>[h.shot,h.evidence,h.target]),[[solo.id,solo.cast[0].gaze,'C01']]);
  solo.cast[0].gaze='看向畫左框外的林晚';
  assert.deepEqual(find(),[]);
});

test('觀眾聲軌說中途歇氣，生成詞也要有可核對的續聲，不能用句末動作代替',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[4];
  p.audio_plan='原生音訊';
  s.cast[1].face='低頭欲言';
  s.line={type:'對白',who:'C01',text:'先坐。慢慢聊。',tone:'低聲',
    cues:[{after:'慢慢聊。',action:'他抬手'}]};
  const view={shot:s.id,picture:'他抬手。',sound:'他說「先坐。」頓了頓又說「慢慢聊。」'};
  ep.director_supervision={version:'1',blueprint:{theme:'等風',priority:'指尖'},
    beats:[{shot:s.id,focus:'停手',purpose:'讓開枕面'}],screen:[view]};
  const read=()=>scan().staging.handoff.filter(r=>r.kind==='resume' && r.shot===s.id);
  assert.deepEqual(read().map(r=>[r.field,r.after,r.evidence]),[['screen.sound',['先坐。'],view.sound]]);
  view.sound='他說“先坐。”等了片刻，“慢慢聊。”';
  assert.deepEqual(read().map(r=>r.after),[['先坐。']]);
  delete s.line.cues;
  view.sound='他說“先坐。”停了停，“慢慢聊。”';
  assert.deepEqual(read().map(r=>r.after),[['先坐。']]);
  view.sound='風停了一拍。他說「先坐。慢慢聊。」';
  assert.deepEqual(read(),[]);
  view.sound='他說「先坐。」窗外下起雨，又說「慢慢聊。」';
  assert.deepEqual(read(),[]);
});

test('原生台詞與後配交付分流，聲音的數字時點要說明從哪裡起算',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[4];
  p.audio_plan='原生音訊';
  s.line={type:'對白',who:'C01',text:'借過。',tone:'小聲'};
  s.cast[1].face='低頭欲言';
  s.post='後配 22.5 秒起，尾字輕收。';
  s.sound='門鈴在 1.5 秒響一次。';
  const check=()=>scan().staging.handoff.filter(x=>x.shot===s.id);
  const rows=check();
  assert.ok(rows.some(x=>x.kind==='voiceRoute' && x.evidence===s.post && x.speech===s.line.text));
  assert.ok(rows.some(x=>x.kind==='soundClock' && x.evidence===s.sound));
  s.post='必要時整句同人後配。';
  s.sound='本鏡起算 1.5 秒門鈴響一次。';
  assert.ok(!check().some(x=>['voiceRoute','soundClock'].includes(x.kind)));
  s.post='配音取代原生人聲，不疊放。';
  s.sound='全片 22.5 秒一聲門鈴。';
  assert.ok(!check().some(x=>['voiceRoute','soundClock'].includes(x.kind)));
  p.audio_plan='原生音效';
  s.post='後配 22.5 秒起。';
  assert.ok(!check().some(x=>x.kind==='voiceRoute'));
});

test('後配的聲音條件若只指向別鏡，交接標出原句，另核畫外來源',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[4];
  p.audio_plan='原生音訊';
  s.line={type:'畫外音',who:'C01',text:'十點關門。',tone:'從容說完'};
  s.cast=s.cast.filter(c=>!c.char.startsWith('C01-'));
  const collect=()=>scan().staging.handoff.filter(x=>x.shot===s.id&&x.kind==='voiceContext');
  for (const text of ['沿用第六鏡的音量與方位。','声场照上一镜处理。','同 EP02-031 的距離和響度。','Voice level as in shot 4.']){
    s.post=text;
    assert.deepEqual(collect().map(x=>[x.field,x.evidence,x.speech]),[['post',text,s.line.text]]);
  }
  s.post='本鏡畫外右側樓梯裡傳來，近處正常音量。沿用上一鏡的藍灰反光。';
  assert.deepEqual(collect(),[]);
  s.line.tone='照上一句的語氣';
  assert.deepEqual(collect().map(x=>x.field),['line.tone']);
  for(const text of ['音量和先前的低語一樣','重音与刚才那句相同','音高和前一次一样','Pitch as before.']){
    s.line.tone=text;
    assert.deepEqual(collect().map(x=>x.evidence),[text]);
  }
  s.line.tone='起音輕，最後一個字和窗外的雨聲一樣輕';
  assert.deepEqual(collect(),[]);
  s.line.tone='半聲招呼，尾字輕收';
  s.post='門後的短促咳聲於第二鏡結束，不再延長。';
  assert.deepEqual(collect(),[]);
  s.line.native_audio={entry:'門縫傳來店員的畫外聲。'};
  s.post='聲量照上一句，另取現場門聲。';
  assert.deepEqual(collect(),[]);
});

test('交接的拍擊提示同列對白卡點，不省略卡點才有的發力側',t=>{
  const {ep,p,scan}=scanMerges(t),s=ep.shots[4];p.audio_plan='原生音訊';
  s.line={type:'對白',who:'C01',text:'等等。',tone:'急促',cues:[{after:'等等。',action:'1.1s | 左掌拍在扶手上。'}]};
  s.cast[1].face='低頭不語';
  delete s.motion;
  s.video_beats=[{at:0,text:'左手鬆開。'},{at:1.4,text:'右手仍握住杯子。'}];
  s.sound='手掌拍扶手一聲。';
  const flags=()=>scan().staging.handoff.filter(x=>x.shot===s.id&&x.kind==='impactSide');
  assert.deepEqual(flags().map(x=>x.lineCues),[[{after:'等等。',text:'1.1s | 左掌拍在扶手上。'}]]);
  s.line.cues[0].action='1.1s | 右腳點地。';
  assert.deepEqual(flags().map(x=>x.lineCues),[[]]);
});

test('後製效果須連片尾共用詞一起看，保留可見的接觸位置，不能改寫指令',t=>{
  const {ep,p,bible,scan}=scanMerges(t);
  const s=ep.shots[4];
  bible.effects=[{id:'F03',name:'星光',desc:'白星',make:'後製'}];
  s.fx=[{id:'F03',pos:'袖口'}];
  p.video_suffix='星光由後製合成';
  const take=()=>scan().staging.handoff.filter(x=>x.shot===s.id);
  assert.ok(take().some(x=>x.kind==='effect' && x.id==='F03' && x.position==='袖口'));
  assert.ok(take().some(x=>x.kind==='shared' && x.field==='project.video_suffix' && x.evidence===p.video_suffix));
  p.video_suffix='衣料紋理清楚';
  assert.ok(!take().some(x=>x.kind==='shared'));
});

test('全片合併複核另列多人動作的取景空白與未拆揭詞，不讓已編組遮掉',t=>{
  const {ep,scan,build}=scanMerges(t);
  const s=ep.shots[4];
  ep.action_direction={styles:{C01:'先看信封',C02:'停步'},rounds:[{from:s.id,to:s.id,lead:'C01',pattern:'緩緩抬眼',result:'終於對視'}]};
  s.line={type:'對白',who:'C01',text:'你還沒拆？',tone:'輕聲',cues:[{after:'你還',action:'抬眼。'}]};
  s.cast[1].face='抬頭欲言';
  ep.merges=[group()];
  const report=scan();
  assert.deepEqual(report.staging.missingSamples,[s.id]);
  assert.ok(report.staging.missingHeight.includes(s.id));
  assert.ok(report.staging.subtitleTiming.includes(s.id));
  assert.equal(report.staging.shots.length,ep.shots.length);
  assert.equal(report.staging.shots[1].group,'G01');
  const check=build(true);
  assert.equal(check.status,0,check.text);
  assert.match(check.text,/取景取樣不足.*EP01-005/);
  assert.match(check.text,/整句先顯.*EP01-005/);
  s.height='1m';s.lens='35mm';
  s.frame_checks=[{at:0,eye:[0,-3,1],look:[0,0,1],points:[{name:'肩',xyz:[0,0,1]}]}];
  assert.deepEqual(scan().staging.missingSamples,[s.id]);
  s.frame_checks.push({...structuredClone(s.frame_checks[0]),at:1,points:[
    {name:'肩',xyz:[0,0,1]},{name:'眼',xyz:[.10,0,1.03]}]});
  const pending=scan().staging;
  assert.ok(pending.missingSamples.includes(s.id));
  s.frame_checks[0].points=structuredClone(s.frame_checks[1].points);
  delete s.line.cues;
  const done=scan().staging;
  assert.deepEqual(done.missingSamples,[]);
  assert.deepEqual(done.subtitleTiming,[]);
  assert.equal(done.shots[4].sampleTimes.length,2);
  assert.ok(!done.missingHeight.includes(s.id));
});

test('相鄰取樣移速只追蹤同鏡相同名稱，不把中途失蹤的點連起來',t=>{
  const {ep,scan}=scanMerges(t);
  const s=ep.shots[4];
  s.height='1m';s.lens='35mm';
  s.frame_checks=[0,.4,1].map((at,i)=>({at,eye:[0,-3,1],look:[0,0,1],
    points:[{name:'掌心',xyz:[0,[0,0,.45][i],1]},{name:'枕',xyz:[0,0,1]}]}));
  const leg=()=>scan().staging.shots[4].travel;
  assert.deepEqual(leg(),[{point:'掌心',from:.4,to:1,meters:.45,minSpeed:.75}]);
  ep.director_supervision={version:'1',blueprint:{theme:'等風',priority:'指尖'},beats:[{shot:s.id,focus:'停手',purpose:'讓開枕面'}]};
  const turn={id:'pull',shot:s.id,track:'movement',cue:'伸手',purpose:'護住小孩',at:0,until:.6,distance:.3,speed:.5};
  ep.film_review=[turn];
  const signals=()=>scan().staging.unboundSpeed;
  assert.deepEqual(signals(),[{shot:s.id,id:'pull',limit:.5,point:'掌心',from:.4,to:1,meters:.45,minSpeed:.75}]);
  turn.until=.4;turn.distance=.2;
  assert.deepEqual(signals(),[]);
  turn.until=1;
  turn.sample_point='掌心';
  assert.deepEqual(signals(),[]);
  delete ep.film_review;
  s.frame_checks[1].points[0].name='左掌';
  assert.deepEqual(leg(),[]);
  s.frame_checks[0].points[0].name='左掌';
  s.frame_checks[1].points[0].xyz=[.3,0,1.4];
  assert.deepEqual(leg(),[{point:'左掌',from:0,to:.4,meters:.5,minSpeed:1.25}]);
});

test('起幅複核辨認動作結果，忽略前後景與肩後等空間詞',t=>{
  const {ep,scan,build}=scanMerges(t);
  const s=ep.shots;
  s[1].frame+='。放下后右手才挡住桌角';
  s[2].frame+='。轉身後左肩移到近處';
  s[3].frame+='。前后景，肩後是門，左后方为墙';
  s[4].frame+='。Two seconds later she turns';
  s[5].frame+='。The after-hours sign behind him，綠衣在稍後方、後景在遠處';
  const kept=[s[6].frame,s[7].frame];
  s[6].frame+='。稍后伸来的掌根挡住右耳';
  s[7].frame+='。A moment later she raises her elbow';
  ep.merges=[group()];
  const a=scan().staging;
  assert.deepEqual(a.entryTiming,[s[1].id,s[2].id,s[4].id,s[6].id,s[7].id]);
  const check=build(true);
  assert.equal(check.status,0,check.text);
  assert.match(check.text,/起幅.*EP01-002.*EP01-003.*EP01-005/);
  s[1].frame='手腕在桌邊，左肩後有牆';
  s[2].frame='肩在近處';
  s[4].frame='桌角在畫面右側';
  [s[6].frame,s[7].frame]=kept;
  assert.deepEqual(scan().staging.entryTiming,[]);
});

test('跨場群像首鏡要重認位置，即使同組內取樣已滿',t=>{
  const {ep,bible,scan,build}=scanMerges(t);
  const s=ep.shots[4];
  bible.scenes.push({...structuredClone(bible.scenes[0]),id:'S02',name:'前室'});
  bible.characters.push({...structuredClone(bible.characters[1]),id:'C03',name:'來客',tag:'長髮來客',
    variants:[{...structuredClone(bible.characters[1].variants[0]),id:'C03-a'}]});
  for(const v of ep.shots.slice(4,6)) {
    v.scene='S02';delete v.setup;
    v.cast.push({...structuredClone(v.cast[0]),char:'C03-a',pos:'右邊緣，稍遠處'});
    v.height='1m';v.lens='35mm';
    v.frame_checks=[0,1].map(at=>({at,eye:[0,-3,1],look:[0,0,1],points:[{name:'肩',xyz:[0,0,1]},{name:'眼',xyz:[.1,0,1]}]}));
  }
  ep.merges=[group()];
  const view=scan().staging;
  assert.deepEqual(view.reorient,[s.id]);
  assert.ok(!view.missingSamples.includes(s.id));
  const check=build(true);
  assert.equal(check.status,0,check.text);
  assert.match(check.text,/換場.*EP01-005/);
  s.cast.pop();
  assert.deepEqual(scan().staging.reorient,[]);
});

test('實測起幅機位重現，逐次提醒陳設漏寫，剪近、換視角或有移走動作不報',t=>{
  const {ep,bible,scan,build}=scanMerges(t);
  bible.props.push({id:'P02',name:'墨盒',desc:'圓形墨盒',detail:'深色木盒'});
  const [a,b,c]=[2,4,7].map(i=>ep.shots[i]);
  for(const s of [a,b,c]){
    delete s.setup;
    s.height='1m';s.lens='35mm';
    s.frame_checks=[{at:0,eye:[0,-3,1],look:[0,0,1],points:[{name:'桌沿',xyz:[0,0,1]}]}];
  }
  a.props+='，桌邊擺著{P02}';
  const rows=[b,c].map(s=>({from:a.id,shot:s.id,prop:'P02'}));
  assert.deepEqual(scan().staging.returnProps,rows);
  const check=build(true);
  assert.equal(check.status,0,check.text);
  assert.match(check.text,/EP01-005.*P02.*EP01-003.*機位/);
  c.frame_checks[0].look=[.1,0,1];
  b.lens='70mm';
  assert.deepEqual(scan().staging.returnProps,[]);
  b.lens='35mm';
  c.frame_checks[0].look=[0,0,1];
  b.frame_checks[0].up=[1,0,0];
  c.frame_checks[0].width_mm=24;
  assert.deepEqual(scan().staging.returnProps,[]);
  delete b.frame_checks[0].up;
  delete c.frame_checks[0].width_mm;
  b.props+='，墨盒仍在右側';
  assert.deepEqual(scan().staging.returnProps,[rows[1]]);
  const cut=ep.shots[3];
  delete cut.motion;
  cut.video_beats=[{at:0,text:'男人在門前站住。'},{at:1,text:'他顺手拿走墨盒。'}];
  assert.deepEqual(scan().staging.returnProps,[]);
});

test('秒數和筆數相同時選最短的最長重做段，仍保留別組和每個切點', t=>{
  const {ep,p,scan}=scanMerges(t);
  p.clip_range=[2,15];
  p.merge_clip_range=[2,12];
  ep.shots.forEach((s,i)=>{
    if(i<1 || i>3){s.separate_generation='獨立保留表演';return;}
    s.duration=[0,4,4,7][i];
    s.video_inputs={mode:'reference',references:[{asset:i===3?'C02-a 設定圖':'C01-a 設定圖',use:'衣著'}]};
    if(i===3)s.link='接續';
    if(!s.end)s.end='人物和衣著留在原位。';
  });
  const result=scan();
  assert.deepEqual(result.candidates.filter(c=>!c.reason).map(c=>[c.from,c.to,c.generatedDuration,c.individualSeconds]),[
    ['EP01-002','EP01-003',8,8],['EP01-003','EP01-004',11,11]]);
  assert.deepEqual([result.secondsSaved,result.tasksSaved],[0,1]);
  assert.deepEqual(result.recommended.map(c=>[c.from,c.to]),[['EP01-002','EP01-003']]);
  ep.shots[1].duration=7;
  ep.shots[3].duration=4;
  assert.deepEqual(scan().recommended.map(c=>[c.from,c.to]),[['EP01-003','EP01-004']]);
});

// A point is behind a screen at the cut. A side view can see around it.
// Preserve actor/camera differences and surface contacts as separate evidence.
function sightSample(at,x=0,extra={}){
  return {at,eye:[x,-3,1],look:[0,0,1],points:[{name:'標記',xyz:[0,0,1]}],...extra};
}
const panel=()=>[{id:'屏',min:[-.1,-1,.3],max:[.1,-.9,1.7]}];
const covered=()=>({occluders:panel(),sightlines:[{to:'標記',expect:'blocked'}]});
const setSight=(s,...frames)=>Object.assign(s,{height:'1m',lens:'35mm',frame_checks:frames});

test('換機位重投被擋點，追到下一次明確揭示，不靠演員視線或舊遮擋體替新機位背書',t=>{
  const {ep,scan}=scanMerges(t),[a,b,c,d,e]=ep.shots;
  setSight(a,sightSample(a.duration,0,covered()));
  setSight(b,sightSample(0,1,{points:[{name:'賓客',xyz:[0,0,1]}]}));
  setSight(c,sightSample(0,1,{points:[{name:'標記',xyz:[0,0,1]},{name:'左眼',xyz:[0,-2,1]}],
    occluders:panel(),sightlines:[{from:'左眼',to:'標記',expect:'blocked'}]}));
  setSight(d,sightSample(0,1,{occluders:panel(),sightlines:[{to:'標記'}]}));
  setSight(e,sightSample(0,1));
  const view=scan().staging.visibility;
  assert.deepEqual(view.carry.map(r=>[r.origin,r.shot,r.point,r.position]),[
    [a.id,b.id,'標記','prior'],[a.id,c.id,'標記','sample']]);
  assert.equal(view.carry[0].x,.5);
  assert.deepEqual(view.carry[0].previousHits,['屏']);
  assert.deepEqual(view.gaps,[]);
  assert.deepEqual(view.inside,[]);
  assert.deepEqual(view.changes,[]);
  setSight(b,sightSample(0,0,covered()));
  setSight(c,sightSample(0,1,{look:[2,-3,1],points:[{name:'新中心',xyz:[2,-3,1]}]}));
  assert.deepEqual(scan().staging.visibility.carry,[]);
});

test('缺少取景時點另列，換場或僅演員被擋時不跨鏡推論',async t=>{
  const {ep,scan}=scanMerges(t),[a,b,c]=ep.shots;
  setSight(a,sightSample(a.duration,0,covered()));
  setSight(c,sightSample(0,1));
  const v=scan().staging.visibility;
  assert.ok(v.gaps.some(r=>r.shot===b.id&&r.point==='標記'));
  assert.equal(v.carry[0].shot,c.id);
  const {frameChecks,visibilityReview}=await import('../plugin/shared/scripts/camera_projection.mjs');
  const reports=new Map([[a.id,frameChecks(a,'16:9',35)],[c.id,frameChecks(c,'16:9',35)]]);
  assert.deepEqual(visibilityReview([a,{...c,scene:'S22'}],'16:9',reports).carry,[]);
  const f=a.frame_checks[0];
  f.points.push({name:'右眼',xyz:[0,-2,1]});
  f.sightlines[0].from='右眼';
  const only=scan().staging.visibility;
  assert.deepEqual(only.carry,[]);
  assert.deepEqual(only.gaps,[]);
  delete f.sightlines[0].from; f.at=a.duration-.1;
  assert.deepEqual(scan().staging.visibility.carry,[]);
});

test('同物的觀眾與角色分開記錄變化區間，間隔內沒查過的時刻不說首見',t=>{
  const {ep,scan}=scanMerges(t),[a]=ep.shots;
  const f=(at,x,u)=>sightSample(at,x,{points:[{name:'標記',xyz:[0,0,1]},{name:'右眼',xyz:[u,-2,1]}],
    occluders:panel(),sightlines:[{to:'標記',expect:x?'clear':'blocked'},{from:'右眼',to:'標記',expect:u?'clear':'blocked'}]});
  setSight(a,f(0,0,0),sightSample(.2,0),f(.5,1,0),f(.9,1,1),f(1.5,0,.4));
  const v=scan().staging.visibility;
  assert.deepEqual(v.changes.map(r=>[r.shot,r.from,r.point,r.after,r.at,r.expect]),[
    [a.id,null,'標記',0,.5,'clear'],[a.id,'右眼','標記',.5,.9,'clear'],[a.id,null,'標記',.9,1.5,'blocked']]);
});

test('實體點進入遮擋盒只提示，落在表面、貼住或脫開分清',t=>{
  const {ep,scan}=scanMerges(t),[a]=ep.shots;
  const f=(at,x)=>sightSample(at,0,{...covered(),points:[{name:'標記',xyz:[0,0,1]},{name:'活動柄',xyz:[x,-.95,1]}]});
  setSight(a,f(0,.12),f(.1,.10),f(.2,.098),f(.4,.096),f(.5,.10));
  const v=scan().staging.visibility;
  assert.deepEqual(v.inside,[{shot:a.id,point:'活動柄',box:'屏',first:.2,last:.4,maxInset:.004}]);
});

function passingGuide(t) {
  const f=project(t);
  Object.assign(f.p,{video_mode:'t2v',video_ref_max:12,video_ref_mode:'參考圖'});
  f.bible.props.push({id:'P92',name:'鈴',desc:'一枚黃銅小鈴',detail:'鈴口缺了一角',states:{破:'裂開的黃銅鈴'}});
  const [a,b]=f.ep.shots.slice(1,3);
  a.video_beats=[{at:.4,text:'她看著{P92}滾過桌前'},{at:1,text:'{P92}滾出畫面'}];
  delete a.motion;
  b.motion='她回頭看著窗邊的{P92:破}';
  return {...f,a,b,id:'asset:P92 道具圖'};
}

test('過程參考只給影片，節拍和 motion 都有正確狀態與模板，組內只掛一次',t=>{
  const {build,plan,a,b,id}=passingGuide(t);
  const r=build();
  assert.equal(r.status,0,r.text);
  const p=plan(),task=key=>p.tasks.find(q=>q.id===key);
  for(const [s,asset,form] of [[a,id,'一枚黃銅小鈴'],[b,id+'・破','裂開的黃銅鈴']]){
    const single=task(s.id+':video'),image=task(p.shots.find(q=>q.id===s.id).firstFrame);
    const k=single.inputs.findIndex(q=>q.taskId===asset);
    assert.ok(k>=0,asset);
    assert.equal(single.inputs.filter(q=>q.taskId===asset).length,1);
    assert.ok(!image?.inputs.some(q=>q.taskId===asset));
    assert.ok(!image?.prompts.zh.includes('黃銅'));
    assert.ok(single.prompts.zh.includes(form+'（圖'+(k+1)+'）'),single.prompts.zh);
    assert.ok(p.referenceTemplates[single.id].prompts.zh.includes(form+'（{{ref:'+(k+1)+'}}）'));
    assert.ok(single.inputs[k].use.zh.includes('時機'));
    const m=task('G01:merged-video').inputs.filter(q=>q.taskId===asset);
    assert.equal(m.length,1);
    assert.ok(m[0].use.zh.includes(s.id));
  }
  assert.deepEqual(p.assetUsage[id].shots,[a.id]);
  assert.deepEqual(p.assetUsage[id].merges,['G01']);
});

test('過程參考與尾態重合時保留動作時機，明列引用沿用既有用途，不挪動其他圖號',t=>{
  const {ep,build,plan,a,b,id}=passingGuide(t);
  a.end='她捏住{P92}';
  b.video_inputs={mode:'reference',references:[{asset:'C01-a 設定圖',use:'衣領'},{asset:'P92 道具圖・破',use:'裂痕'}]};
  const r=build();assert.equal(r.status,0,r.text);
  const p=plan(),task=s=>p.tasks.find(q=>q.id===s.id+':video');
  const hit=task(a).inputs.filter(r=>r.taskId===id);
  assert.equal(hit.length,1);
  assert.match(hit[0].use?.zh??'',/時機/);
  assert.equal(task(b).inputs.length,2);
  assert.equal(task(b).inputs[1].use.zh,'裂痕');
  assert.match(task(b).prompts.zh,/裂開的黃銅鈴（圖2）/);
  b.video_inputs.references.pop();
  const omitted=build();
  assert.equal(omitted.status,0,omitted.text);
  assert.equal(plan().tasks.find(q=>q.id===b.id+':video').inputs.length,1);
  assert.match(omitted.text,/EP01-003.*P92 道具圖・破.*未列/);
  assert.doesNotMatch(plan().tasks.find(q=>q.id===b.id+':video').prompts.zh,/裂開的黃銅鈴（圖/);
  ep.asset_usage={[id+'・破']:'text'};
  const opt=build();assert.equal(opt.status,0,opt.text);
  assert.doesNotMatch(opt.text,/EP01-003.*P92 道具圖・破.*未列/);
});

test('過程參考服從文字、備用、停用及可選排序，不拿掉必要圖湊上限',t=>{
  const {ep,p,build,plan,a,b,id}=passingGuide(t);
  const get=s=>plan().tasks.find(q=>q.id===s.id+':video');
  delete ep.merges;
  const first=build();assert.equal(first.status,0,first.text);
  const max=get(a).inputs.length-1;
  p.video_ref_max=max;
  const limited=build();
  assert.match(limited.text,/EP01-002.*自動影片參考圖.*超過/);
  a.ref_roles={'P92 道具圖':{optional:true,use:'缺口'}};
  b.ref_roles={'P92 道具圖・破':false};
  const r=build();assert.equal(r.status,0,r.text);
  assert.equal(get(a).inputs.length,max);
  assert.ok(!get(a).inputs.some(x=>x.taskId===id));
  assert.ok(!get(b).inputs.some(x=>x.taskId===id+'・破'));
  assert.doesNotMatch(get(a).prompts.zh,/黃銅小鈴（圖/);
  delete a.ref_roles;p.video_ref_max=12;
  delete b.ref_roles;
  ep.asset_usage={[id]:'text',[id+'・破']:'spare'};
  const skip=build();assert.equal(skip.status,0,skip.text);
  for(const s of [a,b])assert.ok(get(s).inputs.every(x=>!x.taskId?.startsWith(id)));
});

test('過程參考不得讓純文字、首幀或尾幀畫出僅在途中出現的物件',t=>{
  const {ep,p,build,plan,a,id}=passingGuide(t);
  delete ep.merges;
  for(const mode of ['i2v','t2v']){
    p.video_mode=mode;
    if(mode==='t2v')a.video_inputs={mode:'text'};
    const r=build();
    assert.equal(r.status,0,r.text);
    const made=plan().tasks.filter(q=>q.shotId===a.id);
    assert.ok(made.length);
    assert.ok(made.every(t=>t.inputs.every(x=>x.taskId!==id)));
    for(const q of made.filter(t=>t.stage!=='video'))assert.doesNotMatch(q.prompts.zh,/黃銅小鈴/);
    assert.match(made.find(t=>t.stage==='video').prompts.zh,/黃銅小鈴/);
  }
});

test('過程參考按原聲或後配動作掛圖，重填 refs 不把途中道具送回起幅',t=>{
  const {ep,p,build,plan,a,id}=passingGuide(t);
  delete ep.merges;
  delete a.video_beats;
  a.motion='她看向窗外';
  a.line={type:'對白',who:'C01',text:'你還沒拆？',cues:[{after:'你還',action:'1 秒｜她望著{P92}',dub_action:'1 秒｜她接住{P92:破}'}]};
  for(const [mode,key,look] of [['原生音訊',id,'一枚黃銅小鈴'],['原生音效',id+'・破','裂開的黃銅鈴']]){
    p.audio_plan=mode;
    a.refs=[key.slice(6)];
    const r=build();assert.equal(r.status,0,r.text);
    const q=plan().tasks.filter(x=>x.shotId===a.id);
    const v=q.find(x=>x.stage==='video');
    assert.deepEqual(v.inputs.filter(i=>i.taskId.startsWith(id)).map(i=>i.taskId),[key]);
    assert.ok(v.prompts.zh.includes(look+'（圖'));
    assert.ok(q.filter(x=>x.stage!=='video').every(x=>!x.inputs.some(i=>i.taskId.startsWith(id))));
  }
});

test('過程參考缺少狀態圖，不可把相反狀態的原圖號綁到後段',t=>{
  const {ep,b,build,plan}=passingGuide(t);
  delete ep.merges;
  b.props='窗台上有{P92}';
  b.video_inputs={mode:'reference',references:[{asset:'P92 道具圖',use:'初始狀態'}]};
  const r=build();assert.equal(r.status,0,r.text);
  const v=plan().tasks.find(q=>q.id===b.id+':video');
  assert.match(v.prompts.zh,/一枚黃銅小鈴（圖1）/);
  assert.match(v.prompts.zh,/裂開的黃銅鈴/);
  assert.doesNotMatch(v.prompts.zh,/裂開的黃銅鈴（圖1）/);
});

test('過程參考的場景與普通道具預設用途須對齊實際單鏡及組詞',t=>{
  const {build,a,plan}=passingGuide(t);
  a.props='桌旁擺著{P92}';
  const r=build();assert.equal(r.status,0,r.text);
  const p=plan(),v=p.tasks.find(q=>q.id===a.id+':video'),g=p.tasks.find(q=>q.id==='G01:merged-video');
  for(const ref of v.inputs){
    const use=ref.use?.zh;
    assert.ok(use&&v.prompts.zh.includes(use),ref.taskId);
    assert.ok(g.prompts.zh.includes(use),use);
  }
});

test('過程參考辨認途中生成特效，不掛後製層',t=>{
  const {bible,ep,a,build,plan}=passingGuide(t);
  delete ep.merges;
  bible.effects=[{id:'F01',name:'弧光',desc:'一道細弧',detail:'亮邊',states:{藍:'一道淡青細弧'}},
    {id:'F03',name:'星光',desc:'白星',make:'後製'}];
  a.video_beats=[{at:.2,text:'窗角浮現{F01:藍}'},{at:1,text:'亮斑與{F03}重疊'}];
  const r=build();assert.equal(r.status,0,r.text);
  const v=plan().tasks.find(q=>q.id===a.id+':video');
  assert.ok(v.inputs.some(i=>i.taskId==='asset:F01 特效參考圖・藍'));
  assert.ok(!v.inputs.some(i=>i.taskId.startsWith('asset:F03 ')));
  assert.match(v.prompts.zh,/一道淡青細弧（圖/);
});

test('切點同名點只比同場相鄰鏡的精確尾首，不以換機、隔鏡或猜測動作代替實測',t=>{
  const {ep,scan,build}=scanMerges(t),[a,b,c,d,e]=ep.shots;
  const mark=(at,x,eye=1)=>sightSample(at,eye,{points:[{name:'眼',xyz:[x,0,1]},{name:'杯底',xyz:[0,0,1]}]});
  setSight(a,mark(a.duration,0,0));
  setSight(b,mark(0,.13),mark(b.duration,.02));
  setSight(c,mark(.1,.22),mark(c.duration-.02,.12));
  setSight(d,mark(0,.24),mark(d.duration,.11));
  setSight(e,mark(0,.11,0));
  assert.deepEqual(scan().staging.visibility.cutOffsets,[
    {origin:a.id,shot:b.id,point:'眼',delta:[.13,0,0],distance:.13}
  ]);
  assert.match(build(true).text,/切點座標.*EP01-002/);
  delete b.frame_checks;
  assert.deepEqual(scan().staging.visibility.cutOffsets,[]);
});

test('切點同名點保留各軸位移，平移原點需審核，不把同名異場當連戲錯',async t=>{
  const {ep}=scanMerges(t),[a,b]=ep.shots;
  const f=(at,p)=>sightSample(at,0,{points:[{name:'紅花',xyz:p}]});
  setSight(a,f(a.duration,[.1,.2,1]));
  setSight(b,f(0,[-.2,.6,1]));
  const {frameChecks,visibilityReview}=await import('../plugin/shared/scripts/camera_projection.mjs');
  const views=new Map([a,b].map(s=>[s.id,frameChecks(s,'16:9',35)]));
  const check=x=>visibilityReview([a,x],'16:9',views).cutOffsets;
  assert.deepEqual(check(b),[{origin:a.id,shot:b.id,point:'紅花',delta:[-.3,.4,0],distance:.5}]);
  assert.deepEqual(check({...b,scene:'S77'}),[]);
});

test('展開資產前後量詞衝突要提示，不能把明示複數偷偷改成單個',t=>{
  const {ep,bible,build,plan,a}=passingGuide(t);
  delete ep.merges;
  a.video_beats[0].text='桌面滑過一枚{P92}';
  a.video_beats[1].text='緊接著兩枚{P92}跟上';
  const r=build();assert.equal(r.status,0,r.text);
  assert.match(r.text,/EP01-002.*量詞.*一枚.*一枚/);
  assert.match(r.text,/EP01-002.*量詞.*兩枚.*一枚/);
  assert.ok(plan().tasks.find(q=>q.id===a.id+':video').prompts.zh.includes('兩枚'));
  a.video_beats[0].text='一枚在上，{P92}在下';
  a.video_beats[1].text='一枚{P92:破}跟上';
  assert.doesNotMatch(build(true).text,/量詞/);
});

test('試排保留任何單鏡與組段原詞，明標假設，只在紙上估，不觸發實際合併',t=>{
  const {p,build,read,plan,dir}=project(t);
  const ok=build();assert.equal(ok.status,0,ok.text);
  const old=plan();
  p.tool_limits.multi_shot_reference='plan';
  p.video_ref_max=12;
  const result=build();assert.equal(result.status,0,result.text);
  assert.match(result.text,/多鏡試排/);
  const data=plan();
  assert.deepEqual(data.mergeAssumption,{videoRefMax:12});
  assert.deepEqual(data.tasks,old.tasks);
  assert.deepEqual(data.shots,old.shots);
  assert.deepEqual(data.merges,old.merges);
  assert.match(read('EP01-storyboard.md'),/多鏡試排/);
  const report=spawnSync(process.execPath,[path.join(sharedDir,'scripts','build_storyboard.mjs'),'bible.json','EP01.json','--merge-review'],{cwd:dir,encoding:'utf8'});
  assert.equal(report.status,0,report.stderr);
  assert.deepEqual(JSON.parse(report.stdout).mergeAssumption,data.mergeAssumption);
  const status=(...args)=>spawnSync(process.execPath,[path.join(sharedDir,'scripts','run_production.mjs'),'plan.json','status',...args],{cwd:dir,encoding:'utf8'});
  const blocked=status();assert.notEqual(blocked.status,0);
  assert.match(blocked.stderr,/多鏡試排.*--no-merges/);
  const singles=status('--no-merges');assert.equal(singles.status,0,singles.stderr);
  assert.doesNotMatch(singles.stdout,/G01:merged-video/);
  p.video_ref_max=0;assert.notEqual(build(true).status,0);
  p.video_ref_max=12;p.tool_limits.multi_shot_reference='yes';
  assert.notEqual(build(true).status,0);
});

test('同景省時切點同時約束漏合併建議與已選段，前後仍可各自合併',t=>{
  const {ep,scan,build}=scanMerges(t);
  const [a,b]=ep.shots.slice(1,3);
  const original=b.continuity;
  const check=(line)=>{
    b.continuity=line;
    const r=scan();
    assert.equal(r.cuts[1].state,'separate',JSON.stringify(r.cuts[1]));
    assert.match(r.cuts[1].reason,/時間跳躍/);
    assert.ok(!r.recommended.some(g=>g.from<=a.id&&g.to>=b.id));
    ep.merges=[group()];
    const result=build(true);delete ep.merges;
    assert.equal(result.status,1,result.text);
    assert.match(result.text,/時間跳躍/);
  };
  check('省去收拾桌子、上樓和換班的時間。窗外天色未變。');
  check('旁人不動。已略过打包的过程。');
  check({zh:'同一個房間',en:'We skip the time it takes to pack the case.'});
  b.continuity=original;
  a.continuity='她不曾離開，省去膠片顆粒效果。';
  b.transition='跳接';
  const jump=scan();assert.equal(jump.cuts[1].state,'available',JSON.stringify(jump.cuts[1]));assert.match(jump.cuts[1].reason,/跳接/);
  assert.equal(jump.recommended.length,0);
  ep.merges=[group()];assert.equal(build(true).status,0);
  delete ep.merges;delete b.transition;
  b.continuity='不省略收信的過程，不是時間跳躍。';
  assert.equal(scan().recommended.length,1);
  b.continuity+='接著省略等人的時間。';check(b.continuity);
  b.continuity=original;
  // The ellipsis precedes the first member, outside the group.
  a.continuity='省去他穿外衣的時間。';
  assert.ok(scan().recommended.some(g=>g.from===a.id&&g.to===b.id));
});
test('同景省時也能從切點交接識別，保留反打投影與畫外連續走位',t=>{
  const {ep,scan}=scanMerges(t);
  const [a,b]=ep.shots.slice(1,3);
  a.physical_continuity=[{subject:'C01',visible:[],start:{position:'門內'}}];
  b.physical_continuity=[{subject:'C01',visible:[],start:{position:'桌邊'},changes_at_cut:{position:'省去走到桌邊的過程。'}}];
  assert.match(scan().cuts[1].reason,/時間跳躍/);
  b.physical_continuity[0].changes_at_cut.position='上一鏡畫外走到桌邊，反打投影改變';
  const cont=scan();assert.equal(cont.recommended.length,1,JSON.stringify(cont.cuts[1]));
  b.physical_continuity[0].changes_at_cut.position='這裡沒有省去移動的時間';
  assert.equal(scan().recommended.length,1);
});
