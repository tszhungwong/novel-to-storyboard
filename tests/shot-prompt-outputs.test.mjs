import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const builder = path.join(skill, 'scripts', 'build_storyboard.mjs');
const fixture = name => JSON.parse(fs.readFileSync(path.join(exampleRoot, name), 'utf8'));
const gesture = { zh: '她將信封懸在桌沿上方。', en: 'She holds the envelope over the edge.' };
const pose = { zh: '信封斜懸在指尖，右手尚未放開。', en: 'The tilted envelope balances on the fingertips.' };
const use = { zh: '控制放手前的指尖姿勢', en: 'the fingertip pose before release' };
const composition = { zh: '桌沿切過畫面右下角', en: 'the table edge crosses the lower right corner' };

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-prompts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = fixture('bible.json');
  const episode = fixture('EP01.json');
  const shot = episode.shots[1];
  episode.shots = [shot];
  shot.motion = gesture;
  shot.frame = composition;
  const b = path.join(dir, 'bible.json'), e = path.join(dir, 'EP01.json');
  const out = path.join(dir, 'out');
  const read = name => fs.readFileSync(path.join(out, name), 'utf8');
  function command(args) {
    fs.writeFileSync(b, JSON.stringify(bible));
    fs.writeFileSync(e, JSON.stringify(episode));
    return spawnSync(process.execPath, [builder, b, e, ...args], { encoding: 'utf8' });
  }
  function build() {
    const planFile = path.join(dir, 'plan.json');
    const run = command(['--production-plan', planFile]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
    const md = read('EP01-storyboard.md');
    const csv = read('EP01-shots.csv');
    return { plan, md, csv, headers: csv.split('\n')[0], messages: run.stdout + run.stderr,
      tasks: new Map(plan.tasks.map(task => [task.id, task])) };
  }
  function workbench() {
    const run = command(['--workbench-data', out]);
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  }
  return { dir, out, build, command, workbench, bible, episode, shot };
}

for (const [label, configured, expected] of [
  ['default', undefined, ['zh']], ['Chinese', ['zh'], ['zh']], ['English', ['en'], ['en']], ['both', ['zh', 'en'], ['zh', 'en']],
]) {
  test('reference video exports only the requested language (' + label + ')', t => {
    const p = project(t);
    p.bible.project.prompt_langs = configured;
    p.bible.project.video_mode = 'r2v';
    const { plan, md, headers, csv, tasks } = p.build();
    assert.deepEqual(plan.languages, expected);
    const shot = plan.shots[0], clip = tasks.get(shot.video);
    assert.equal(shot.firstFrame, null);
    assert.equal(shot.tailFrame, null);
    assert.equal(clip.kind, 'video_t2v');
    assert.ok(clip.inputs.length && clip.inputs.every(i => i.role === 'reference' && tasks.has(i.taskId)));
    assert.deepEqual(Object.keys(clip.prompts), expected);
    for (const task of plan.tasks) {
      for (const l of Object.keys(task.prompts)) assert.ok(expected.includes(l), task.id);
    }
    assert.doesNotMatch(headers, /首幀圖像提示詞|尾幀提示詞|關鍵幀圖像提示詞/);
    assert.doesNotMatch(md, /首幀圖像提示詞|尾幀提示詞|首幀製作用參考圖|^- 起點$|^- 驗收重點：/m);
    assert.match(headers, /驗收重點/);
    for (const l of expected) {
      assert.ok(clip.prompts[l].includes(gesture[l]));
      assert.ok(clip.prompts[l].toLowerCase().includes(composition[l]));
      assert.ok(md.includes(clip.prompts[l]));
      assert.ok(csv.includes(gesture[l]));
    }
    for (const l of ['zh', 'en'].filter(l => !expected.includes(l))) assert.ok(!csv.includes(gesture[l]));
    const wb = p.workbench();
    assert.deepEqual(wb.languages, expected);
    assert.deepEqual(wb.shots[0].frameAssets, []);
    assert.deepEqual(wb.shots[0].prompts.map(block => Object.keys(block.task.prompts)), [expected]);
  });
}

test('explicit text overrides i2v, with no ghost image tasks, headers or image-limit diagnostics', t => {
  const p = project(t);
  p.bible.project.prompt_limits = { image: { zh: 1 } };
  p.bible.project.ref_max = 1;
  p.shot.video_inputs = { mode: 'text' };
  delete p.shot.end;
  const { plan, tasks, md, headers, messages } = p.build();
  const shot = plan.shots[0];
  assert.equal(shot.firstFrame, null);
  assert.equal(shot.tailFrame, null);
  assert.deepEqual(plan.tasks.filter(t => t.shotId === shot.id).map(t => t.id), [shot.video]);
  assert.deepEqual(tasks.get(shot.video).inputs, []);
  assert.doesNotMatch(headers, /首幀圖像提示詞|尾幀提示詞|幀圖製作用參考圖|關鍵幀圖像提示詞/);
  assert.doesNotMatch(md, /首幀圖像提示詞|尾幀提示詞|首幀製作用參考圖/);
  assert.doesNotMatch(messages, /EP01-002：(?:參考圖模式下|首幀圖像提示詞|缺少 end（尾幀)/);
});

test('one named mid-action keyframe is attached and cited at its specified reference position', t => {
  const p = project(t);
  p.bible.project.prompt_langs = ['en'];
  p.shot.keyframes = [{ id: 'release', use, prompt: pose }];
  p.shot.video_inputs = { mode: 'reference', references: [
    { file: 'approved/paper.png', use: 'paper texture' }, { keyframe: 'release' },
  ] };
  const { plan, tasks, md, csv } = p.build();
  const shot = plan.shots[0], frame = shot.keyframes[0], task = tasks.get(frame.taskId), clip = tasks.get(shot.video);
  assert.deepEqual([shot.firstFrame, shot.tailFrame], [null, null]);
  assert.deepEqual(shot.keyframes, [{ id: 'release', use: { en: use.en }, taskId: shot.id + ':keyframe:release' }]);
  assert.equal(task.kind, 'image');
  assert.equal(task.stage, 'keyframe');
  assert.deepEqual(task.prompts, { en: pose.en });
  assert.equal(clip.inputs[1].taskId, task.id);
  assert.equal(clip.inputs[1].role, 'reference');
  assert.deepEqual(clip.inputs[1].use, { en: use.en });
  assert.deepEqual(plan.referenceTemplates[clip.id].inputs, clip.inputs.map(x => x.taskId));
  assert.match(clip.prompts.en, /image 2.*release.*fingertip pose/i);
  assert.ok(md.includes(task.prompts.en) && csv.includes(task.prompts.en));
  assert.ok(!md.includes(pose.zh) && !csv.includes(pose.zh));
  const wb = p.workbench();
  assert.ok(wb.shots[0].frameAssets.some(a => a.id === task.id));
  assert.ok(wb.shots[0].prompts.some(a => a.task.prompts.en === pose.en));
});

test('existing named images have no image prompt, and text-only shots can retain an editorial keyframe', t => {
  const p = project(t);
  p.shot.keyframes = [{ id: 'middle', use, file: 'approved/middle.png' }];
  p.shot.video_inputs = { mode: 'reference' };
  let output = p.build();
  let shot = output.plan.shots[0], frame = output.tasks.get(shot.keyframes[0].taskId);
  assert.equal(frame.kind, 'external');
  assert.equal(frame.sourceFile, 'approved/middle.png');
  assert.deepEqual(frame.prompts, {});
  assert.deepEqual(output.tasks.get(shot.video).inputs.map(i => i.taskId), [frame.id]);
  assert.doesNotMatch(output.headers, /圖像提示詞|尾幀提示詞/);
  assert.ok(output.md.includes('approved/middle.png'));
  p.shot.video_inputs.references = [{ file: 'guide.png', use: '鎖定照明' }];
  output = p.build();
  assert.deepEqual(output.tasks.get(shot.video).inputs.map(i => i.taskId), ['external:file:guide.png']);
  assert.deepEqual(output.plan.shots[0].keyframes, shot.keyframes);
  p.shot.video_inputs = { mode: 'text' };
  p.shot.keyframes = [{ id: 'middle', use, prompt: pose }];
  output = p.build();
  shot = output.plan.shots[0];
  assert.deepEqual(output.tasks.get(shot.video).inputs, []);
  assert.ok(output.tasks.get(shot.keyframes[0].taskId).prompts.zh.includes(pose.zh));
});

test('video and still overrides retain their actual inputs across a reference-mode project', t => {
  const p = project(t);
  p.bible.project.video_mode = 'r2v';
  p.bible.project.use_last_frame = false;
  p.shot.video_inputs = { mode: 'first_frame', first: { use: '起勢' } };
  const second = { ...p.shot, id: 'EP01-003', video_inputs: { mode: 'first_last', first: { file: 'keep.png', use: '起勢' }, last: { use: '收勢' } } };
  const still = { ...p.shot, id: 'EP01-004', render: '靜幀', video_inputs: { mode: 'still', first: { use: '停格' } } };
  const reuse = { ...p.shot, id: 'EP01-005', video_inputs: { mode: 'reuse', from: p.shot.id, use: '剪取前半' } };
  p.episode.shots.push(second, still, reuse);
  const { plan, tasks, md } = p.build();
  const [a, b, c, d] = plan.shots;
  assert.deepEqual(tasks.get(a.video).inputs.map(i => i.taskId), [a.firstFrame]);
  assert.equal(a.tailFrame, null);
  assert.deepEqual(tasks.get(b.video).inputs.map(i => i.taskId), [b.firstFrame, b.tailFrame]);
  assert.equal(tasks.get(b.firstFrame).kind, 'external');
  assert.equal(tasks.get(b.tailFrame).kind, 'image_edit');
  assert.deepEqual(tasks.get(c.video).inputs.map(i => i.taskId), [c.firstFrame]);
  assert.equal(tasks.get(c.firstFrame).kind, 'image');
  assert.deepEqual([d.firstFrame, d.tailFrame], [null, null]);
  assert.deepEqual(tasks.get(d.video).inputs.map(i => i.taskId), [a.video]);
  const secondBlock = md.split('### EP01-003\n')[1].split('### EP01-004\n')[0];
  assert.doesNotMatch(secondBlock, /首幀圖像提示詞/);
});

test('frame source dependencies survive merges and later shots, without attaching them to the source video', t => {
  const p = project(t);
  p.bible.project.video_mode = 'r2v';
  p.bible.project.use_last_frame = false;
  p.bible.project.video_ref_max = 12;
  p.bible.project.tool_limits.multi_shot_reference = true;
  const next = { ...p.shot, id: 'EP01-003', video_inputs: { mode: 'reference', references: [
    { asset: p.shot.id + ' 的尾幀圖', use: '手勢' },
  ] } };
  p.episode.shots.push(next);
  p.episode.merges = [{ id: 'pair', from: p.shot.id, to: next.id, why: '同景連戲', references: [
    { asset: next.id + ' 的首幀圖', use: '桌沿構圖' },
  ] }];
  const { plan, tasks } = p.build();
  const [a, b] = plan.shots;
  assert.equal(tasks.get(a.tailFrame).inputs[0].taskId, a.firstFrame);
  assert.ok(tasks.get(a.video).inputs.every(x => x.role === 'reference' && ![a.firstFrame, a.tailFrame].includes(x.taskId)));
  assert.equal(tasks.get(b.video).inputs[0].taskId, a.tailFrame);
  assert.equal(tasks.get(plan.merges[0].video).inputs[0].taskId, b.firstFrame);
  assert.equal(b.tailFrame, null);

  // 取消端點引用後，合併段依兩鏡的實際素材生成，保留中段姿勢與已定稿的檔案。
  p.shot.keyframes = [{ id: 'release', use, prompt: pose }];
  p.shot.video_inputs = { mode: 'reference', references: [{ keyframe: 'release' }] };
  next.video_inputs.references = [{ file: 'approved/edge.png', use: '桌沿的角度' }];
  delete p.episode.merges[0].references;
  const inferred = p.build();
  assert.ok(inferred.plan.shots.every(s => s.firstFrame === null && s.tailFrame === null));
  const merged = inferred.tasks.get(inferred.plan.merges[0].video);
  assert.deepEqual(merged.inputs.map(i => i.taskId), [p.shot.id + ':keyframe:release', 'external:file:' + path.normalize('approved/edge.png')]);
  assert.deepEqual(merged.inputs[0].use, { zh: p.shot.id + ' ' + use.zh });

  const approved = 'approved/release.png';
  p.shot.keyframes[0] = { id: 'release', use, file: approved };
  p.episode.merges[0].references = [
    { file: 'approved/./release.png', use: '交接位置' },
    { asset: p.shot.id + ' 關鍵幀 release', use: '手部輪廓' },
  ];
  const combined = p.build();
  const mergedWithFile = combined.tasks.get(combined.plan.merges[0].video);
  assert.deepEqual(mergedWithFile.inputs.map(i => i.taskId), merged.inputs.map(i => i.taskId));
  assert.match(mergedWithFile.inputs[0].use.zh, /交接位置.*手部輪廓.*EP01-002 控制放手前的指尖姿勢/);
});

test('keyframe definitions reject unknown ids, malformed sources and missing selected-language descriptions', t => {
  const p = project(t);
  p.bible.project.prompt_langs = ['zh', 'en'];
  p.shot.keyframes = [
    'release',
    { id: 'same', use, prompt: { zh: pose.zh } },
    { id: 'same', use, file: 'pose.mp4', prompt: pose },
    { id: 'hand', use: { zh: use.zh }, prompt: pose },
  ];
  p.shot.video_inputs = { mode: 'reference', references: [{ keyframe: 'other', use }] };
  const run = p.command(['--check-only']);
  assert.notEqual(run.status, 0);
  const messages = run.stdout + run.stderr;
  for (const expected of [/關鍵幀需填 id、用途 use/, /本鏡唯一/, /新製圖片只填 prompt/, /prompt 需以所選語言/, /use 需說明/, /對應本鏡 keyframes/]) assert.match(messages, expected);
  p.shot.keyframes = { id: 'hand', use, prompt: pose };
  const single = p.command(['--check-only']);
  assert.notEqual(single.status, 0);
  assert.match(single.stdout + single.stderr, /keyframes 請填本鏡實際要用的關鍵幀清單/);
});

test('changing languages and input mode drops old generated columns while retaining the shot history', t => {
  const p = project(t);
  p.bible.project.prompt_langs = ['zh', 'en'];
  p.shot.video_inputs = { mode: 'first_last', first: { use: 'open' }, last: { use: 'close' } };
  p.shot.keyframes = [{ id: 'release', use, prompt: pose }];
  const first = p.build();
  assert.match(first.headers, /關鍵幀圖像提示詞（English）/);
  const revised = first.csv.replace(/""(\r?\n)?$/, '"剪輯師核對過的版本"$1');
  assert.notEqual(first.csv, revised);
  fs.writeFileSync(path.join(p.out, 'EP01-shots.csv'), revised);
  p.bible.project.prompt_langs = ['zh'];
  p.shot.video_inputs = { mode: 'text' };
  delete p.shot.keyframes;
  const second = p.build();
  assert.match(second.csv, /剪輯師核對過的版本/);
  assert.doesNotMatch(second.headers, /English|首幀圖像提示詞|尾幀提示詞|關鍵幀|影片掛圖與用途/);
  assert.ok(!second.csv.includes(pose.en) && !second.csv.includes(pose.zh));
});

for (const language of ['zh', 'en']) {
  test('single-language prompts omit opposite-language fragments and preserve source dialogue (' + language + ')', t => {
    const p = project(t);
    const other = language === 'zh' ? 'en' : 'zh';
    const opposite = other === 'en' ? 'one-sided amber instructions' : '只給中文版本的琥珀色指示';
    const originalLine = other === 'en' ? 'NorthDock R7, wait.' : '北港七號，等一下。';
    p.bible.project.prompt_langs = [language];
    p.bible.project.audio_plan = '原生音訊';
    p.bible.project.video_suffix = { [other]: opposite };
    p.shot.palette = { [other]: opposite };
    p.shot.negative = { [other]: opposite };
    p.shot.post = { [other]: 'EDITOR-R7' };
    p.shot.line = { type: '對白', who: 'C01', text: { [other]: originalLine } };
    p.shot.video_inputs = { mode: 'reference', model: 'Kling 3.0 Pro', references: [
      { asset: 'NorthDock_R7', name: { [other]: opposite }, use },
    ] };
    const output = p.build();
    const clip = output.tasks.get(output.plan.shots[0].video);
    for (const task of output.plan.tasks) {
      for (const value of [...Object.values(task.prompts), ...Object.values(task.negativePrompts || {})]) {
        assert.ok(!value.includes(opposite), task.id);
      }
    }
    for (const template of Object.values(output.plan.referenceTemplates)) {
      assert.ok(!template.prompts[language].includes(opposite));
    }
    assert.equal(clip.model, 'Kling 3.0 Pro');
    assert.ok(clip.prompts[language].includes('NorthDock_R7'));
    assert.ok(clip.prompts[language].includes(originalLine));
    assert.ok(fs.readFileSync(path.join(p.out, 'EP01.srt'), 'utf8').includes(originalLine));
    assert.ok(output.csv.includes('EDITOR-R7'));
    p.shot.motion = { [other]: opposite };
    p.bible.project.style_lock = { [other]: opposite };
    const invalid = p.command(['--check-only']);
    assert.notEqual(invalid.status, 0);
    for (const field of [p.shot.id + '.motion', 'project.style_lock']) {
      assert.ok((invalid.stdout + invalid.stderr).includes(field + '：必填，缺少所選語言 ' + language));
    }
  });
}
