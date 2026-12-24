// 掛上去的每份素材都要在提示詞裡被指名：逐鏡影片加掛的圖用圖號，製作清單頂層的 referenceTemplates
// 把圖號換成 {{ref:N}}，prepare_libtv_prompt.mjs 再換成 LibTV 的 {{Node}}。
// 執行：node --test（需要 Node 18 以上）
import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyExampleProductionDocuments } from './helpers/example-production-documents.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.join(ROOT, 'plugin', 'shared');
const BUILD = path.join(SHARED, 'scripts', 'build_storyboard.mjs');
const BIND = path.join(SHARED, 'scripts', 'prepare_libtv_prompt.mjs');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function project(t, example = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-cite-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = readJson(path.join(exampleRoot, example, 'bible.json'));
  const ep = readJson(path.join(exampleRoot, example, 'EP01.json'));
  copyExampleProductionDocuments(path.join(exampleRoot, example), dir, bible.project);
  const shot = (n) => ep.shots.find((s) => s.id.endsWith('-' + n));
  function build() {
    fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
    fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(ep));
    const r = spawnSync(process.execPath, [BUILD, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'),
      '--out', path.join(dir, 'out'), '--production-plan', path.join(dir, 'plan.json')], { encoding: 'utf8' });
    const text = r.stdout + r.stderr;
    return { status: r.status, text, checks: r.stdout.split('\n檢查：')[1] || '',
      plan: () => readJson(path.join(dir, 'plan.json')), md: () => fs.readFileSync(path.join(dir, 'out', 'EP01-storyboard.md'), 'utf8') };
  }
  function bind(target, nodes, lang) {
    const plan = path.join(dir, 'plan.json'), file = path.join(dir, 'bindings.json');
    fs.writeFileSync(file, JSON.stringify({ nodes }));
    const r = spawnSync(process.execPath, [BIND, plan, target, file, ...(lang ? ['--lang', lang] : [])], { encoding: 'utf8' });
    return { status: r.status, out: r.status === 0 ? JSON.parse(r.stdout) : null, err: r.stderr };
  }
  return { dir, bible, ep, shot, build, bind };
}
const taskOf = (plan, id) => plan.tasks.find((x) => x.id === id);
// 每個輸入任務各給一個假節點 ID
const fakeNodes = (plan) => Object.fromEntries([...new Set(plan.tasks.flatMap((x) => x.inputs.map((i) => i.taskId)))]
  .map((id, i) => [id, 'node-' + (i + 1)]));

test('逐鏡影片素材清單列出輸入順序、圖號、資產名稱和用途', (t) => {
  const { bible, shot, build } = project(t);
  Object.assign(bible.project, { video_ref_mode: '混合', video_ref_syntax: '@图片{n}', ref_max: 10 });
  const a = shot('002'), b = shot('003');
  a.video_inputs = { mode: 'first_frame', first: { use: '起始構圖' }, references: [{ asset: 'C01 頭像', use: '眼型與髮型', ignore: '正面姿勢' }] };
  b.video_inputs = { mode: 'reference', references: [{ asset: 'C01-a 設定圖', use: '造型' }, { asset: a.id + ' 的首幀圖', use: '構圖' }] };
  const r = build();
  assert.equal(r.status, 0, r.text);
  assert.doesNotMatch(r.checks, /只給會指稱參考圖/, '有加掛的影片參考時 video_ref_mode 有用到');
  const plan = r.plan();
  const i2v = taskOf(plan, a.id + ':video').prompts.zh;
  assert.match(i2v, /1\. 首幀（EP01-002 的首幀圖）控制起始構圖\n2\. @图片1（C01 頭像）只用於眼型與髮型，忽略正面姿勢/);
  assert.doesNotMatch(i2v.split('\n\n')[1], /C01 頭像|@图片1/);
  const ref = taskOf(plan, b.id + ':video').prompts.zh;
  // 加掛的是這一鏡角色的設定圖：人物描述也標同一個圖號
  assert.match(ref, /（參照@图片1）/);
  assert.match(ref, /1\. @图片1（C01-a 設定圖）只用於造型\n2\. @图片2（EP01-002 的首幀圖）只用於構圖/);
  assert.doesNotMatch(ref.split('\n\n')[1], /設定圖只用於|首幀圖只用於|EP01-\d{3}/);
  assert.match(r.md(), /@图片1＝C01 頭像 · 眼型與髮型/);
});

test('文字模式改用 name 指稱加掛的圖；name 要是文字', (t) => {
  const { bible, shot, build } = project(t);
  bible.project.video_ref_mode = '文字';
  shot('002').video_inputs = { mode: 'first_frame', first: { use: '起始構圖' },
    references: [{ asset: 'C01 頭像', name: '黑髮女子的正面頭像', use: '眼型與髮型' }] };
  const r = build();
  assert.equal(r.status, 0, r.text);
  assert.doesNotMatch(r.checks, /沒填 name/);
  const v = taskOf(r.plan(), 'EP01-002:video');
  assert.match(v.prompts.zh, /2\. C01 頭像，黑髮女子的正面頭像只用於眼型與髮型/);
  assert.equal(r.plan().referenceTemplates['EP01-002:video'], undefined, '文字模式沒有圖號，不出模板');
  shot('002').video_inputs.references[0].name = '';
  assert.match(build().checks, /name 選填，要填就寫文字/);
});

test('製作清單為每個掛圖任務列出圖號對照與 {{ref:N}} 模板，且每張都被指到；任務本身不變', (t) => {
  const { build } = project(t, 'en-action');
  const r = build();
  assert.equal(r.status, 0, r.text);
  const plan = r.plan(), templates = plan.referenceTemplates;
  const stages = new Set(Object.keys(templates).map((id) => taskOf(plan, id).stage));
  for (const stage of ['first_frame', 'last_frame', 'asset', 'setup', 'video']) assert.ok(stages.has(stage), stage);
  for (const [id, entry] of Object.entries(templates)) {
    const task = taskOf(plan, id);
    const numbered = task.inputs.filter((i) => task.kind.startsWith('image') || i.role === 'reference').map((i) => i.taskId);
    assert.deepEqual(entry.inputs, numbered, id);
    for (const l of plan.languages) {
      const cited = new Set([...entry.prompts[l].matchAll(/\{\{ref:(\d+)\}\}/g)].map((m) => Number(m[1])));
      assert.deepEqual([...cited].sort((x, y) => x - y), numbered.map((_, i) => i + 1), id + ' ' + l);
    }
  }
  // 執行器以整個任務判斷配方是否改變：逐鏡任務不加欄位，舊成品才不會失效
  for (const task of plan.tasks) {
    if (!task.mergeId) assert.equal(task.referenceTemplates, undefined, task.id);
    for (const i of task.inputs) assert.equal(i.ref, undefined, task.id);
  }
  // 尾幀即使沒有狀態圖，底圖也標成圖1；資產改圖與機位背景圖標出來源圖
  const tail = Object.keys(templates).find((id) => id.endsWith(':tail'));
  assert.match(taskOf(plan, tail).prompts.en, /^Edit image 1 \(the first-frame image of this shot\)/);
  const plate = Object.keys(templates).find((id) => id.includes('場景九宮格'));
  assert.match(taskOf(plan, plate).prompts.en, /^Use the approved image 1 \(S\d+ scene master\)/);
});

test('頭像與表情組圖的第一造型可從資產表一路離線綁定，文字模式不加圖號', (t) => {
  const { bible, build, bind } = project(t);
  Object.assign(bible.project,{ref_mode:'混合',ref_syntax:'@參考{n}',ref_max:10});
  const actor=bible.characters.find(c=>c.id==='C01');
  actor.marks='下巴小痣，指节粗，脚踝有疤，身板瘦';
  const r=build();
  assert.equal(r.status,0,r.text);
  const p=r.plan(),nodes=fakeNodes(p);
  const ids=['asset:C01 頭像','asset:C01 表情組圖'];
  for (const t of p.tasks.filter(x=>['image','image_edit'].includes(x.kind)&&x.inputs.length))
    assert.deepEqual(p.referenceTemplates[t.id]?.inputs,t.inputs.map(x=>x.taskId),t.id);
  for(const id of ids){
    const source='asset:C01-a 設定圖';
    assert.deepEqual(p.referenceTemplates[id]?.inputs,[source],id);
    assert.match(taskOf(p,id).prompts.zh,/@參考1/);
    assert.match(taskOf(p,id).prompts.zh,/下巴小痣/);
    assert.doesNotMatch(taskOf(p,id).prompts.zh,/指节粗|脚踝|身板瘦/);
    const out=bind(id,nodes,'zh');
    assert.equal(out.status,0,out.err);
    assert.deepEqual(out.out.referenceImageNodes,[nodes[source]]);
    assert.ok(out.out.prompt.includes('{{Node '+nodes[source]+'}}'));
    assert.doesNotMatch(out.out.prompt,/參考1|\{\{ref:/);
  }
  bible.project.ref_mode='文字';
  const text=build();assert.equal(text.status,0,text.text);
  for(const id of ids){
    assert.equal(text.plan().referenceTemplates?.[id],undefined);
    assert.doesNotMatch(taskOf(text.plan(),id).prompts.zh,/@參考1|undefined/);
  }
});

test('文字模式的資產改圖不標圖號', (t) => {
  const { bible, build } = project(t, 'live-action');
  bible.project.ref_mode = '文字';
  const r = build();
  assert.equal(r.status, 0, r.text);
  const plan = r.plan();
  const variant = plan.tasks.find((x) => x.stage === 'asset' && x.kind === 'image_edit' && /設定圖/.test(x.id));
  assert.match(variant.prompts.zh, /^以 C01-a 的定妝照為底圖做圖像編輯/);
  assert.equal(plan.referenceTemplates?.[variant.id], undefined);
});

test('prepare_libtv_prompt 把圖號換成畫布節點，影片首尾幀另列；缺綁定、重複節點、漏引用都拒絕', (t) => {
  const { bible, shot, build, bind, dir } = project(t);
  Object.assign(bible.project, { video_ref_syntax: '@图片{n}', ref_max: 10 });
  shot('002').video_inputs = { mode: 'first_frame', first: { use: '起始構圖' }, references: [{ asset: 'C01 頭像', use: '眼型與髮型' }] };
  const r = build();
  assert.equal(r.status, 0, r.text);
  const plan = r.plan(), nodes = fakeNodes(plan);

  const video = bind('EP01-002:video', nodes);
  assert.equal(video.status, 0, video.err);
  assert.deepEqual(video.out.referenceImageNodes, [nodes['asset:C01 頭像']]);
  assert.deepEqual(video.out.frameNodes, { first_frame: nodes['EP01-002:first'] });
  assert.match(video.out.prompt, new RegExp('\\{\\{Node ' + nodes['asset:C01 頭像'] + '\\}\\}（C01 頭像）只用於眼型與髮型'));
  assert.doesNotMatch(video.out.prompt, /@图片|\{\{ref:/);

  const first = bind('EP01-003:first', nodes);
  assert.equal(first.status, 0, first.err);
  const expected = plan.referenceTemplates['EP01-003:first'].inputs.map((id) => nodes[id]);
  assert.deepEqual(first.out.referenceImageNodes, expected);
  for (const node of expected) assert.ok(first.out.prompt.includes('{{Node ' + node + '}}'), node);
  assert.equal(first.out.frameNodes, undefined);

  // 圖生影片只有首尾幀、沒有編號素材時，直接用清單的提示詞
  const plain = bind('EP01-004:video', nodes);
  assert.equal(plain.status, 0, plain.err);
  assert.equal(plain.out.prompt, taskOf(plan, 'EP01-004:video').prompts.zh);

  const missing = { ...nodes };
  delete missing['asset:C01 頭像'];
  assert.match(bind('EP01-002:video', missing).err, /缺少節點綁定：asset:C01 頭像/);
  assert.match(bind('EP01-002:video', { ...nodes, 'asset:C01 頭像': nodes['EP01-002:first'] }).err, /相同節點/);
  assert.match(bind('EP01-002:video', { ...nodes, 'asset:C01 頭像': 'has space' }).err, /畫布讀回的素材節點 ID/);
  assert.match(bind('no-such-task', nodes).err, /找不到任務/);

  // 模板被改壞：漏掉一張、越界、手填節點
  const planFile = path.join(dir, 'plan.json');
  const tamper = (edit) => {
    const p = readJson(planFile);
    edit(p.referenceTemplates['EP01-003:first'].prompts);
    fs.writeFileSync(planFile, JSON.stringify(p));
  };
  const original = fs.readFileSync(planFile, 'utf8');
  tamper((p) => { p.zh = p.zh.replaceAll('{{ref:2}}', ''); });
  assert.match(bind('EP01-003:first', nodes).err, /沒有指到這些素材/);
  fs.writeFileSync(planFile, original);
  tamper((p) => { p.zh += '{{ref:99}}'; });
  assert.match(bind('EP01-003:first', nodes).err, /越界：99/);
  fs.writeFileSync(planFile, original);
  tamper((p) => { p.zh += '{{Node x}}'; });
  assert.match(bind('EP01-003:first', nodes).err, /未經綁定的 Node/);
});

test('逐鏡保留跨類別的參考位置，同時分開影片、圖片與聲音節點', t => {
  const {bible,shot,build,bind}=project(t);
  bible.project.video_ref_mode='混合';
  shot('002').video_inputs={mode:'reference',references:[
    {file:'refs/walk.mp4',use:'步伐'},
    {asset:'C01 頭像',use:'臉型'},
    {file:'voice/c01.wav',use:'音色'}
  ]};
  const r=build();
  assert.equal(r.status,0,r.text);
  const result=bind('EP01-002:video',fakeNodes(r.plan()));
  assert.equal(result.status,0,result.err);
  const {inputs,referenceImageNodes,referenceVideoNodes,referenceAudioNodes,prompt}=result.out;
  assert.deepEqual(inputs.map(v=>v.ref),[1,2,3]);
  assert.deepEqual(referenceVideoNodes,[inputs[0].node]);
  assert.deepEqual(referenceImageNodes,[inputs[1].node]);
  assert.deepEqual(referenceAudioNodes,[inputs[2].node]);
  assert.ok(prompt.includes(`{{Node ${inputs[2].node}}}（c01.wav）只用於音色`));
});

test('創作鎖定檢查真正的英文逐鏡及合併詞，不以審稿備註替代，也不覆寫合格稿', t => {
  const {ep,build}=project(t,'en-action');
  const point={shot:'EP01-002',prompt:'settling into ripples',why:'hold until the last ring'};
  ep.review_points=[point];
  const good=build();
  assert.equal(good.status,0,good.text);
  const before=good.md();
  const plan=good.plan();
  assert.ok(!taskOf(plan,'G01:merged-video').prompts.en.includes(point.why));
  point.prompt='heavier footsteps approaching';
  const bad=build();
  assert.equal(bad.status,1);
  assert.match(bad.text,/G01:merged-video.*heavier footsteps approaching/);
  assert.equal(bad.md(),before);
  delete ep.merges;
  const single=build();
  assert.equal(single.status,1);
  assert.match(single.text,/EP01-002:video.*heavier footsteps approaching/);
});

test('prepare_libtv_prompt 拒絕文字模式的掛圖任務，接受合併組號', (t) => {
  const text = project(t);
  text.bible.project.ref_mode = '文字';
  const r = text.build();
  assert.equal(r.status, 0, r.text);
  assert.match(text.bind('EP01-003:first', fakeNodes(r.plan())).err, /沒有圖號.*改成「混合」或「參考圖」/);

  const merged = project(t, 'en-action');
  const m = merged.build();
  assert.equal(m.status, 0, m.text);
  const group = merged.bind('G01', fakeNodes(m.plan()), 'en');
  assert.equal(group.status, 0, group.err);
  assert.equal(group.out.taskId, 'G01:merged-video');
  assert.equal(group.out.referenceImageNodes.length, 3);
});
