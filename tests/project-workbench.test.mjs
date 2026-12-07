import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const cli = path.join(skill, 'scripts/build_storyboard.mjs');
const examples = path.join(skill, 'examples');

test('工作台用正式影片提示詞、完整鏡頭、相對附件與已核對的驗收資料', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(examples, file), path.join(root, file));

  const review = path.join(root, 'review take');
  fs.mkdirSync(review);
  const clip = path.join(review, 'take.mp4');
  fs.copyFileSync(new URL('./fixtures/one-frame.mp4', import.meta.url), clip);
  const sha = createHash('sha256').update(fs.readFileSync(clip)).digest('hex');
  const auditFile = path.join(review, 'audit.json');
  const audit = {
    shotId: 'EP01-001', actualDuration: 1, clipSha256: sha, status: 'pass',
    order: [], events: [{ id: 'turn', at: .2, observed: .3 }],
  };
  fs.writeFileSync(auditFile, JSON.stringify(audit));
  fs.writeFileSync(path.join(root, '劇本.md'), '# 第一集\n這是測試 </script>\n# 第二集\n其他內容');
  const manifest = path.join(root, 'EP01-workbench.json');
  const build = (...args) => spawnSync(process.execPath, [cli, 'bible.json', 'EP01.json', ...args], { cwd: root, encoding: 'utf8' });
  const planFile = path.join(root, 'plan.json');
  const page = path.join(root, 'out', 'EP01-workbench.html');

  const first = build('--workbench', '--production-plan', planFile);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(fs.existsSync(page));
  fs.writeFileSync(manifest, JSON.stringify({
    openShot: 'EP01-001',
    documents: { script: { file: '劇本.md', heading: '# 第一集' } },
    shots: { 'EP01-001': { takes: [{ id: 'a', label: '試片 01', clip: 'review take/take.mp4', audit: 'review take/audit.json' }] } },
  }));
  const auto = build();
  assert.equal(auto.status, 0, auto.stdout + auto.stderr);
  const html = fs.readFileSync(page, 'utf8');
  const encoded = /<script type="application\/json" id="data">([^<]+)<\/script>/.exec(html)[1];
  const data = JSON.parse(encoded);
  assert.match(data.docs[0].text, /<\/script>/);
  assert.doesNotMatch(data.docs[0].text, /其他內容/);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  assert.deepEqual(data.shots.map((shot) => shot.id), plan.shots.map((shot) => shot.id));
  assert.deepEqual(data.shots[0].prompts[0].task.prompts, plan.tasks.find((task) => task.id === plan.shots[0].video).prompts);
  assert.equal(data.shots[0].takes[0].clip, '../review%20take/take.mp4');
  assert.equal(data.shots[0].takes[0].status, '試片');
  assert.equal(data.shots[0].takes[0].audit.events[0].observed, .3);

  fs.writeFileSync(auditFile, JSON.stringify({ ...audit, clipSha256: 'wrong' }));
  const invalid = build();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stdout + invalid.stderr, /驗收附件摘要不符/);
  assert.equal(fs.readFileSync(page, 'utf8'), html);
  assert.equal(build('--check-only').status, 0);
});
