import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/novel-to-storyboard/scripts/prepare_libtv_merge.mjs', import.meta.url));
const example = fileURLToPath(new URL('../skills/novel-to-storyboard/examples/en-action/', import.meta.url));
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
  [({ task }) => { task.referenceTemplates.zh += '{{ref:2}}'; }, /標記重複/],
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

test('en-action compiles a production request with shot-specific compositions in both the provider edges and prompt', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libtv-example-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const execute = (file, args) => {
    const result = spawnSync(process.execPath, [file, ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };
  execute(path.join(path.dirname(script), 'build_storyboard.mjs'),
    [path.join(example, 'bible.json'), path.join(example, 'EP01.json'), '--out', dir, '--production-plan', 'plan.json']);
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  const group = plan.merges.find(g => g.id === 'G01');
  const task = plan.tasks.find(v => v.id === group.video);
  const { bindings } = fixture();
  // Opaque fixture image IDs deliberately differ from both shot IDs and reference indices.
  bindings.nodes = { 'EP01-003:tail': 'i-final-position', 'EP01-002:first': 'i-low-angle', 'EP01-003:first': 'i-chase' };
  fs.writeFileSync(path.join(dir, 'bindings.json'), JSON.stringify(bindings));
  const payload = JSON.parse(execute(script, ['plan.json', 'G01', 'bindings.json']));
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
