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
