import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const nantianmen = path.join(fixtures, 'nantianmen');
const asset = 'gpt-image-duel-reference.png';

function command(script, args, cwd) {
  const result = spawnSync(process.execPath, [path.join(skill, 'scripts', script), ...args], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return { ...result, output: result.stdout + result.stderr };
}

function project(t, source, { layout = false, files = fs.readdirSync(source) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-nantianmen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const shared = layout ? path.join(dir, 'storyboard', 'shared') : dir;
  const episodeDir = layout ? path.join(dir, 'storyboard', 'episodes', 'EP01') : dir;
  const episodeSource = layout ? path.join(episodeDir, 'source') : dir;
  const out = path.join(episodeDir, 'out');
  for (const folder of [shared, episodeSource]) fs.mkdirSync(folder, { recursive: true });
  for (const file of files) {
    const target = ['bible.json', 'director-plan.md'].includes(file) ? shared : episodeSource;
    fs.copyFileSync(path.join(source, file), path.join(target, file));
  }
  const biblePath = path.join(shared, 'bible.json');
  const episodePath = path.join(episodeSource, 'EP01.json');
  const planPath = layout ? path.join(out, 'production', 'EP01.json') : path.join(out, 'plan.json');
  const finalPath = path.join(out, layout ? 'storyboard_final.md' : 'EP01-storyboard_final.md');
  const build = (...args) => command('build_storyboard.mjs', [biblePath, episodePath, ...args], dir);
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value), 'utf8');
  return { dir, biblePath, episodePath, planPath, finalPath, layout, build, read, write };
}

function buildPlan(project) {
  const result = project.layout ? project.build() : project.build('--production-plan', project.planPath);
  assert.equal(result.status, 0, result.output);
  return project.read(project.planPath);
}

function promptBlocks(markdown) {
  return [...markdown.matchAll(/^(`{3,})text\n([\s\S]*?)\n\1(?=\n|$)/gmu)].map(match => match[2]);
}

function groupShots(prompt) {
  const headers = [...prompt.matchAll(/^\d+(?:\.\d+)?–\d+(?:\.\d+)?s\s*[|｜]\s*(EP01-\d{3})\b/gmu)];
  return new Map(headers.map((header, index) => [header[1], prompt.slice(header.index, headers[index + 1]?.index)]));
}

function at(prompt, seconds) {
  const time = String(seconds).replace('.', '\\.');
  const label = new RegExp(`^\\s*${time}s\\s*[|｜]\\s*([^\\n]+)`, 'mu');
  const match = prompt.match(label);
  assert.ok(match, `missing ${seconds}s beat in:\n${prompt}`);
  return match[1];
}

test('南天門七鏡與 G01 重建保留同一動作、組內秒數、取景與素材', t => {
  const working = project(t, nantianmen, { layout: true });
  // The builder resolves the external reference by name. No image generation is necessary.
  fs.copyFileSync(path.join(fixtures, 'one-frame.png'), path.join(working.dir, asset));
  const plan = buildPlan(working);
  const bible = working.read(working.biblePath);
  const episode = working.read(working.episodePath);
  const durations = [3, 4, 3, 5, 3, 5, 5];
  const ids = durations.map((_, index) => `EP01-00${index + 1}`);
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const videos = plan.shots.map(shot => tasks.get(shot.video));
  assert.deepEqual(plan.shots.map(shot => shot.id), ids);
  assert.deepEqual(plan.shots.map(shot => shot.duration), durations);
  assert.deepEqual(videos.map(task => task.duration), durations);
  assert.deepEqual(plan.shots.map(shot => shot.videoInputMode), ids.map(() => 'reference'));

  assert.equal(plan.merges.length, 1);
  const [group] = plan.merges;
  const merged = tasks.get(group.video);
  assert.equal(group.id, 'G01');
  assert.deepEqual([group.duration, group.generatedDuration, merged.duration], [28, 28, 28]);
  const boundaries = [0, 3, 7, 10, 15, 18, 23, 28];
  assert.deepEqual(group.shots, ids.map((id, index) => ({ id, start: boundaries[index], end: boundaries[index + 1] })));

  for (const video of [...videos, merged]) {
    assert.deepEqual(video.inputs.map(input => input.role), ['reference']);
    const [input] = video.inputs;
    assert.equal(tasks.get(input.taskId).sourceFile, asset);
    assert.ok(input.use.zh.length, video.id);
    const template = plan.referenceTemplates[video.id];
    assert.deepEqual(template.inputs, [input.taskId]);
    assert.equal(template.prompts.zh.replace('{{ref:1}}', '@图1'), video.prompts.zh);
    assert.equal(video.nativeAudio, true, video.id);
  }

  const mergedPrompt = merged.prompts.zh;
  const segments = groupShots(mergedPrompt);
  assert.deepEqual([...segments.keys()], ids);
  for (const index of [1, 3, 4, 5]) assert.match(segments.get(ids[index]).split('\n')[0], /硬切/u);
  assert.match(segments.get(ids[2]).split('\n')[0], /轉場：動作剪輯/u);
  assert.match(segments.get(ids[6]).split('\n')[0], /轉場：聲音延後/u);
  const shared = mergedPrompt.slice(0, mergedPrompt.indexOf(segments.get(ids[0])));
  const room = bible.scenes[0].ambient_sound.replace(/[。.]$/u, '');
  assert.ok(shared.includes(room), '主聲床供整組沿用');
  assert.equal(mergedPrompt.split(room).length - 1, 1, '共用聲床只交代一次');
  for (const character of bible.characters) {
    const height = character.stature.match(/[一二三四五六七八九十百〇零兩两\d]+厘米/u)?.[0];
    assert.ok(height, `${character.id} 設定有可核對的身高`);
    assert.ok(mergedPrompt.split(height).length - 1 <= 1, `${character.id} 身高不逐鏡重複`);
    assert.ok(mergedPrompt.split(character.look).length - 1 <= 1, `${character.id} 外貌不逐鏡重複`);
    assert.doesNotMatch(videos[0].prompts.zh, new RegExp(height, 'u'));
    assert.ok(!videos[0].prompts.zh.includes(character.look), `${character.id} 已由普通參考圖辨識`);
  }
  for (const index of [2, 4]) {
    const shot = episode.shots[index];
    const segment = segments.get(shot.id);
    const use = shot.video_inputs.references[0].use.replace(/[。.]$/u, '');
    assert.ok(shared.includes(shot.id) && shared.includes(use), `${shot.id} 保留該鏡素材用途`);
    assert.doesNotMatch(videos[index].prompts.zh, /云海|雲海/u);
    assert.doesNotMatch(segment, /云海|雲海/u);
    assert.ok(videos[index].prompts.zh.includes(shot.palette), `${shot.id} 仍有指定的局部色彩`);
  }

  const [opening, firstHit, boot, recover, glance, secondHit, ending] = ids.map(id => segments.get(id));
  assert.match(opening, /门阶/u);
  assert.match(opening, /云桥/u);
  assert.match(opening, /湿靴触地响起.{0,20}才开始缓推/u);

  const firstImpact = at(videos[1].prompts.zh, 2);
  assert.equal(at(firstHit, 5), firstImpact, '002 的同一動作從鏡內 2 秒移到合併第 5 秒');
  assert.match(firstImpact, /碰.{0,20}旧铜箍/u);
  assert.match(firstImpact, /金铁/u);
  assert.match(firstImpact, /火星|火花/u);
  assert.match(firstImpact, /两人肩甲.{0,8}沉.{0,12}左肩.{0,8}(?:低|沉)/u);
  assert.match(firstHit, /同一次撞击的颤鸣留到镜头结束/u);
  assert.match(boot, /余响|余音|尾音/u);
  assert.match(boot, /向(?:画面?)?左滑半步/u);
  assert.match(boot, /水痕|水纹|积水/u);
  assert.doesNotMatch(boot, /黑甲魔将|短角|眼神|全身/u);
  assert.match(boot, /(?:刻纹|云纹).{0,12}(?:骤停|止住)|(?:停|止).{0,12}(?:刻纹|云纹)/u);
  assert.match(recover, /后脚.{0,20}(?:抵|承重)|脚跟.{0,20}(?:抵|承重)/u);
  assert.match(recover, /肩背.{0,16}顶|顶.{0,16}银枪/u);
  assert.match(recover, /摄影机跟着肩背抬起.{0,11}向右小移.{0,18}交点露/u);
  assert.match(recover, /摩擦|刮响|擦出.{0,8}干响/u);
  assert.match(recover, /魔将前倾.{0,12}回/u);

  assert.match(glance, /视线先落.{0,16}交刃/u);
  assert.match(glance, /抬眼.{0,30}短鼻息/u);
  assert.match(glance, /肩甲|短角/u);
  assert.doesNotMatch(glance, /两将脚下|靴跟|眉骨高|肩背厚实|一百九十/u);
  assert.match(glance, /分开一掌|相距一掌/u);
  assert.ok(glance.includes(episode.shots[4].ambient_sound.replace(/[。.]$/u, '')), '過肩時壓低聲床');

  const finalImpact = at(videos[5].prompts.zh, 2);
  assert.equal(at(secondHit, 20), finalImpact, '006 的同一動作從鏡內 2 秒移到合併第 20 秒');
  assert.match(secondHit, /起幅[^\n]*(?:(?:相隔|相距|分开)一掌|一掌之隔)/u);
  assert.doesNotMatch(secondHit.slice(0, secondHit.indexOf(finalImpact)), /拉遠|拉远|后拉/u);
  assert.match(finalImpact, /硬碰|相击|交击/u);
  assert.match(finalImpact, /金铁/u);
  assert.match(finalImpact, /短闪|反光/u);
  assert.match(finalImpact, /后拉|拉远/u);
  assert.match(secondHit, /水雾.{0,30}扫|扫.{0,12}水雾/u);
  assert.match(secondHit, /裂(?:出|开)|窄缝/u);
  assert.match(ending, /裂缝|窄缝/u);
  assert.match(ending, /重新站稳以后.{0,12}拉远/u);
  assert.match(ending, /白玉柱.{0,14}三重屋顶/u);
  assert.match(ending, /风.{0,24}(?:回|前景)|(?:回|前景).{0,24}风/u);

  const markdown = fs.readFileSync(working.finalPath, 'utf8');
  assert.deepEqual(promptBlocks(markdown), [...videos, merged].map(task => task.prompts.zh));
  assert.match(markdown, /0–3 秒 EP01-001.*23–28 秒 EP01-007/u);
  assert.match(markdown, /reference · gpt-image-duel-reference\.png/u);
  const output = path.join(working.dir, 'delivery', 'storyboard_final.md');
  const result = command('export_storyboard_final.mjs', [working.planPath, '--out', output]);
  assert.equal(result.status, 0, result.output);
  assert.equal(fs.readFileSync(output, 'utf8'), markdown);
});

test('前鏡加半秒時，原鏡內錨點不動，合併錨點跟著位移', t => {
  const working = project(t, nantianmen);
  fs.copyFileSync(path.join(fixtures, 'one-frame.png'), path.join(working.dir, asset));
  const episode = working.read(working.episodePath);
  episode.shots[0].duration += 0.5;
  working.write(working.episodePath, episode);
  const plan = buildPlan(working);
  const [group] = plan.merges;
  const merged = plan.tasks.find(task => task.id === group.video);
  const segments = groupShots(merged.prompts.zh);
  assert.equal(group.duration, 28.5);
  for (const [id, timestamp] of [['EP01-002', 5.5], ['EP01-006', 20.5]]) {
    const single = plan.tasks.find(task => task.shotId === id && task.stage === 'video');
    assert.equal(at(segments.get(id), timestamp), at(single.prompts.zh, 2));
  }
});

test('普通參考明示角色才省略固定外貌，近景預設只保留可見環境', t => {
  const working = project(t, nantianmen);
  fs.copyFileSync(path.join(fixtures, 'one-frame.png'), path.join(working.dir, asset));
  const bible = working.read(working.biblePath);
  const episode = working.read(working.episodePath);
  const opening = episode.shots[0];
  const [reference] = opening.video_inputs.references;
  reference.name = '南天门场景参考';
  reference.use = '场地与光向';
  delete reference.subjects;
  bible.scenes[0].ambient = '屋檐向下滴水';
  opening.bg = '一扇窗与没有檐口的白玉墙面';
  delete opening.ambient;
  episode.shots[1].bg = '带屋檐的双柱和门阶';
  delete episode.shots[1].ambient;
  for (const index of [2, 4]) {
    delete episode.shots[index].palette;
    delete episode.shots[index].ambient;
  }
  working.write(working.biblePath, bible);
  working.write(working.episodePath, episode);
  const result = working.build('--production-plan', working.planPath);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /EP01-001[^\n]*看不到「屋簷」/u);
  assert.doesNotMatch(result.output, /EP01-00[235][^\n]*看不到「屋簷」/u);
  let plan = working.read(working.planPath);
  const video = id => plan.tasks.find(task => task.shotId === id && task.stage === 'video');
  for (const character of bible.characters) assert.ok(video('EP01-001').prompts.zh.includes(character.look));
  assert.match(video('EP01-002').prompts.zh, /屋檐向下滴水/u);
  for (const id of ['EP01-003', 'EP01-005']) assert.doesNotMatch(video(id).prompts.zh, /云海|雲海|屋檐向下滴水/u);
  assert.match(video('EP01-003').prompts.zh, /同一层高空风跨切延续/u);
  assert.match(video('EP01-005').prompts.zh, /同一层高空风压成极轻/u);

  opening.video_inputs = { mode: 'text' };
  working.write(working.episodePath, episode);
  plan = buildPlan(working);
  for (const character of bible.characters) assert.ok(video('EP01-001').prompts.zh.includes(character.look));
  assert.deepEqual(video('EP01-001').inputs, []);
  assert.doesNotMatch(video('EP01-001').prompts.zh, /@图1/u);
});

test('video_beats 拒絕不完整或超過入剪區間的拍點', async t => {
  const working = project(t, nantianmen);
  const original = working.read(working.episodePath);
  for (const [name, beats, message] of [
    ['空陣列', [], /非空的節拍清單/u],
    ['非物件', ['動作'], /每個節拍要填/u],
    ['空文字', [{ at: 1, text: '' }], /text 必填/u],
    ['正文另寫秒數', [{ at: 1, text: '1s | 掌心攤開。' }], /時間只填在 at/u],
    ['成片長度終點', [{ at: 4, text: '掌心攤開。' }], /不含終點/u],
    ['微秒以下精度', [{ at: 0.0000001, text: '掌心攤開。' }], /小數最多六位/u],
    ['倒序時間', [{ at: 2, text: '掌心攤開。' }, { at: 1, text: '視線移開。' }], /按鏡內時間排列/u],
  ]) {
    await t.test(name, () => {
      const altered = structuredClone(original);
      altered.shots[1].video_beats = beats;
      working.write(working.episodePath, altered);
      const result = working.build('--check-only');
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.output, message);
    });
  }
  await t.test('非影片鏡頭', () => {
    const altered = structuredClone(original);
    delete altered.merges;
    altered.shots[1].render = '靜幀';
    altered.shots[1].video_inputs = { mode: 'still', first: { use: '固定起幅' } };
    working.write(working.episodePath, altered);
    const result = working.build('--check-only');
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /僅用於生成影片的鏡頭/u);
  });
  await t.test('參考圖指向本鏡以外的造型', () => {
    const altered = structuredClone(original);
    altered.shots[0].video_inputs.references[0].subjects = ['C01-other'];
    working.write(working.episodePath, altered);
    const result = working.build('--check-only');
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /subjects 請填圖像可辨識且在本鏡 cast 的造型 ID/u);
  });
  await t.test('聲音參考不能綁定造型', () => {
    const altered = structuredClone(original);
    altered.shots[0].video_inputs.references[0].file = 'sample.wav';
    working.write(working.episodePath, altered);
    const result = working.build('--check-only');
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /subjects 請填圖像可辨識且在本鏡 cast 的造型 ID/u);
  });
});

test('舊專案可匯出無合併段和指定語言，保留專用首尾幀與原字節', t => {
  const working = project(t, path.join(exampleRoot, 'en-action'), { files: ['bible.json', 'EP01.json'] });
  const episode = working.read(working.episodePath);
  delete episode.merges;
  working.write(working.episodePath, episode);
  const plan = buildPlan(working);
  const shot = plan.shots.find(item => item.firstFrame && item.tailFrame);
  assert.ok(shot, '舊樣例含專用首尾幀');
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const video = tasks.get(shot.video);
  assert.deepEqual(video.inputs.slice(0, 2).map(input => input.role), ['first_frame', 'last_frame']);
  // Exercise exact copying when a task has an embedded fence, CRLF and a trailing newline.
  video.prompts.en += '\r\n```\r\nPrompt content can contain a fence.\r\n```\r\n';
  video.negativePrompts.en = 'smeared lettering\n';
  working.write(working.planPath, plan);
  const result = command('export_storyboard_final.mjs', [working.planPath, '--lang', 'en']);
  assert.equal(result.status, 0, result.output);
  assert.match(result.stdout, /# EP01 · Final storyboard/u);
  assert.match(result.stdout, /first_frame[^\n]*\n\d+\. last_frame/u);
  assert.doesNotMatch(result.stdout, /## Merged clips/u);
  const blocks = promptBlocks(result.stdout);
  assert.ok(blocks.includes(video.prompts.en));
  assert.ok(blocks.includes(video.negativePrompts.en));
  assert.ok(blocks.includes(tasks.get(shot.firstFrame).prompts.en));
  assert.ok(blocks.includes(tasks.get(shot.tailFrame).prompts.en));
  const unavailable = command('export_storyboard_final.mjs', [working.planPath, '--lang', 'zh']);
  assert.notEqual(unavailable.status, 0);
  assert.match(unavailable.stderr, /可用語言：en/u);
  const existing = fs.readFileSync(working.planPath, 'utf8');
  const overwrite = command('export_storyboard_final.mjs', [working.planPath, '--out', working.planPath]);
  assert.notEqual(overwrite.status, 0);
  assert.equal(fs.readFileSync(working.planPath, 'utf8'), existing);
});
