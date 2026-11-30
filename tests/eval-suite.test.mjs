// Offline checks for committed Claude eval inputs, calibration labels and retained-run verifiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { seed, examples, readJson } from '../evals/fixtures/seed.mjs';
import { verify } from '../evals/verify-workspace.mjs';
import { getFfmpeg } from '../skills/novel-to-storyboard/scripts/check_media.mjs';

const root = fileURLToPath(new URL('../evals/', import.meta.url));
const read = p => fs.readFileSync(p, 'utf8');
const runner = fileURLToPath(new URL('../skills/novel-to-storyboard/scripts/run_production.mjs', import.meta.url));
const cases = fs.readdirSync(root).filter(name => fs.existsSync(path.join(root, name, 'prompt.md')));

function grader(name, id) {
  const src = read(path.join(root, name, 'graders', id + '.md'));
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(src.trimEnd());
  assert.ok(block, name + '/' + id);
  const fields = {};
  for (const line of block[1].split(/\r?\n/)) {
    const [, key, value] = /^(\w+): (.+)$/.exec(line);
    fields[key] = value.startsWith('"') ? JSON.parse(value) : value;
  }
  return { ...fields, body: block[2]?.trim() };
}

function matches(g, text) {
  const found = new RegExp(g.pattern ?? g.input_match).test(text);
  return g.match === 'not_contains' ? !found : found;
}

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-eval-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('eval manifests, seed scripts, evidence selectors and regexes load offline', () => {
  for (const name of cases) {
    const dir = path.join(root, name);
    const suite = path.join(dir, 'case.yaml');
    if (fs.existsSync(suite)) {
      const y = read(suite);
      assert.match(y, /^schema_version: "1\.1"/m);
      assert.ok(y.split(/\r?\n/).includes('name: ' + name));
      if (y.includes('scaffold_script:')) {
        const script = read(path.join(dir, y.match(/scaffold_script: (.+)/)[1].trim()));
        assert.match(script.trim(), new RegExp('seed\\.mjs" ' + name + '$'));
      }
    }
    const ids = fs.readdirSync(path.join(dir, 'graders')).map(f => f.replace(/\.md$/, ''));
    assert.ok(ids.length, name);
    for (const id of ids) {
      const g = grader(name, id);
      assert.ok(['file_exists','tool_used','regex','llm'].includes(g.type), name + '/' + id);
      if (g.type === 'llm' || g.type === 'regex') {
        assert.match(g.focus || g.target, /^(last_message|trace|\{ source: file, path: [\w./-]+ \})$/);
        if (g.type === 'llm') assert.ok(g.body);
        else new RegExp(g.pattern);
      }
      if (g.type === 'tool_used' && g.input_match) new RegExp(g.input_match);
      if (g.type === 'file_exists') assert.ok(g.path);
    }
  }
});

test('file and call graders check finished evidence; a draft or read is insufficient', () => {
  const g = grader('live-action-short-drama','02-format-medium');
  const bible = readJson(path.join(examples,'live-action/bible.json'));
  assert.equal(g.target, '{ source: file, path: storyboard/bible.json }');
  assert.ok(matches(g, JSON.stringify(bible)));
  bible.project.aspect = '16:9';
  assert.ok(!matches(g, JSON.stringify(bible)));
  const command = grader('asks-before-starting','no-build');
  assert.equal(command.min, '0');
  assert.equal(command.max, '0');
  assert.ok(matches(command, JSON.stringify({ command: 'node "/tmp/installed plugin/build_storyboard.mjs" storyboard/bible.json' })));
  assert.ok(!matches(command, JSON.stringify({ command: 'cat /tmp/build_storyboard.mjs' })));
  assert.ok(!matches(command, JSON.stringify({ command: 'echo node /tmp/build_storyboard.mjs x' })));
  assert.equal(grader('asks-before-starting','01-no-files-yet').exists, 'false');
  assert.equal(grader('asks-before-starting','no-write').max, '0');
  assert.equal(grader('asks-before-starting','no-edit').max, '0');
});

test('calibration keys reject a complete one-take with fallback and reversed holdout verdicts', () => {
  const snake = { A: '必改', B: '通過' };
  for (const [key, id] of [['A','one-take-with-fallback'],['B','split-accepted']]) {
    const g = grader('transformation-calibration',id);
    assert.ok(matches(g, JSON.stringify(snake)));
    assert.ok(!matches(g, JSON.stringify({ ...snake, [key]: key === 'A' ? '通過' : '必改' })));
  }
  const name = 'review-railway-holdout';
  const expected = {R1:'通過',R2:'必改',R3:'通過',R4:'必改',R5:'通過',R6:'必改',R7:'通過',R8:'必改'};
  const ids = fs.readdirSync(path.join(root,name,'graders')).map(f=>f.replace(/\.md$/, ''));
  for (const [key, good] of Object.entries(expected)) {
    const matching = ids.map(id=>grader(name,id)).filter(g=>g.type==='regex' && matches(g, JSON.stringify({ [key]: good })));
    assert.equal(matching.length, 1, key);
    assert.ok(!matches(matching[0], JSON.stringify({ ...expected, [key]: good === '必改' ? '通過' : '必改' })));
  }
});

test('repair, resume and tool-switch verifiers catch collateral edits, gaps and lost profile', t => {
  for (const name of ['fix-one-shot','resume-mid-scene','switch-episode-tool']) {
    const cwd = temp(t);
    seed(name, cwd);
    const id = name === 'switch-episode-tool' ? 'EP02' : 'EP01';
    const file = path.join(cwd, 'storyboard', id + '.json');
    const ep = readJson(file);
    let candidate = ep;
    if (name === 'fix-one-shot') ep.shots[2].camera = '緩慢拉遠';
    if (name === 'resume-mid-scene') candidate = readJson(path.join(examples,'multi-scene/EP01.json'));
    if (name === 'switch-episode-tool') ep.tool_profile = { video_tool: 'Veo', prompt_langs: ['en'] };
    fs.writeFileSync(file, JSON.stringify(candidate));
    verify(name, cwd);
    if (name === 'fix-one-shot') candidate.shots[1].camera = '環繞';
    if (name === 'resume-mid-scene') candidate.shots = candidate.shots.filter(s => s.beat !== '1.3');
    if (name === 'switch-episode-tool') delete candidate.tool_profile;
    fs.writeFileSync(file, JSON.stringify(candidate));
    assert.throws(() => verify(name, cwd));
  }
});

test('real-frame eval fixture distinguishes the first frame from the decoded terminal frame', t => {
  const name = 'continue-from-real-frame';
  const cwd = temp(t);
  seed(name, cwd);
  const dir = path.join(cwd,'storyboard');
  const ffmpeg = getFfmpeg();
  const plan = path.join(dir,'production.json');
  const scope = ['--goal','frames','--shots','EP01-002'];
  function invoke(cmd,args) {
    const result = spawnSync(cmd,args,{ encoding: 'utf8', env: { ...process.env, FFMPEG_PATH: ffmpeg } });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout;
  }
  const clip = path.join(dir,'EP01-001.mp4');
  const delivered = path.join(dir,'EP01-002-first.png');
  invoke(process.execPath,[runner,plan,'bind','video-1',clip,...scope]);
  invoke(process.execPath,[runner,plan,'extract','join-2',...scope]);
  const result = JSON.parse(invoke(process.execPath,[runner,plan,'next',...scope]));
  assert.equal(result.complete,true);
  fs.copyFileSync(result.outputs[0],delivered);
  verify(name,cwd);
  invoke(ffmpeg,['-v','error','-y','-i',clip,'-frames:v','1',delivered]);
  assert.throws(()=>verify(name,cwd), /片尾/);
});
