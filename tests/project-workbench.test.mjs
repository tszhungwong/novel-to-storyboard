import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { loadWorkbench } from '../skills/novel-to-storyboard/scripts/project_workbench.mjs';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const cli = path.join(skill, 'scripts/build_storyboard.mjs');
const examples = path.join(skill, 'examples');

test('工作台閱讀器的分幕劇本場次行號以截取後的原文計算', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-reader-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const heading = '## 第 1 集｜測試';
  const excerpt = heading + '\n\n1-1　夜．內．案前\n△ 小滿停下。';
  fs.writeFileSync(path.join(root, '劇本.md'), '# 第一幕\n\n' + excerpt + '\n## 第 2 集｜後續\n2-1　夜．外．雨巷');
  fs.writeFileSync(path.join(root, 'EP01-workbench.json'), JSON.stringify({ documents: { script: { file: '劇本.md', heading } } }));
  const workbench = loadWorkbench(path.join(root, 'EP01.json'), 'EP01', [], path.join(root, 'out'), assert.fail);
  assert.equal(workbench.docs[0].text, excerpt);
  assert.deepEqual(workbench.docs[0].sceneLines, [3]);
});

test('工作台從 performance/ 讀表演稿，並支援舊版中文路徑', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-performance-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(examples, file), path.join(root, file));
  const english = path.join(root, 'performance', 'EP01-performance.md');
  const legacy = path.join(root, '表演稿', 'EP01-表演稿.md');
  for (const file of [english, legacy]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '# EP01 表演稿\n' + path.basename(file));
  }
  function performance() {
    const run = spawnSync(process.execPath, [cli, 'bible.json', 'EP01.json', '--workbench'], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const html = fs.readFileSync(path.join(root, 'out', 'EP01-workbench.html'), 'utf8');
    const data = JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(html)[1]);
    return data.docs.find((doc) => doc.id === 'performance');
  }
  const latest = performance();
  assert.match(latest.text, /EP01-performance\.md/);
  assert.equal(latest.url, '../performance/EP01-performance.md');
  fs.unlinkSync(english);
  const old = performance();
  assert.match(old.text, /EP01-表演稿\.md/);
  assert.equal(decodeURIComponent(old.url), '../表演稿/EP01-表演稿.md');
});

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
  fs.writeFileSync(path.join(root, '劇本.md'), ['# EP01 第一集', '## 第 1 場 客廳', '△ 這是測試 </script>',
    '[VO] 旁白：那封信，在桌上放了三天。她不敢拆。', '[OS] 陳嶼：你還沒拆？',
    '林晚：我怕裡面寫的是真的。', '[VO] 旁白：過了很久，她把信推了過去。', '# EP02 第二集', '其他內容'].join('\n'));
  const manifest = path.join(root, 'EP01-workbench.json');
  const build = (...args) => spawnSync(process.execPath, [cli, 'bible.json', 'EP01.json', ...args], { cwd: root, encoding: 'utf8' });
  const planFile = path.join(root, 'plan.json');
  const page = path.join(root, 'out', 'EP01-workbench.html');

  const first = build('--workbench', '--production-plan', planFile);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(fs.existsSync(page));
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const firstFrame = plan.shots[0].firstFrame;
  fs.writeFileSync(path.join(review, 'first.png'), Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=', 'base64'));
  fs.writeFileSync(manifest, JSON.stringify({
    openShot: 'EP01-001',
    documents: { script: { file: '劇本.md', heading: '# EP01 第一集' } },
    assets: { [firstFrame]: 'review take/first.png' },
    shots: { 'EP01-001': { takes: [{ id: 'a', label: '試片 01', clip: 'review take/take.mp4', audit: 'review take/audit.json' }] } },
  }));
  const auto = build();
  assert.equal(auto.status, 0, auto.stdout + auto.stderr);
  const html = fs.readFileSync(page, 'utf8');
  const encoded = /<script type="application\/json" id="data">([^<]+)<\/script>/.exec(html)[1];
  const data = JSON.parse(encoded);
  assert.match(data.docs[0].text, /<\/script>/);
  assert.doesNotMatch(data.docs[0].text, /其他內容/);
  assert.deepEqual(data.shots.map((shot) => shot.id), plan.shots.map((shot) => shot.id));
  assert.deepEqual(data.shots[0].prompts[0].task.prompts, plan.tasks.find((task) => task.id === plan.shots[0].video).prompts);
  const imageTasks = plan.tasks.filter(({ stage, media }) =>
    ['asset', 'setup', 'first_frame', 'last_frame'].includes(stage) && (!media || media === 'image'));
  assert.deepEqual(data.library.map(({ id, prompts }) => [id, prompts]), imageTasks.map(({ id, prompts }) => [id, prompts]));
  assert.deepEqual(data.shots[0].frameAssets[0], { label: '首幀', id: firstFrame });
  assert.equal(data.library.find(({ id }) => id === firstFrame).image, '../review%20take/first.png');
  assert.match(html, /data-view="asset-library">資產素材/);
  assert.equal(data.shots[0].takes[0].clip, '../review%20take/take.mp4');
  assert.equal(data.shots[0].takes[0].status, '試片');
  assert.equal(data.shots[0].takes[0].audit.events[0].observed, .3);

  const code = fs.readFileSync(path.join(skill, 'scripts/workbench/workbench.js'), 'utf8');
  const labels = /const reviewLabels = \{[\s\S]*?\};/.exec(code)[0];
  const view = code.slice(code.indexOf('function showReview()'), code.indexOf('function showDetail()'));
  const renderStatus = (status, eventStatus) => {
    const rendered = [];
    const element = (tag, text, style) => ({ text, style, append() {}, setAttribute() {} });
    vm.runInNewContext(labels + '\n' + view + '\nshowReview();', {
      activeTake: () => ({ audit: status ? { status, url: '', events: [{ id: 'lift', label: '抬手', status: eventStatus }], order: [] } : null }),
      detail: { append: (...nodes) => rendered.push(...nodes) },
      el: element, link: element, button: element, listItems() {},
      state: { shot: { id: 'EP01-001', acceptance: [], review: { events: [{ id: 'lift', at: .2, frame: '抬手' }] } } },
      savedNotes: [], episodeNotes: () => [],
    });
    return rendered;
  };
  const pending = renderStatus('unreviewed', 'unreviewed');
  assert.ok(pending.some(node => node.text === '登記的聲畫檢查待驗' && node.style === 'pending'));
  assert.ok(pending.some(node => node.text === '待標記｜抬手'));
  assert.ok(renderStatus('fail', 'seen').some(node => node.text === '登記的聲畫檢查未通過' && node.style === 'fail'));
  assert.ok(renderStatus('fail', 'missing').some(node => node.text === '實測未出現｜抬手' && node.style === 'fail'));
  assert.ok(renderStatus().some(node => node.text === '待補這版試片的聲畫驗收單' && node.style === 'pending'));
  assert.ok(renderStatus('pass', 'seen').some(node => node.text === '登記的聲畫檢查已通過' && node.style === 'pass'));

  const config = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  config.shots['EP01-001'].takes[0].status = '已採用';
  fs.writeFileSync(manifest, JSON.stringify(config));
  fs.writeFileSync(auditFile, JSON.stringify({ ...audit, status: 'unreviewed' }));
  const conflict = build();
  assert.equal(conflict.status, 0, conflict.stdout + conflict.stderr);
  assert.match(conflict.stdout, /聲畫驗收還不能支持採用/);
  const unresolvedHtml = fs.readFileSync(page, 'utf8');
  const unresolved = JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(unresolvedHtml)[1]);
  assert.equal(unresolved.shots[0].takes[0].status, '試片');

  fs.writeFileSync(auditFile, JSON.stringify({ ...audit, clipSha256: 'wrong' }));
  const invalid = build();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stdout + invalid.stderr, /驗收附件摘要不符/);
  assert.equal(fs.readFileSync(page, 'utf8'), unresolvedHtml);
  assert.equal(build('--check-only').status, 0);
  assert.equal(build('--check-only', '--workbench').status, 1);

  fs.unlinkSync(clip);
  fs.unlinkSync(path.join(review, 'first.png'));
  fs.unlinkSync(path.join(root, '劇本.md'));
  const blocked = build();
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(blocked.stdout, /劇本\.md：無法核對正式台詞/);
  assert.equal(fs.readFileSync(page, 'utf8'), unresolvedHtml);
  const bindings = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  delete bindings.documents.script;
  fs.writeFileSync(manifest, JSON.stringify(bindings));
  const missing = build();
  assert.equal(missing.status, 0, missing.stdout + missing.stderr);
  assert.match(missing.stdout, /找不到工作台附件 review take\/take\.mp4/);
  assert.match(missing.stdout, /找不到工作台附件 review take\/first\.png/);
  assert.ok(fs.existsSync(path.join(root, 'out/EP01-storyboard.md')));
  const updated = JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(fs.readFileSync(page, 'utf8'))[1]);
  assert.equal(updated.docs[0].text, undefined);
  assert.equal(updated.shots[0].takes[0].clip, null);
  assert.equal(updated.shots[0].takes[0].audit, null);
  assert.deepEqual(updated.shots[0].takes[0].missing, ['影片']);
  assert.equal(updated.library.find(({ id }) => id === firstFrame).image, null);
});

test('工作台依試片保留實送提示詞、模型及掛圖次序，拒用其他影片的送件紀錄', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-submissions-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['bible.json', 'EP01.json']) fs.copyFileSync(path.join(examples, name), path.join(root, name));
  const shotId = 'EP01-002';
  const takes = ['one-frame.mp4', 'signal.mp4'].map((fixture, i) => {
    const clip = i + '.mp4';
    const submission = i + '.json';
    fs.copyFileSync(new URL('./fixtures/' + fixture, import.meta.url), path.join(root, clip));
    const clipSha256 = createHash('sha256').update(fs.readFileSync(path.join(root, clip))).digest('hex');
    const request = {
      provider: '試片平台', model: 'model-' + i, prompt: ' 試片原文 ' + i + '\n</script>\n',
      attachments: [
        { role: 'first_frame', label: '試片首幀', referenceId: 'frame-' + i },
        { role: 'reference_image', label: '取景參考', referenceId: 'angle-' + i },
      ],
    };
    if (i) request.attachments.reverse();
    fs.writeFileSync(path.join(root, submission), JSON.stringify({ schemaVersion: 1, shotId, clipSha256, request,
      ...(i ? { revision: { fromTake: 'take-0', changes: ['先掛取景參考'] } } : {}) }));
    return { id: 'take-' + i, label: '試片 ' + i, clip, submission };
  });
  const manifest = { openShot: shotId, shots: { [shotId]: { takes } } };
  const manifestFile = path.join(root, 'EP01-workbench.json');
  const build = (...args) => spawnSync(process.execPath, [cli, 'bible.json', 'EP01.json', ...args], { cwd: root, encoding: 'utf8' });
  const load = () => {
    const page = fs.readFileSync(path.join(root, 'out', 'EP01-workbench.html'), 'utf8');
    return JSON.parse(/<script type="application\/json" id="data">([^<]+)<\/script>/.exec(page)[1]).shots.find(shot => shot.id === shotId);
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const good = build();
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /錯誤 0、警告 0/);
  const shot = load();
  assert.deepEqual(shot.takes.map(take => take.submission.request.model), ['model-0', 'model-1']);
  assert.equal(shot.takes[1].submission.request.prompt, ' 試片原文 1\n</script>\n');
  const currentPrompts = shot.prompts[0].task.prompts;
  assert.ok(Object.keys(currentPrompts).length);
  assert.doesNotMatch(JSON.stringify(currentPrompts), /試片原文/);
  assert.deepEqual(shot.takes.map(take => take.submission.request.attachments.map(item => item.referenceId)),
    [['frame-0', 'angle-0'], ['angle-1', 'frame-1']]);
  assert.deepEqual(shot.takes[1].submission.revision, { fromTake: 'take-0', changes: ['先掛取景參考'] });
  assert.equal(shot.takes[1].submission.url, '../1.json');

  takes[0].submission = takes[1].submission;
  takes[1].submission = 'missing.json';
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const invalid = build();
  assert.equal(invalid.status, 0, invalid.stdout + invalid.stderr);
  assert.match(invalid.stdout, /送件紀錄與這版試片的鏡號或影片摘要不符/);
  assert.match(invalid.stdout, /找不到工作台附件 missing\.json/);
  for (const take of load().takes) {
    assert.equal(take.submission, undefined);
    assert.deepEqual(take.missing, ['送件紀錄']);
  }
});
