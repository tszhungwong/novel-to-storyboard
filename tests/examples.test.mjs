// 範例的產出要和 repo 裡的 out/ 一致：改了腳本卻忘了重跑範例，這裡會失敗。
// 失敗時照 README「自己跑檢查腳本」那一節的指令重跑範例，再把 out/ 一起提交。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills', 'novel-to-storyboard', 'scripts', 'build_storyboard.mjs');
const TREATMENT = path.join(path.dirname(SCRIPT), 'write_director_treatment.mjs');
const N = path.join(ROOT, 'skills', 'novel-to-storyboard', 'examples');
const O = path.join(ROOT, 'skills', 'story-to-script', 'examples');
const TEA_HOUSE = path.join(N, 'creature-fx');
const REFERENCE_VIDEO = path.join(TEA_HOUSE, 'reference-video');

// 每個範例：名稱、設定檔、分鏡或分集表、repo 的 out/，以及選填的單集闡述來源。
const EXAMPLES = [
  ['novel-to-storyboard/examples', path.join(N, 'bible.json'), [path.join(N, 'EP01.json')], path.join(N, 'out')],
  ...['creature-fx', 'en-action', 'live-action'].map((x) => [`novel-to-storyboard/examples/${x}`, path.join(N, x, 'bible.json'), [path.join(N, x, 'EP01.json')], path.join(N, x, 'out')]),
  ['novel-to-storyboard/examples/multi-scene', path.join(N, 'multi-scene', 'bible.json'), ['series.json', 'EP01.json', 'EP02.json'].map((f) => path.join(N, 'multi-scene', f)), path.join(N, 'multi-scene', 'out')],
  ['novel-to-storyboard/examples/stamp-counter', path.join(N, 'stamp-counter', 'bible.json'), ['EP01.json', 'EP02.json', 'EP03.json'].map(f => path.join(N, 'stamp-counter', f)), path.join(N, 'stamp-counter/out')],
  ['story-to-script/examples', path.join(O, 'bible.json'), [path.join(O, 'series.json')], path.join(O, 'out')],
  ['creature-fx/reference-video', path.join(TEA_HOUSE, 'bible.json'), [path.join(REFERENCE_VIDEO, 'EP01.json')],
    path.join(REFERENCE_VIDEO, 'out'), path.join(REFERENCE_VIDEO, 'EP01-director-treatment.json')],
];
// Windows 的 git 可能把 .md 取出成 CRLF；比的是內容，不比換行符號
const norm = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n');

for (const [name, bible, seconds, committed, treatment] of EXAMPLES) {
  test(`範例 ${name} 的 out/ 和腳本現在的產出一致`, (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-example-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const source = path.dirname(bible);
    const copy = file => path.join(tmp, 'source', path.relative(source, file));
    fs.cpSync(source, copy(source), { recursive: true, filter: file => path.basename(file) !== 'out' });
    const out = copy(committed);
    function run(script, ...args) {
      const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
    if (treatment) {
      run(TREATMENT, copy(treatment), '--out', out);
    }
    for (const second of seconds) {
      const episode = /^EP/.test(path.basename(second));
      run(path.join(path.dirname(SCRIPT), 'production_preflight.mjs'), copy(bible), ...(episode ? [copy(second)] : []));
      run(SCRIPT, copy(bible), copy(second), '--out', out);
    }
    const made = fs.readdirSync(out).filter((f) => fs.statSync(path.join(out, f)).isFile()).sort();
    const kept = fs.readdirSync(committed).filter((f) => fs.statSync(path.join(committed, f)).isFile()).sort();
    assert.deepEqual(kept, made, `out/ 裡的檔案和腳本產出的不一樣：${committed}`);
    for (const f of made) {
      assert.equal(norm(fs.readFileSync(path.join(committed, f))), norm(fs.readFileSync(path.join(out, f))), `${name}/out/${f} 和腳本現在的產出不一樣；重跑這個範例，再把 out/ 一起提交`);
    }
  });
}

test('茶館參考版的影片任務依序掛普通素材並在提示詞寫明用途', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-example-plan-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const source = path.join(REFERENCE_VIDEO, 'EP01.json');
  const planPath = path.join(tmp, 'plan.json');
  const result = spawnSync(process.execPath, [SCRIPT, path.join(TEA_HOUSE, 'bible.json'), source,
    '--out', tmp, '--production-plan', planPath], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  const episode = JSON.parse(fs.readFileSync(source, 'utf8'));
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  assert.equal(plan.shots.length, 4);
  for (const [index, shot] of plan.shots.entries()) {
    const task = tasks.get(shot.video);
    const { mode, references } = episode.shots[index].video_inputs;
    assert.equal(mode, 'reference', shot.id);
    assert.equal(task.kind, 'video_t2v', shot.id);
    assert.equal(shot.tailFrame, null, shot.id);
    assert.deepEqual(task.inputs.map(input => [input.role, input.taskId, input.use.zh, input.ignore.zh]),
      references.map(ref => ['reference', 'asset:' + ref.asset, ref.use, ref.ignore]), shot.id);
    for (const [refIndex, ref] of references.entries()) {
      assert.equal(tasks.get(task.inputs[refIndex].taskId).kind, 'image');
      assert.ok(task.prompts.zh.includes(`@Image${refIndex + 1}（${ref.asset}）只用於${ref.use}，忽略${ref.ignore}`), shot.id);
    }
  }
});
