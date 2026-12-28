import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyExampleProductionDocuments } from './helpers/example-production-documents.mjs';

const script = fileURLToPath(new URL('../plugin/shared/scripts/prepare_libtv_merge.mjs', import.meta.url));
const example = fileURLToPath(new URL('../examples/novel-to-storyboard/en-action/', import.meta.url));
const inputs = ['wide', 'shoe', 'stop'].map(taskId => ({ taskId, role: 'reference' }));
function fixture() {
  const group = { id: 'G01', video: 'G01:merged-video', duration: 3.9 };
  const task = { id: group.video, duration: 4, inputs: structuredClone(inputs), nativeAudio: true,
    referenceTemplates: { zh: '全景 {{ref:1}}，硬切 {{ref:2}}，收在 {{ref:3}}。', en: 'Wide {{ref:1}}, cut {{ref:2}}, stop {{ref:3}}.' } };
  const plan = { episode: 'EP01', languages: ['zh', 'en'], aspect: '16:9', merges: [group], tasks: [task] };
  const controls = { duration: { type: 'number', minimum: 4, maximum: 30 }, ratio: { enum: ['16:9'] },
    enableSound: { enum: ['on', 'off'] } };
  const bindings = { projectId: 'test-project', idempotencyKey: 'one-take', nodes: { stop: 'i-c', wide: 'i-a', shoe: 'i-b' },
    inputContract: { model: 'fixture-model', modality: 'video', parameterSchemas: { reference: { properties: controls } } } };
  return { plan, task, bindings, controls };
}
function run(t, edit = () => {}, args = []) {
  const data = fixture();
  edit(data);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libtv-refs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['plan', 'bindings']) fs.writeFileSync(path.join(dir, name), JSON.stringify(data[name]));
  return spawnSync(process.execPath, [script, 'plan', 'G01', 'bindings', ...args], { cwd: dir, encoding: 'utf8' });
}
test('LibTV request uses the verified reference order and generation slot, and only prepares the node', t => {
  const result = run(t);
  assert.equal(result.status, 0, result.stderr);
  const request = JSON.parse(result.stdout);
  assert.deepEqual(request, { projectId: 'test-project', idempotencyKey: 'one-take', name: 'EP01 G01', model: 'fixture-model',
    intent: 'reference', referenceImageNodes: ['i-a', 'i-b', 'i-c'], prompt: '全景 {{Node i-a}}，硬切 {{Node i-b}}，收在 {{Node i-c}}。',
    params: { duration: 4, ratio: '16:9', enableSound: 'on' }, run: false });
  const quiet = run(t, ({ task }) => { task.nativeAudio = false; }, ['--lang', 'en']);
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.match(JSON.parse(quiet.stdout).prompt, /^Wide /);
  assert.equal(JSON.parse(quiet.stdout).params.enableSound, 'off');
  const negative = run(t, ({ task, controls }) => {
    task.negativePrompts = { zh: '殘影' };
    controls.negative_prompt = { type: 'string' };
    delete controls.enableSound;
  });
  assert.equal(negative.status, 0, negative.stderr);
  assert.deepEqual(JSON.parse(negative.stdout).params, { duration: 4, ratio: '16:9', negative_prompt: '殘影' });
});
test('同段混合參考按類別送件，正文重用不重掛，通用節點與合併請求同序', t => {
  const result = run(t, ({task,bindings,controls}) => {
    controls.referenceVideoNodes = { type: 'array', items: { type: 'string' }, maxItems: 2 };
    bindings.verifiedReferenceLimits = { model: 'fixture-model', source: '測試帳戶的全能參考規格', referenceAudioNodes: 1 };
    task.inputs[0].media='video';
    task.inputs[2].media='audio';
    task.inputs.push({ taskId:'turn', role:'reference', media:'video' });
    bindings.nodes.turn='v-d';
    task.referenceTemplates.zh='動勢 {{ref:1}}，構圖 {{ref:2}}，音色 {{ref:3}}，轉身 {{ref:4}}。回到 {{ref:2}}。';
  });
  assert.equal(result.status,0,result.stderr);
  const request=JSON.parse(result.stdout);
  assert.deepEqual(request.referenceVideoNodes,['i-a','v-d']);
  assert.deepEqual(request.referenceImageNodes,['i-b']);
  assert.deepEqual(request.referenceAudioNodes,['i-c']);
  assert.equal(request.prompt,'動勢 {{Node i-a}}，構圖 {{Node i-b}}，音色 {{Node i-c}}，轉身 {{Node v-d}}。回到 {{Node i-b}}。');
  assert.equal(request.run, false);
  assert.ok(!('verifiedReferenceLimits' in request));
});

const invalid = [
  [({ plan }) => { plan.merges = []; }, /找不到合併段/],
  [({ task }) => { task.inputs[0].role = 'first_frame'; }, /reference/],
  [({ bindings }) => { delete bindings.inputContract.parameterSchemas.reference; }, /inputContract/],
  [({ bindings }) => { bindings.inputContract.modality = 'image'; }, /inputContract/],
  [({ bindings }) => { delete bindings.inputContract.model; }, /model/],
  [({ bindings }) => { delete bindings.projectId; }, /projectId/],
  [({ bindings }) => { delete bindings.idempotencyKey; }, /idempotencyKey/],
  [({ task }) => { delete task.referenceTemplates.zh; }, /語言/],
  [({ bindings }) => { delete bindings.nodes.stop; }, /stop/],
  [({ bindings }) => { bindings.nodes.stop = 'i-b'; }, /相同節點/],
  [({ bindings }) => { bindings.nodes.stop = 'i-b}}'; }, /節點 ID/],
  [({ task }) => { task.referenceTemplates.zh += '{{Node i-extra}}'; }, /未經綁定/],
  [({ task }) => { task.inputs[1].media = 'unknown'; }, /參考素材類型/],
  [({ controls }) => { controls.referenceImageNodes = false; }, /不接受 referenceImageNodes/],
  [({ controls }) => { controls.referenceImageNodes = { type: 'array', maxItems: 2 }; }, /referenceImageNodes.*maxItems=2/],
  [({ controls }) => { controls.referenceImageNodes = { minItems: 4 }; }, /referenceImageNodes.*minItems=4/],
  [({ bindings }) => { bindings.inputContract.parameterSchemas.reference.required = ['referenceAudioNodes']; }, /要求提供 referenceAudioNodes/],
  [({ task }) => { task.inputs[1].media = 'video'; }, /尚未確認.*referenceVideoNodes/],
  [({ task }) => { task.inputs[1].media = 'audio'; }, /尚未確認.*referenceAudioNodes/],
  [({ task, controls }) => {
    task.inputs[1].media = 'audio';
    controls.referenceAudioNodes = { type: 'string' };
  }, /不接受 referenceAudioNodes/],
  [({ task, controls }) => {
    task.inputs[1].media = 'video';
    controls.referenceVideoNodes = {};
  }, /不接受 referenceVideoNodes/],
  [({ task, bindings }) => {
    task.inputs[1].media = 'audio';
    bindings.verifiedReferenceLimits = { model: 'another-model', source: '不同模型', referenceAudioNodes: 1 };
  }, /尚未確認.*referenceAudioNodes/],
  [({ task, bindings }) => {
    task.inputs[1].media = 'video';
    bindings.verifiedReferenceLimits = { model: 'fixture-model', source: ' ', referenceVideoNodes: 1 };
  }, /尚未確認.*referenceVideoNodes/],
  [({ task, bindings }) => {
    task.inputs[1].media = 'audio';
    bindings.verifiedReferenceLimits = { model: 'fixture-model', source: '測試帳戶', referenceAudioNodes: 0 };
  }, /referenceAudioNodes.*核實上限 0/],
  [({ plan, task }) => { plan.referenceTemplates = { [task.id]: { inputs: ['stop','shoe','wide'], prompts: task.referenceTemplates } }; }, /素材順序/],
  [({ task }) => { task.referenceTemplates.zh += '{{ref:5}}'; }, /越界/],
  [({ task }) => { task.referenceTemplates.zh = '{{ref:1}} {{ref:2}}'; }, /掛圖數量/],
  [({ task }) => { task.referenceTemplates.zh += '{{ref:unknown}}'; }, /標記不符/],
  [({ task }) => { task.duration = 3.9; }, /duration/],
  [({ task }) => { task.duration = 31; }, /duration/],
  [({ task, controls }) => { task.duration = 4.5; controls.duration.type = 'integer'; }, /duration/],
  [({ controls }) => { controls.duration = { enum: [5, 8] }; }, /duration/],
  [({ plan }) => { plan.aspect = '3:2'; }, /ratio/],
  [({ task }) => { task.duration = 0; }, /生成秒數/],
  [({ task }) => { task.duration = '4'; }, /生成秒數/],
  [({ task }) => { task.negativePrompts = { zh: '殘影' }; }, /負面詞/],
];
test('Invalid plans, model constraints and reference bindings never produce a partially bound request', t => {
  for (const [edit, expected] of invalid) {
    const result = run(t, edit);
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, expected);
  }
  assert.match(run(t, () => {}, ['--lang', 'de']).stderr, /用法/);
});

function buildAction(t, edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libtv-example-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const read = file => JSON.parse(fs.readFileSync(path.join(example, file), 'utf8'));
  const bible = read('bible.json'), episode = read('EP01.json');
  edit?.(bible, episode);
  copyExampleProductionDocuments(example, dir, bible.project);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(episode));
  const build = spawnSync(process.execPath, [path.join(path.dirname(script), 'build_storyboard.mjs'),
    'bible.json', 'EP01.json', '--production-plan', 'plan.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stdout + build.stderr);
  return JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
}

test('en-action compiles a production request with shot-specific compositions in both the provider edges and prompt', t => {
  const plan = buildAction(t);
  const group = plan.merges.find(g => g.id === 'G01');
  const task = plan.tasks.find(v => v.id === group.video);
  const result = run(t, data => {
    data.plan = plan;
    // Opaque fixture image IDs deliberately differ from both shot IDs and reference indices.
    data.bindings.nodes = { 'EP01-003:tail': 'i-final-position', 'EP01-002:first': 'i-low-angle', 'EP01-003:first': 'i-chase' };
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.deepEqual(payload.referenceImageNodes, ['i-low-angle', 'i-chase', 'i-final-position']);
  assert.doesNotMatch(payload.prompt, /\bwith\s*\.|single continuous shot|no scene cuts/i);
  assert.doesNotMatch(payload.prompt, /round face|large dark eyes/i);
  assert.deepEqual([...payload.prompt.matchAll(/\{\{Node ([^}]+)\}\}/g)].map(m => m[1]), payload.referenceImageNodes);
  assert.match(payload.prompt, /^Media references[^\n]*\n1\. Use \{\{Node i-low-angle\}\} \(EP01-002 first frame/);
  assert.match(payload.prompt, /\n2\. Use \{\{Node i-chase\}\} \(EP01-003 first frame/);
  assert.match(payload.prompt, /\n3\. Use \{\{Node i-final-position\}\} \(EP01-003 planned end frame/);
  assert.match(task.prompts.en, /^Media references[^\n]*\n1\. Use EP01-002 first frame/);
  assert.equal(payload.params.duration, 4);
  assert.equal(group.duration, 3.5);
  for (const { id, start, end } of group.shots) {
    assert.ok(payload.prompt.includes(id) && payload.prompt.includes(start + '–' + end), id);
    assert.ok(plan.tasks.some(v => v.id === id + ':video'), 'missing individual fallback ' + id);
  }
  assert.deepEqual(task.inputs.map(r => r.role), ['reference', 'reference', 'reference']);
});

test('夜市 G01 從混合素材建到待送請求：回引機位不重掛，禁用影音時不輸出請求', t => {
  const plan = buildAction(t, (bible, episode) => {
    bible.project.video_tool = 'fixture-model';
    bible.scenes[0].grid_views = ['lane entrance', 'side of cart', 'under cart', 'end wall', 'awning',
      'lamp', 'puddle', 'cart wheel', 'high angle'];
    episode.setups.forEach((setup, i) => { setup.grid_cell = i + 1; });
    const refs = episode.merges[0].references;
    refs.splice(1, 0, { file: 'splash.mp4', use: 'the timing of the splash', ignore: 'the street in the clip' });
    refs.splice(3, 0, { file: 'rain.wav', use: 'the sound of rain on canvas' },
      { file: 'stride.mov', use: 'the pace of the runner' });
  });
  const task = plan.tasks.find(item => item.id === 'G01:merged-video');
  const nodes = {
    'external:file:stride.mov': 'v-run', 'EP01-003:tail': 'i-end', 'external:file:rain.wav': 'a-rain',
    'EP01-002:first': 'i-shoe', 'external:file:splash.mp4': 'v-water', 'EP01-003:first': 'i-chase',
    'asset:S01-A 機位背景圖': 'i-lane',
  };
  assert.deepEqual(task.inputs.map(input => [nodes[input.taskId], input.media || 'image']), [
    ['i-shoe', 'image'], ['v-water', 'video'], ['i-chase', 'image'], ['a-rain', 'audio'],
    ['v-run', 'video'], ['i-end', 'image'], ['i-lane', 'image'],
  ]);
  const prepare = change => run(t, data => {
    data.plan = plan;
    data.bindings.nodes = nodes;
    Object.assign(data.controls, {
      referenceImageNodes: { type: 'array', maxItems: 4 },
      referenceVideoNodes: { type: 'array', maxItems: 2 },
      referenceAudioNodes: { type: 'array', maxItems: 1 },
    });
    change?.(data);
  });
  const result = prepare();
  assert.equal(result.status, 0, result.stderr);
  const request = JSON.parse(result.stdout);
  assert.equal(request.run, false);
  assert.deepEqual(request.referenceImageNodes, ['i-shoe', 'i-chase', 'i-end', 'i-lane']);
  assert.deepEqual(request.referenceVideoNodes, ['v-water', 'v-run']);
  assert.deepEqual(request.referenceAudioNodes, ['a-rain']);
  assert.deepEqual([...request.prompt.matchAll(/\{\{Node ([^}]+)\}\}/g)].map(m => m[1]),
    ['i-shoe', 'v-water', 'i-chase', 'a-rain', 'v-run', 'i-end', 'i-lane', 'i-lane']);
  assert.match(request.prompt, /2\. Use \{\{Node v-water\}\} \(splash\.mp4\) for the timing of the splash only, ignoring the street in the clip/);
  assert.match(request.prompt, /4\. Use \{\{Node a-rain\}\} \(rain\.wav\) for the sound of rain on canvas only/);
  assert.match(request.prompt, /5\. Use \{\{Node v-run\}\} \(stride\.mov\) for the pace of the runner only/);
  assert.match(request.prompt, /EP01-003[^\n]*Use \{\{Node i-lane\}\} for this shot’s background/);
  for (const [change, expected] of [
    [({ controls }) => { controls.referenceVideoNodes.maxItems = 1; }, /referenceVideoNodes.*maxItems=1/],
    [({ controls, bindings }) => {
      controls.referenceAudioNodes = false;
      bindings.verifiedReferenceLimits = { model: 'fixture-model', source: '較早的規格', referenceAudioNodes: 1 };
    }, /不接受 referenceAudioNodes/],
    [({ controls, bindings }) => {
      delete controls.referenceVideoNodes;
      bindings.inputContract.parameterSchemas.reference.additionalProperties = false;
      bindings.verifiedReferenceLimits = { model: 'fixture-model', source: '較早的規格', referenceVideoNodes: 2 };
    }, /不接受 referenceVideoNodes/],
  ]) {
    const denied = prepare(change);
    assert.equal(denied.status, 1);
    assert.equal(denied.stdout, '');
    assert.match(denied.stderr, expected);
  }
});

import * as planning from '../plugin/shared/scripts/prepare_libtv_prompt.mjs';

function comparisonFixture() {
  const properties={duration:{type:'integer',minimum:3,maximum:6},ratio:{enum:['16:9']},count:{enum:[1,2]},resolution:{enum:['480P','720P'],default:'720P'}};
  const contract={model:'demo',modality:'video',promptSchema:{maxLength:44},
    parameterSchemas:{reference:{properties},generate:{properties}},frameInputSchemas:{}};
  for (const intent of ['generate','interpolate']) {
    const fields={...structuredClone(properties),frameRatio:{enum:['adaptive']}};
    delete fields.ratio;
    contract.frameInputSchemas[intent]={required:['intent','startFrameNode',...(intent==='generate'?[]:['endFrameNode'])],
      properties:{intent:{const:intent},startFrameNode:{},...(intent==='generate'?{}:{endFrameNode:{}}),params:{properties:fields}}};
  }
  const input=(role,taskId)=>({role,taskId});
  const task=(id,inputs,duration=3)=>({id,kind:inputs.some(x=>x.role==='first_frame')?'video_i2v':'video_t2v',duration,inputs,prompts:{zh:'走路。'}});
  const plan={episode:'EP01',languages:['zh'],aspect:'16:9',shots:['a','b','c','d'].map(id=>({id,video:id})),
    merges:[{id:'G01',video:'g',shots:[{id:'a'},{id:'b'}],duration:6,generatedDuration:7}],
    tasks:[task('a',[input('reference','wall')]),task('b',[input('reference','wall')]),
      task('c',[input('first_frame','front'),input('last_frame','back')]),task('d',[]),
      task('g',[input('reference','wall')],7),{id:'wall',kind:'image',inputs:[]},
      {id:'front',kind:'image',inputs:[input('asset','wall')]},{id:'back',kind:'existing',inputs:[]},
      {id:'other',kind:'image',inputs:[]}],referenceTemplates:{}};
  for(const id of ['a','b','g']) plan.referenceTemplates[id]={inputs:['wall'],prompts:{zh:'跟著 {{ref:1}}。'}};
  return {plan,contract};
}

test('離線比對分開逐鏡與合併，計實際生成時長與共用上游，不算未用圖或未知價格',()=>{
  const {plan,contract}=comparisonFixture();
  const before=structuredClone(plan);
  const result=planning.comparePlans(plan,{models:[{inputContract:contract},{inputContract:{modality:'image'}}]});
  assert.deepEqual(plan,before);
  assert.equal(result.models.length,1);
  assert.equal(result.price,null);
  const {individual:i,merged:m}=result.models[0];
  assert.deepEqual([i.seconds,m.seconds,i.tasks.length,m.tasks.length,i.newImages,m.newImages],[12,13,4,3,2,2]);
  assert.deepEqual(i.tasks.map(x=>x.mode),['reference','reference','interpolate','text']);
  assert.equal(i.tasks[2].ratio,'adaptive');
  assert.equal(i.tasks[0].resolution,'720P');
  assert.ok(i.tasks[0].pending.some(s=>s.includes('referenceImageNodes')));
  assert.equal(i.blocked,0);
  assert.equal(m.blocked,1);
  assert.match(m.tasks[0].errors.join(),/duration/);
  assert.deepEqual(m.tasks.map(x=>x.id),['g','c','d']);
  assert.equal(result.run,false);
});

test('依實際模式檢查首幀、首尾幀、全參、尾幀孤立、重複、失去參數與數量',()=>{
  const {plan,contract}=comparisonFixture();
  const first=plan.tasks[2], [front,back]=first.inputs;
  const read=()=>planning.comparePlans(plan,contract).models[0].individual.tasks[2];
  first.inputs=[front];
  assert.equal(read().mode,'first_frame');
  assert.equal(read().errors.length,0);
  for(const invalid of [[back],[front,front],[front,{...back,taskId:front.taskId}],[front,{...back,media:'video'}],[front,plan.tasks[0].inputs[0]]]){
    first.inputs=invalid;
    assert.ok(read().errors.length);
  }
  first.inputs=[front,back];
  delete contract.frameInputSchemas.interpolate;
  assert.ok(read().errors.length);
  contract.parameterSchemas.reference.properties.referenceImageNodes={type:'array',maxItems:0};
  const {individual}=planning.comparePlans(plan,contract).models[0];
  assert.match(individual.tasks[0].errors.join(),/maxItems/);
  assert.throws(()=>planning.comparePlans({...plan,merges:[...plan.merges,...plan.merges]},contract),/重複/);
  assert.throws(()=>planning.comparePlans(plan,{}),/inputContract/);
});

test('有模型快照才按合約攔截首幀混參，節點長度按綁定後的 Unicode 字元計',()=>{
  const {plan,contract}=comparisonFixture(),bindings={inputContract:contract,nodes:{wall:'w'.repeat(70),front:'f',back:'b'}};
  assert.throws(()=>planning.prepare(plan,'a',bindings),/maxLength/);
  plan.tasks[0].inputs.push({taskId:'front',role:'first_frame'});
  bindings.nodes.wall='w';
  assert.throws(()=>planning.prepare(plan,'a',bindings),/混用/);
  plan.tasks[3].prompts.zh='🌙'.repeat(44);
  assert.equal(planning.prepare(plan,'d',bindings).prompt.length,88);
  plan.tasks[3].prompts.zh+='。';
  assert.throws(()=>planning.prepare(plan,'d',bindings),/maxLength/);
});

test('合併組也在節點展開後查 maxLength，不以短模板替代', t=>{
  const result=run(t,({bindings})=>{
    bindings.inputContract.promptSchema={maxLength:50};
    bindings.nodes.shoe='i-'+ 's'.repeat(50);
  });
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/maxLength/);
});

test('同一模型的局部補救只代換完全可行且確實需要的合併段，保留前後單鏡',()=>{
  const {plan,contract}=comparisonFixture();
  const read=()=>planning.comparePlans(plan,contract).models[0];
  const p=contract.parameterSchemas.reference.properties;
  p.duration.maximum=10;
  assert.equal(read().fallback,undefined);
  p.duration.minimum=4;
  const result=read();
  assert.deepEqual(result.fallback.tasks.map(x=>x.id),['g','c','d']);
  assert.equal(result.fallback.seconds,13);
  assert.deepEqual(result.fallback.replaced,['G01']);
  assert.equal(result.fallback.blocked,1);
  assert.ok(result.fallback.tasks[2].errors.some(s=>s.includes('duration')));
  p.duration.maximum=6;
  assert.equal(read().fallback,undefined);
});

test('單人估算分清靜幀後製、片段回用和生成，組內裁點回用不重算來源',()=>{
  const {plan,contract}=comparisonFixture();
  plan.tasks[0].inputs[0].taskId='other';
  plan.referenceTemplates.a.inputs=['other'];
  plan.shots.push({id:'hold',video:'still'},{id:'replay',video:'repeat'});
  plan.tasks.push({id:'still',kind:'still_post',duration:4,inputs:[{role:'first_frame',taskId:'plate'}]},
    {id:'plate',kind:'image',inputs:[]},
    {id:'repeat',kind:'still_post',duration:2,inputs:[{role:'source',taskId:'a'}]});
  contract.parameterSchemas.reference.properties.duration.maximum=8;
  const {individual,merged,suggestion}=planning.comparePlans(plan,contract).models[0];
  assert.deepEqual(individual.post,['still','repeat']);
  assert.deepEqual([individual.seconds,merged.seconds,individual.newImages,merged.newImages],[12,13,4,3]);
  assert.deepEqual(suggestion.groups,['G01']);
  assert.deepEqual(suggestion.singles,['c','d']);
  assert.deepEqual(suggestion.post,['still','repeat']);
  assert.equal(suggestion.maxRetrySeconds,7);
  assert.equal(suggestion.seconds,13);
  assert.equal(suggestion.videos,3);
  assert.equal(suggestion.newImages,3);
  assert.ok(suggestion.pending.length);
});
test('單人估算只在採用組可行時沿用，不讓失去上游、個別驗收與過長合併段混進建議',()=>{
  const {plan,contract}=comparisonFixture();
  const report=()=>planning.comparePlans(plan,contract).models[0];
  assert.deepEqual(report().suggestion.singles,['a','b','c','d']);
  contract.parameterSchemas.reference.properties.duration.maximum=10;
  const g=plan.tasks.find(x=>x.id==='g');
  g.inputs=[{role:'reference',taskId:'vanished'}];
  plan.referenceTemplates.g.inputs=['vanished'];
  assert.deepEqual(report().merged.missing,['vanished']);
  assert.deepEqual(report().suggestion.groups,[]);
  plan.tasks[0].duration=1;
  assert.equal(report().fallback,undefined);
  assert.equal(report().suggestion,null);
  g.inputs[0].taskId=plan.referenceTemplates.g.inputs[0]='wall';
  plan.shots[1].takeReview={events:[]};
  assert.equal(report().suggestion,null);
  assert.match(report().merged.tasks[0].errors.join(),/逐鏡/);
  delete plan.shots[1].takeReview;
  assert.deepEqual(report().suggestion.groups,['G01']);
  plan.shots[1].keyframeReview={};
  plan.shots[1].firstFrame='fromA';
  plan.tasks.push({id:'fromA',kind:'extract_last_frame',inputs:[{role:'source',taskId:'a'}]});
  assert.equal(report().suggestion,null);
});
test('綁定與選路同守逐鏡驗收，其他合併段和單鏡仍可用',()=>{
  const {plan}=comparisonFixture();
  const bindings={nodes:{wall:'w'}};
  plan.merges.push({id:'G02',video:'h',shots:[{id:'c'},{id:'d'}]});
  plan.tasks.push({...structuredClone(plan.tasks[4]),id:'h'});
  plan.referenceTemplates.h=structuredClone(plan.referenceTemplates.g);
  plan.shots[1].takeReview={events:[]};
  for(const id of ['G01','g']) assert.throws(()=>planning.prepare(plan,id,bindings),/逐鏡/);
  assert.doesNotThrow(()=>planning.prepare(plan,'G02',bindings));
  assert.doesNotThrow(()=>planning.prepare(plan,'a',bindings));
  delete plan.shots[1].takeReview;
  plan.shots[1].keyframeReview={};
  plan.shots[1].firstFrame='fromA';
  plan.tasks.push({id:'fromA',kind:'extract_last_frame',inputs:[{role:'source',taskId:'a'}]});
  const original=structuredClone(plan);
  assert.throws(()=>planning.prepare(plan,'G01',bindings),/逐鏡/);
  assert.doesNotThrow(()=>planning.prepare(plan,'G02',bindings));
  assert.deepEqual(plan,original);
});
test('合併專用入口不為逐鏡驗收組建立請求',t=>{
  const result=run(t,({plan})=>{
    plan.shots=[{id:'a'},{id:'b',takeReview:{events:[]}}];
    plan.merges[0].shots=[{id:'a'},{id:'b'}];
  });
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/逐鏡/);
  assert.equal(result.stdout,'');
});
test('單人估算保留有效組並拆回另一組，空鏡號、缺任務和相依成環不得少算',()=>{
  const {plan,contract}=comparisonFixture();
  contract.parameterSchemas.reference.properties.duration.maximum=8;
  plan.merges.push({id:'G02',video:'h',shots:[{id:'c'},{id:'d'}]});
  plan.tasks.push({...structuredClone(plan.tasks[4]),id:'h',duration:10});
  plan.referenceTemplates.h=structuredClone(plan.referenceTemplates.g);
  const result=()=>planning.comparePlans(plan,contract).models[0];
  assert.deepEqual(result().suggestion.groups,['G01']);
  assert.deepEqual(result().suggestion.singles,['c','d']);
  plan.shots[2].video=null;
  assert.throws(result,/任務/);
  plan.shots[2].video='c';
  plan.tasks.find(t=>t.id==='front').inputs.push({role:'source',taskId:'front'});
  assert.throws(result,/成環/);
  plan.tasks.find(t=>t.id==='front').inputs.pop();
  plan.shots[2].id='';
  assert.throws(result,/鏡號/);
});

function sheetFixture(){
  const {plan,contract}=comparisonFixture();
  plan.models={video_tool:'Demo Video',image_tool:'Sketch'};
  plan.schemaVersion=1;
  for(const shot of plan.shots) shot.duration=3;
  for(const t of plan.tasks) if(['image','video_t2v','video_i2v'].includes(t.kind)) t.prompts={zh:'指定詞 '+t.id+'。'};
  contract.parameterSchemas.reference.properties.negative_prompt={type:'string'};
  plan.tasks[4].negativePrompts={zh:'不要字。'};
  plan.merges[0].shots.forEach((q,i)=>Object.assign(q,{start:i*3,end:i*3+3}));
  contract.parameterSchemas.reference.properties.duration.maximum=8;
  const snapshots={models:[{modelName:'Other',inputContract:{...contract,model:'other'}},{modelName:'Demo Video',inputContract:contract}]};
  return {plan,contract,snapshots};
}
function sheetCommand(t,fixture,extra=[],lang='zh',setup){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'storyboard-sheet-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const save=(file,value)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(value));
  save('plan.json',fixture.plan); save('models.json',fixture.snapshots);
  const entry=path.join(path.dirname(script),'export_storyboard_final.mjs');
  setup?.(dir);
  const r=spawnSync(process.execPath,[entry,'plan.json','--libtv','models.json','--lang',lang,...extra],{cwd:dir,encoding:'utf8'});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'plan.json'))),fixture.plan);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'models.json'))),fixture.snapshots);
  return r;
}
test('採用稿核對後製原文，合併與逐鏡都只認本鏡交付欄',t=>{
  const fixture=sheetFixture(),{plan}=fixture;
  const row={id:'mark',shot:'a',post_anchor:'投影淡入',status:'review'};
  plan.filmReview={rows:[row]};
  plan.shots[1].post='投影淡入';
  for(const args of [[],['--no-merges']]){
    const bad=sheetCommand(t,fixture,args);
    assert.notEqual(bad.status,0);
    assert.match(bad.stderr,/mark.*後製.*投影淡入/);
  }
  plan.shots[0].post='投影淡入';
  assert.match(sheetCommand(t,fixture).stdout,/a · 投影淡入/);
  row.status='conflict';
  assert.notEqual(sheetCommand(t,fixture).status,0);
});

test('採用稿按剪輯順序只給一套提示詞，排除備案，保留裁點、上游次序、參考與負面詞',t=>{
  const fixture=sheetFixture(),{plan,contract}=fixture;
  plan.tasks[0].inputs[0].taskId='other';
  plan.referenceTemplates.a.inputs=['other'];
  const chosen=planning.comparePlans(plan,contract).models[0].suggestion;
  assert.deepEqual(chosen.required,['wall','g','front','back','c','d']);
  const r=sheetCommand(t,fixture);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/Demo Video.*demo/);
  assert.match(r.stdout,/成片 12 秒/);
  assert.match(r.stdout,/3 項.*13 秒.*2 項.*7 秒/);
  assert.match(r.stdout,/0–3 秒 a.*3–6 秒 b/);
  assert.match(r.stdout,/待核.*referenceImageNodes/);
  assert.match(r.stdout,/不要字。/);
  assert.match(r.stdout,/first_frame.*front[\s\S]*last_frame.*back/);
  assert.match(r.stdout,/未提交.*未報價/);
  assert.match(r.stdout,/0–6 秒.*G01[\s\S]*6–9 秒.*c[\s\S]*9–12 秒.*d/);
  assert.deepEqual([...r.stdout.matchAll(/指定詞 (\w+)。/g)].map(m=>m[1]),['wall','front','g','c','d']);
  assert.doesNotMatch(r.stdout,/指定詞 (?:other|a|b)。|undefined|NaN/);
});
test('採用稿分語言匯出，圖像模型與影片分開標示，同一實體輸入檔不得經連結被蓋掉',t=>{
  const fixture=sheetFixture(),{plan}=fixture;
  plan.languages.push('en');
  for(const task of plan.tasks) if(task.prompts) task.prompts.en='Shoot '+task.id+'.';
  for(const v of Object.values(plan.referenceTemplates)) v.prompts.en='Follow {{ref:1}}.';
  plan.tasks[4].negativePrompts.en='No text.';
  plan.tasks[5].model='Sketch';
  plan.merges[0].why={en:'Keep the turn',zh:'留住轉身'};
  const r=sheetCommand(t,fixture,[],'en');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/Selected plan/);
  assert.match(r.stdout,/Keep the turn/);
  assert.match(r.stdout,/No text\./);
  assert.doesNotMatch(r.stdout,/指定詞|不要字|留住轉身|Video model Sketch|\[object Object\]/);
  assert.deepEqual([...r.stdout.matchAll(/Shoot (\w+)\./g)].map(m=>m[1]),['wall','front','g','c','d']);
  const link=sheetCommand(t,fixture,['--out','copy.md'],'en',dir=>{
    fs.linkSync(path.join(dir,'models.json'),path.join(dir,'copy.md'));
  });
  assert.notEqual(link.status,0);
  assert.match(link.stderr,/輸出路徑/);
});
test('採用稿分出後配口型與音效開關，保留各鏡後製及逐句揭詞，決不附進發詞',t=>{
  const fixture=sheetFixture(),{plan,contract}=fixture;
  const g=plan.tasks.find(x=>x.id==='g');
  Object.assign(g,{audioPlan:'原生音效',nativeAudio:true});
  contract.parameterSchemas.reference.properties.enableSound={enum:['on','off']};
  plan.shots[1].post='掌落才對口型';
  plan.shots[1].subtitles=[{start:.25,end:1.5,text:'去吧。'},{start:1.5,end:2.5,text:'快！'}];
  plan.shots[3].post='遠處留腳步';
  const r=sheetCommand(t,fixture);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/原生音效.*enableSound.*on/);
  assert.match(r.stdout,/後配.*b.*掌落才對口型/);
  assert.match(r.stdout,/b.*0.25–1.5.*去吧。/);
  assert.match(r.stdout,/b.*1.5–2.5.*快！/);
  assert.match(r.stdout,/後配.*d.*遠處留腳步/);
  for(const p of r.stdout.matchAll(/\x60{3}text\n([\s\S]*?)\n\x60{3}/g))
    assert.doesNotMatch(p[1],/掌落|去吧|快！|留腳步/);
  plan.shots[1].subtitles[1].end=3.1;
  const bad=sheetCommand(t,fixture);
  assert.notEqual(bad.status,0);
  assert.match(bad.stderr,/字幕.*b/);
});
test('採用稿選用逐鏡退路不用超限組，回用與裁格分開列，不重算出圖',t=>{
  const fixture=sheetFixture(),{plan,contract}=fixture;
  contract.parameterSchemas.reference.properties.duration.maximum=6;
  plan.shots.push({id:'e',video:'hold',duration:2});
  plan.tasks.push({id:'hold',kind:'still_post',duration:2,inputs:[{role:'source',taskId:'a'}]});
  const img=plan.tasks.find(t=>t.id==='front');
  img.kind='crop_grid_cell';img.cell=3;img.inputs[0].role='grid';delete img.prompts;
  const r=sheetCommand(t,fixture);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/4 項.*12 秒.*1 項.*3 秒/);
  assert.match(r.stdout,/crop_grid_cell.*3/);
  assert.match(r.stdout,/12–14 秒.*e[\s\S]*still_post/);
  assert.deepEqual([...r.stdout.matchAll(/指定詞 (\w+)。/g)].map(m=>m[1]),['wall','a','b','c','d']);
});
test('採用稿遇到未知、重複、混用模型，錯時鐘或無解拒絕假定，不得蓋掉來源',t=>{
  for(const [mutate,re] of [
    [f=>f.plan.models.video_tool='???',/模型/],
    [f=>f.snapshots.models.push(structuredClone(f.snapshots.models[1])),/模型/],
    [f=>f.plan.tasks[4].videoTool='Other',/模型/],
    [f=>f.plan.merges[0].shots[1].start=2,/時間/],
    [f=>f.plan.tasks[3].duration=2,/採用/],
    [f=>delete f.plan.tasks[2].prompts.zh,/採用/],
    [f=>delete f.plan.tasks[4].prompts.zh,/提示詞/],
  ]){
    const fixture=sheetFixture();mutate(fixture);
    const r=sheetCommand(t,fixture);
    assert.notEqual(r.status,0);assert.match(r.stderr,re);assert.equal(r.stdout,'');
  }
  for(const file of ['plan.json','models.json']){
    const r=sheetCommand(t,sheetFixture(),['--out',file]);
    assert.notEqual(r.status,0);assert.match(r.stderr,/輸出路徑/);
  }
});
test('採用稿中回用已入組素材，記錄來源切口，不另做單鏡',t=>{
  const fixture=sheetFixture(),{plan}=fixture;
  plan.shots.push({id:'e',video:'hold',duration:2});
  plan.tasks.push({id:'hold',kind:'still_post',duration:2,inputs:[{role:'source',taskId:'b'}]});
  const r=sheetCommand(t,fixture);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/source.*G01.*3–6.*b/);
  assert.doesNotMatch(r.stdout,/指定詞 b。/);
});

test('採用稿先列精簡次序，分開畫幅、參考上限待核與審片，沒有配套的圖稿不靠備用圖蒙混',t=>{
  const fixture=sheetFixture(),{plan}=fixture;
  plan.tasks[5].aspect='3:4';
  plan.tasks[4].optionalReferences=[{role:'reference',taskId:'other'}];
  const ok=sheetCommand(t,fixture);
  assert.equal(ok.status,0,ok.stderr);
  const header=ok.stdout.split('## 用到的素材')[0];
  assert.match(header,/成片順序[\s\S]*G01.*c.*d/);
  assert.match(header,/圖像.*另核/);
  assert.match(ok.stdout,/wall · image · 3:4/);
  assert.doesNotMatch(ok.stdout,/other|無法處理/);
  assert.doesNotMatch(ok.stdout,/^#### /m);
  delete plan.tasks[5].prompts.zh;
  const bad=sheetCommand(t,fixture);
  assert.notEqual(bad.status,0);
  assert.match(bad.stderr,/wall.*提示詞/);
  assert.equal(bad.stdout,'');
});
test('採用稿不得用命名模型掩蓋空白素材、無效時長與未對應的上游任務',t=>{
  for(const mutate of [
    f=>f.plan.tasks[5].prompts.zh='  ',
    f=>f.plan.shots[0].duration=0,
    f=>f.plan.tasks[4].duration=6,
    f=>f.plan.merges[0].duration=7,
    f=>Object.assign(f.plan.tasks[5],{kind:'video_t2v',duration:4})
  ]){
    const fixture=sheetFixture();mutate(fixture);
    const r=sheetCommand(t,fixture);
    assert.notEqual(r.status,0);assert.equal(r.stdout,'');
  }
});

function jointFixture() {
  const fixture=sheetFixture(),{plan,contract}=fixture;
  contract.parameterSchemas.reference.properties.duration.maximum=10;
  plan.tasks[0].inputs[0].taskId='other';
  plan.referenceTemplates.a.inputs=['other'];
  plan.merges.push({...structuredClone(plan.merges[0]),id:'G02',video:'h',generatedDuration:8,
    shots:[{id:'c',start:0,end:3},{id:'d',start:3,end:6}]});
  plan.tasks.push({...structuredClone(plan.tasks[4]),id:'h',prompts:{zh:'指定詞 h。'},duration:8});
  plan.referenceTemplates.h=structuredClone(plan.referenceTemplates.g);
  return fixture;
}
test('單筆重拍上限重算多組共用依賴，保留既定組與單組比較，不累加備案',()=>{
  const {plan,contract}=jointFixture();
  const other=plan.tasks.find(t=>t.id==='front');
  other.inputs=[{role:'asset',taskId:'other'}];
  const saved=structuredClone(plan);
  const query=()=>planning.comparePlans(plan,contract).models[0];
  const {suggestion,retryOptions,retryTiers}=query();
  assert.equal(suggestion.maxRetrySeconds,8);
  assert.equal(retryOptions.length,2);
  assert.deepEqual(retryTiers.map(x=>[x.groups,x.videos,x.newImages,x.seconds,x.maxRetrySeconds]),[
    [['G01'],3,3,13,7],[[],4,3,12,3]]);
  assert.deepEqual(plan,saved);
  assert.equal(retryTiers[1].required.filter(id=>id==='other').length,1);
  assert.ok(retryTiers[1].pending.length);
  plan.tasks[0].duration=1;
  assert.deepEqual(query().retryTiers.map(x=>x.maxRetrySeconds),[7]);
  plan.tasks[2].duration=11;
  assert.deepEqual(query().retryTiers,[]);
  assert.deepEqual(query().suggestion.groups,['G01','G02']);
});
test('單筆重拍上限可同時拆兩個等長組，不得漏算既有獨立長鏡或強迫不相容任務',()=>{
  const {plan,contract}=jointFixture();
  plan.tasks.at(-1).duration=7;
  const query=()=>planning.comparePlans(plan,contract).models[0];
  assert.deepEqual(query().retryTiers.map(x=>[x.groups,x.maxRetrySeconds]),[[[],3]]);
  plan.shots.push({id:'s',video:'extra',duration:7});
  plan.tasks.push({...structuredClone(plan.tasks[3]),id:'extra',duration:7});
  assert.deepEqual(query().retryTiers,[]);
  assert.equal(query().suggestion.maxRetrySeconds,7);
  delete plan.tasks[0].prompts.zh;
  delete plan.tasks.at(-1).prompts.zh;
  assert.equal(query().suggestion,null);
  assert.deepEqual(query().retryTiers,[]);
});
test('自訂參考圖上限重排整條路線，單鏡超額不截圖也不把首尾幀計入',t=>{
  const fx=sheetFixture(),{plan,contract}=fx;
  const add=id=>{
    plan.tasks.find(x=>x.id===id).inputs.push({role:'reference',taskId:'other'});
    plan.referenceTemplates[id]={inputs:['wall','other'],prompts:{zh:'{{ref:1}} {{ref:2}}'}};
  };
  add('g');
  const copy=structuredClone(fx);
  const report=planning.comparePlans(plan,contract,'zh',{refCap:1}).models[0];
  assert.deepEqual(report.suggestion.groups,[]);
  assert.equal(report.merged.blocked,1);
  assert.deepEqual(fx,copy);
  const solo=sheetCommand(t,fx,['--ref-cap','1']);
  assert.equal(solo.status,0,solo.stderr);
  assert.match(solo.stdout,/自訂.*1 張/);
  assert.doesNotMatch(solo.stdout,/指定詞 g/);
  assert.match(solo.stdout,/指定詞 c/);
  add('a');
  for(const extra of [[],['--no-merges']]){
    const bad=sheetCommand(t,fx,['--ref-cap','1',...extra]);
    assert.notEqual(bad.status,0);
    assert.match(bad.stderr,/a.*2.*1.*重新編譯/);
  }
  for(const value of ['0','-1','1.1','foo','1e3']) assert.notEqual(sheetCommand(t,fx,['--ref-cap',value]).status,0);
  contract.parameterSchemas.reference.properties.referenceImageNodes={type:'array',maxItems:1};
  assert.notEqual(sheetCommand(t,fx,['--ref-cap','9']).status,0);
});

test('採用稿按重拍上限一次交付一條可行路線，超標或非數字則停下',t=>{
  const fixture=jointFixture();
  for(const [cap,ids] of [[9,['g','h']],[7,['g','c','d']],[6,['a','b','c','d']]]){
    const r=sheetCommand(t,fixture,['--retry-cap',String(cap)]);
    assert.equal(r.status,0,r.stderr);
    assert.deepEqual([...r.stdout.matchAll(/指定詞 (\w)。/g)].map(m=>m[1]),ids);
    assert.match(r.stdout,new RegExp('重拍上限.*'+cap+' 秒'));
    assert.match(r.stdout,/未提交.*未報價/);
  }
  for(const cap of ['2','0','-4','NaN','Infinity','12秒']){
    const fail=sheetCommand(t,fixture,['--retry-cap',cap]);
    assert.notEqual(fail.status,0);
    assert.match(fail.stderr,/重拍上限/);
    assert.equal(fail.stdout,'');
  }
  const base=sheetCommand(t,fixture);
  assert.doesNotMatch(base.stdout,/重拍上限/);
  assert.deepEqual([...base.stdout.matchAll(/指定詞 (\w)。/g)].map(m=>m[1]),['g','h']);
});

test('單人重拍備案一次只拆一組，重算必要圖、生成秒、另組和單筆最大值',()=>{
  const {plan,contract}=comparisonFixture();
  contract.parameterSchemas.reference.properties.duration.maximum=10;
  plan.tasks[0].inputs[0].taskId='other';
  plan.referenceTemplates.a.inputs=['other'];
  plan.merges.push({id:'G02',video:'h',shots:[{id:'c'},{id:'d'}]});
  plan.tasks.push({...structuredClone(plan.tasks[4]),id:'h',duration:8});
  plan.referenceTemplates.h=structuredClone(plan.referenceTemplates.g);
  const report=()=>planning.comparePlans(plan,contract).models[0];
  const before=structuredClone(plan);
  const {suggestion,retryOptions}=report();
  assert.deepEqual(plan,before);
  assert.deepEqual([suggestion.groups,suggestion.seconds,suggestion.newImages],[['G01','G02'],15,1]);
  assert.deepEqual(retryOptions.map(q=>[q.group,q.groupSeconds,q.largestSingleSeconds,q.deltaVideos,
    q.deltaSeconds,q.deltaNewImages,q.maxRetrySeconds]),[['G01',7,3,1,-1,1,8],['G02',8,3,1,-2,1,7]]);
  assert.ok(retryOptions.every(q=>q.pending.length));
  plan.tasks[0].duration=1;
  assert.deepEqual(report().retryOptions.map(q=>q.group),['G02']);
  plan.tasks[2].inputs[0].taskId='missing';
  assert.deepEqual(report().retryOptions,[]);
  plan.shots[1].takeReview={events:[]};
  assert.equal(report().suggestion,null);
  assert.deepEqual(report().retryOptions,[]);
});

test('純文字生成按整個無幀分支核對，不能借用首幀參數或交叉拼湊',()=>{
  const {plan,contract}=comparisonFixture(), params=contract.parameterSchemas;
  const read=()=>planning.comparePlans(plan,contract).models[0].individual.tasks[3];
  const plain=structuredClone(params.generate), frame=contract.frameInputSchemas.generate.properties.params;
  const wrong=structuredClone(plain);
  wrong.properties.duration.minimum=5;
  const before=structuredClone(contract);
  params.generate={anyOf:[frame,wrong,plain]};
  const saved=structuredClone(contract);
  assert.deepEqual(read().errors,[]);
  assert.equal(read().ratioField,'ratio');
  assert.equal(read().ratio,'16:9');
  assert.ok(read().pending.some(x=>x.includes('分支')));
  assert.equal(planning.prepare(plan,'d',{inputContract:contract}).prompt,'走路。');
  assert.deepEqual(contract,saved);
  plain.properties.ratio.enum=['9:16'];
  assert.ok(read().errors.length);
  assert.throws(()=>planning.prepare(plan,'d',{inputContract:contract}),/duration|ratio/);
  params.generate={anyOf:[frame]};
  assert.ok(read().errors.length);
  params.generate={anyOf:[{...before.parameterSchemas.generate,required:['sourceFrame']}]};
  assert.ok(read().errors.length);
  params.generate={anyOf:[{...before.parameterSchemas.generate,dependentRequired:{duration:['other']}}]};
  assert.ok(read().errors.length);
  params.generate={properties:before.parameterSchemas.generate.properties,anyOf:[wrong]};
  assert.ok(read().errors.length);
});

test('純文字候選不跨分支借用聲音或畫幅，也不使用首尾幀專用契約',()=>{
  const {plan,contract}=comparisonFixture(), params=contract.parameterSchemas;
  const read=()=>planning.comparePlans(plan,contract).models[0].individual.tasks[3];
  const plain=structuredClone(params.generate), sound=structuredClone(plain);
  sound.properties.enableSound={enum:['on','off']};
  params.generate={anyOf:[plain,sound]};
  plan.tasks[3].nativeAudio=true;
  assert.ok(read().pending.some(x=>x.includes('聲音')));
  sound.properties.ratio.enum=['9:16'];
  assert.ok(read().pending.some(x=>x.includes('聲音')));
  plan.tasks[3].duration=7;
  assert.match(read().errors.join(),/duration/);
  params.generate={anyOf:[]};
  assert.ok(read().errors.length);
});

test('首幀與首尾幀 ratio_auto 跟圖走，保留目標畫幅待驗，未知枚舉不放行',()=>{
  const {plan,contract}=comparisonFixture(), [head,tail]=plan.tasks[2].inputs;
  const read=()=>planning.comparePlans(plan,contract).models[0].individual.tasks[2];
  for(const [intent,inputs] of [['generate',[head]],['interpolate',[head,tail]]]) {
    const p=contract.frameInputSchemas[intent].properties.params.properties;
    delete p.frameRatio;
    p.ratio_auto={enum:['auto']};
    plan.tasks[2].inputs=inputs;
    const row=read();
    assert.deepEqual([row.ratioField,row.ratio,row.errors],['ratio_auto','auto',[]]);
    assert.ok(row.pending.some(x=>x.includes('16:9')));
    const value=planning.prepare(plan,'c',{nodes:{front:'n1',back:'n2'},inputContract:contract});
    assert.equal(value.aspect,'16:9');
    p.ratio_auto={enum:['unknown']};
    assert.ok(read().errors.length);
  }
});

test('試排不等於多鏡已確認，帶出逐鏡退路及各自的上游、時間和重做範圍',t=>{
  const fx=sheetFixture(),{plan,contract}=fx;
  plan.mergeAssumption={videoRefMax:6};
  plan.tasks[0].inputs[0].taskId='other';plan.referenceTemplates.a.inputs=['other'];
  const report=planning.comparePlans(plan,contract).models[0];
  assert.deepEqual(report.individualOnly.groups,[]);
  assert.deepEqual(report.individualOnly.singles,['a','b','c','d']);
  assert.deepEqual([report.individualOnly.videos,report.individualOnly.seconds,report.individualOnly.newImages,report.individualOnly.maxRetrySeconds],[4,12,3,3]);
  assert.ok(report.individualOnly.required.includes('other'));
  assert.ok(!report.suggestion.required.includes('other'));
  assert.match(report.suggestion.pending.join(' '),/多鏡.*切鏡/);
  assert.doesNotMatch(report.individualOnly.pending.join(' '),/切鏡/);
  const r=sheetCommand(t,fx);assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/多鏡試排.*6.*未核實/);
  assert.match(r.stdout,/逐鏡備案.*4 項.*12 秒.*3 項.*3 秒.*--no-merges/);
  assert.doesNotMatch(r.stdout,/指定詞 (?:other|a|b)。/);
  const x=sheetCommand(t,fx,['--no-merges']);
  assert.equal(x.status,0,x.stderr);
  assert.match(x.stdout,/已指定逐鏡/);
  assert.match(x.stdout,/4 項.*12 秒.*3 項.*3 秒/);
  assert.doesNotMatch(x.stdout,/指定詞 g。|逐鏡備案|多鏡試排|組內時間/);
  assert.deepEqual([...x.stdout.matchAll(/指定詞 (\w+)。/g)].map(m=>m[1]).sort(),['a','b','c','d','front','other','wall']);
  const y=sheetCommand(t,fx,['--no-merges','--retry-cap','2']);
  assert.notEqual(y.status,0);assert.match(y.stderr,/重拍上限/);
  assert.notEqual(sheetCommand(t,fx,['--no-merges','--no-merges']).status,0);
  delete plan.mergeAssumption;
  const old=sheetCommand(t,fx);assert.equal(old.status,0,old.stderr);
  assert.match(old.stdout,/逐鏡備案/);assert.doesNotMatch(old.stdout,/多鏡試排/);
});
test('試排不可把逐鏡超限藏在備案，亦不能退回仍依賴合併的「逐鏡」',t=>{
  const fx=sheetFixture(),{plan,contract}=fx;
  plan.mergeAssumption={videoRefMax:3};
  plan.tasks[0].duration=9;
  const read=()=>planning.comparePlans(plan,contract).models[0];
  assert.equal(read().individualOnly,null);
  const r=sheetCommand(t,fx);assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/逐鏡備案.*不可用.*a/);
  const bad=sheetCommand(t,fx,['--no-merges']);
  assert.notEqual(bad.status,0);assert.match(bad.stderr,/逐鏡.*a/);
  plan.tasks[0].duration=3;
  plan.tasks[0].inputs[0].taskId='g';plan.referenceTemplates.a.inputs=['g'];
  assert.equal(read().individualOnly,null);
});
test('試排清單可比較但兩個 LibTV 綁定入口都不能當作已確認，舊案和單鏡仍可用',t=>{
  const fx=sheetFixture(),{plan}=fx,nodes={nodes:{wall:'w'}};
  assert.equal(planning.prepare(plan,'g',nodes).taskId,'g');
  plan.mergeAssumption={videoRefMax:4};
  for(const target of ['g','G01'])assert.throws(()=>planning.prepare(plan,target,nodes),/多鏡試排/);
  assert.equal(planning.prepare(plan,'a',nodes).taskId,'a');
  const r=run(t,d=>{d.plan.mergeAssumption={videoRefMax:4};});
  assert.notEqual(r.status,0);assert.match(r.stderr,/多鏡試排/);
  assert.equal(r.stdout,'');
});

test('同一組的比較、通用綁定和完整請求對參數限制及兩份模板作同一判斷', t => {
  const cases = [
    [({props}) => { props.duration.const = 6; }, /duration/],
    [({props}) => { props.ratio.const = '9:16'; }, /ratio/],
    [({props}) => { props.enableSound = {const:'off'}; }, /enableSound/],
    [({props}) => { props.count = {const:2}; }, /count/],
    [({props}) => { props.resolution.default = '1080P'; }, /resolution/],
    [({task,props}) => {
      props.negative_prompt = {enum:['殘影']};
      task.negativePrompts = {zh:'字幕'};
    }, /negative_prompt/],
    [({task}) => { task.referenceTemplates.zh += '換掉了原來的結尾'; }, /模板|提示詞/],
    [({entry}) => { entry.inputs[0] = 'front'; }, /順序|圖號/],
  ];
  function check(change) {
    const {plan,contract} = comparisonFixture();
    const task = plan.tasks.find(item => item.id === 'g');
    const entry = plan.referenceTemplates.g;
    task.referenceTemplates = {...entry.prompts};
    task.nativeAudio = true;
    const props = contract.parameterSchemas.reference.properties;
    props.duration.maximum = 8;
    props.duration.const = 7;
    props.enableSound = {enum:['on','off']};
    const bindings = {inputContract:contract, nodes:{wall:'n1'}, projectId:'p', idempotencyKey:'k'};
    change({task, entry, props});
    const report = planning.comparePlans(plan,contract).models[0].merged.tasks[0];
    const bind = () => planning.prepare(plan,'G01',bindings);
    const request = run(t, data => Object.assign(data,{plan,bindings}));
    return {report, bind, request};
  }
  const valid = check(() => {});
  assert.deepEqual(valid.report.errors,[]);
  assert.equal(valid.request.status,0,valid.request.stderr);
  assert.equal(JSON.parse(valid.request.stdout).prompt,valid.bind().prompt);
  for (const [change, expected] of cases) {
    const {report, bind, request} = check(change);
    assert.match(report.errors.join(),expected);
    assert.throws(bind,expected);
    assert.equal(request.status,1,expected.toString());
    assert.equal(request.stdout,'');
    assert.match(request.stderr,expected);
  }
});
