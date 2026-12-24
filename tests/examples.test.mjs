// 範例的產出要和 repo 裡的 out/ 一致：改了腳本卻忘了重跑範例，這裡會失敗。
// 失敗時照 PROJECT_MAP.md「重建範例」那一節的指令重跑範例，再把 out/ 一起提交。
// 執行：node --test（需要 Node 18 以上）
import { test } from 'node:test';
import { verifyEarlierReading, verifyUnmentioned } from './fixtures/verify-reading.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'plugin', 'shared', 'scripts', 'build_storyboard.mjs');
const TREATMENT = path.join(path.dirname(SCRIPT), 'write_director_treatment.mjs');
const N = path.join(ROOT, 'examples', 'novel-to-storyboard');
const O = path.join(ROOT, 'examples', 'story-to-script');
const TEA_HOUSE = path.join(N, 'creature-fx');
const REFERENCE_VIDEO = path.join(TEA_HOUSE, 'reference-video');

// 每個範例：名稱、設定檔、分鏡或分集表、repo 的 out/，以及選填的單集闡述來源。
const EXAMPLES = [
  ['examples/novel-to-storyboard', path.join(N, 'bible.json'), [path.join(N, 'EP01.json')], path.join(N, 'out')],
  ...['creature-fx', 'en-action', 'live-action'].map((x) => [`examples/novel-to-storyboard/${x}`, path.join(N, x, 'bible.json'), [path.join(N, x, 'EP01.json')], path.join(N, x, 'out')]),
  ['examples/novel-to-storyboard/multi-scene', path.join(N, 'multi-scene', 'bible.json'), ['series.json', 'EP01.json', 'EP02.json'].map((f) => path.join(N, 'multi-scene', f)), path.join(N, 'multi-scene', 'out')],
  ['examples/novel-to-storyboard/stamp-counter', path.join(N, 'stamp-counter', 'bible.json'), ['EP01.json', 'EP02.json', 'EP03.json'].map(f => path.join(N, 'stamp-counter', f)), path.join(N, 'stamp-counter/out')],
  ['examples/story-to-script', path.join(O, 'bible.json'), [path.join(O, 'series.json')], path.join(O, 'out')],
  ['creature-fx/reference-video', path.join(TEA_HOUSE, 'bible.json'), [path.join(REFERENCE_VIDEO, 'EP01.json')],
    path.join(REFERENCE_VIDEO, 'out'), path.join(REFERENCE_VIDEO, 'EP01-director-treatment.json')],
];
// Windows 的 git 可能把 .md 取出成 CRLF；比的是內容，不比換行符號
const norm = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n');

function compareOutputs(out, committed, generatedPage) {
  const files = dir => fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name !== generatedPage)
    .map(entry => entry.name).sort();
  const made = files(out);
  assert.deepEqual(made, files(committed), `輸出清單不一致：${committed}`);
  for (const file of made) {
    assert.equal(norm(fs.readFileSync(path.join(out, file))), norm(fs.readFileSync(path.join(committed, file))),
      `${path.join(committed, file)} 和腳本現在的產出不一樣；重跑這個範例，再把 out/ 一起提交`);
  }
}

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
    compareOutputs(out, committed);
  });
}

test('電影跨檔保留原場號與單場表演，劇集按故事及放映順序分開接戲', () => {
  const check = (tool, ...args) => {
    const r = spawnSync(process.execPath, [path.join(path.dirname(SCRIPT), tool), ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /\[警告\]/);
    return r.stdout;
  };
  const film = path.join(O, 'ferry-film');
  assert.match(check('check_script.mjs', film), /已寫第 36–38 場（3 場）/);
  assert.match(check('check_script.mjs', path.join(O, 'button-series')), /已寫第 1–3 集（3 集）/);
  assert.match(check('check_performance.mjs', path.join(film, '02_crossing.md'),
    path.join(ROOT, 'examples/script-to-performance/ferry-scene-38.md'), '--scene', '38'), /（1 場）/);
});

const pawnshop = path.join(N, 'pawnshop');
const shared = 'storyboard/shared';
const episodeDir = 'storyboard/episodes/EP01';
const source = `${episodeDir}/source`;
const bible = `${shared}/bible.json`;
const script = 'script/EP01-script.md';
const shots = `${source}/EP01.json`;

function copyPawnshop(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pawnshop-patterns-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(pawnshop, dir, { recursive: true, filter: f => path.basename(f) !== 'out' });
  const run = (script, ...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  return { dir, run, sharedOut: path.join(dir, shared, 'out'), out: path.join(dir, episodeDir, 'out') };
}

test('午夜當鋪：從標準目錄重建共用表、單集成品及含導演闡述的工作台', t => {
  const { run, sharedOut, out } = copyPawnshop(t);
  const preflight = path.join(path.dirname(SCRIPT), 'production_preflight.mjs');
  run(preflight, bible);
  run(SCRIPT, bible);
  run(TREATMENT, `${source}/EP01-director-treatment.json`);
  run(preflight, bible, 'EP01');
  run(SCRIPT, bible, shots, '--workbench');
  compareOutputs(sharedOut, path.join(pawnshop, shared, 'out'), 'workbench.html');
  compareOutputs(out, path.join(pawnshop, episodeDir, 'out'));
  const html = fs.readFileSync(path.join(sharedOut, 'workbench.html'), 'utf8');
  assert.match(html, /店一賣，債就清了。/);
  assert.match(html, /一片翹角的箱蓋/);
  const plan = path.join(out, 'production/EP01.json');
  const read = spawnSync(process.execPath, [path.join(path.dirname(SCRIPT), 'export_director_review.mjs'),
    plan, '--view', 'reader'], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stdout + read.stderr);
  assert.match(read.stdout, /3–6\.3s[\s\S]*新掌櫃，開張了。[\s\S]*7\.6–12s[\s\S]*貓……貓說話了？/);
  assert.doesNotMatch(read.stdout, /EP01|接班|雙人鏡|掌櫃是誰|待試片/);
  const readings = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/story-craft/gaze.json'), 'utf8'));
  assert.equal(new Set(readings.map(r => r.response.hash)).size, 2);
  const archive = JSON.parse(fs.readFileSync(path.join(ROOT,'tests/fixtures/story-craft/gaze-history.json'),'utf8'));
  const v2 = JSON.parse(fs.readFileSync(path.join(ROOT,'tests/fixtures/story-craft/gaze-v2.json'),'utf8'));
  const history = JSON.parse(fs.readFileSync(path.join(ROOT,'tests/fixtures/story-craft/gaze-v2-history.json'),'utf8'));
  const fresh = JSON.parse(fs.readFileSync(path.join(ROOT,'tests/fixtures/story-craft/gaze-v3.json'),'utf8'));
  const forecast=path.join(pawnshop,'script/forecast.json'), text=norm(read.stdout);
  assert.equal(archive.length,2);
  readings.forEach((record,i)=>verifyEarlierReading(t,plan,forecast,record,text,archive[i]));
  assert.equal(history.length,5);
  assert.equal(v2.length,5);
  v2.forEach((record,i)=>verifyEarlierReading(t,plan,forecast,record,text,history[i],i<4?'pending':'compared'));
  // The five 2.30 readers did not put the release relative to the final syllable.
  assert.equal(fresh.length,5);
  assert.equal(new Set([...readings,...v2,...fresh].map(r=>r.response.hash)).size,12);
  assert.equal(new Set([...readings,...v2,...fresh].map(r=>r.response.answer.trim())).size,12);
  // All five answers remain tied to the complete historical production file.
  // Replay each on that file and verify the unchanged reader and new edition separately.
  const earlierPlan=path.join(ROOT,'tests/fixtures/story-craft/gaze-v3-plan.json');
  for(const record of fresh){
    verifyUnmentioned(t,earlierPlan,forecast,record,text);
    assert.throws(()=>verifyUnmentioned(t,plan,forecast,record,text),/版本不符/);
  }
  const previous=JSON.parse(fs.readFileSync(earlierPlan,'utf8')),current=JSON.parse(fs.readFileSync(plan,'utf8'));
  // The archived reader file stays byte-identical. Construct the three new
  // asset references from that edition's exact prompts and their sole input.
  const studyPrefix='只用於辨認同一角色與造型，構圖、姿勢及分格依下文。';
  for(const id of ['asset:C01 頭像','asset:C01 表情組圖','asset:C02 表情組圖']){
    const old=previous.tasks.find(t=>t.id===id);
    const base=id.split(' ')[0]+'-a 設定圖';
    assert.deepEqual(old.inputs,[{role:'reference',taskId:base}]);
    assert.equal(previous.referenceTemplates[id],undefined);
    const zh=studyPrefix+old.prompts.zh;
    old.prompts.zh='圖1'+zh;
    previous.referenceTemplates[id]={inputs:[base],prompts:{zh:'{{ref:1}}'+zh}};
    assert.deepEqual(current.referenceTemplates[id],previous.referenceTemplates[id]);
  }
  // Every view of the woman in this group cuts above her shoes. Derive the
  // expected guide in each of the three copies without changing the archive.
  const mergedId='G01:merged-video', olderGroup=previous.tasks.find(t=>t.id===mergedId);
  for(const field of [olderGroup.prompts,olderGroup.referenceTemplates,previous.referenceTemplates[mergedId].prompts]){
    assert.equal(field.zh.split('長及小腿，黑布鞋。金眼胖黑貓').length,2);
    field.zh=field.zh.replace('長及小腿，黑布鞋。金眼胖黑貓','長及小腿。金眼胖黑貓');
  }
  const stripScope=s=>s.replaceAll('整句時窗，','').replaceAll('整句含停頓，','');
  const clean=(a,b)=>{
    assert.equal(a.length,b.length);
    for(const [i,t] of b.entries()){
      const old=a[i];
      assert.equal(t.id,old.id);
      for(const field of ['prompts','referenceTemplates'])if(t[field]?.zh)t[field].zh=stripScope(t[field].zh);
    }
  };
  assert.match(current.tasks.find(t=>t.id==='G01:merged-video').prompts.zh,/整句時窗，合併段起算 0\.3–2\.6 秒[\s\S]+整句含停頓，合併段起算 3\.4–5\.6 秒[\s\S]+整句時窗，合併段起算 8\.5–11\.2 秒/);
  clean(previous.tasks,current.tasks);
  assert.deepEqual(Object.keys(current.referenceTemplates).sort(),Object.keys(previous.referenceTemplates).sort());
  clean(Object.values(previous.referenceTemplates),Object.keys(previous.referenceTemplates).map(id=>current.referenceTemplates[id]));
  const oldPaper=previous.directorSupervision.paper;
  // The insert also depends on the group guide. Pin both sides of that change.
  assert.equal(oldPaper[2].screen.dependencies,'70324c3cc08c0254970fb1baf31633261812a250f870c55323d6852705fb4db5');
  assert.equal(current.directorSupervision.paper[2].screen.dependencies,'e8d7bf861c6471a28c658fde9b5e2c028357c45bccefa980157fcd63d6436ca3');
  for(const [i,r] of current.directorSupervision.paper.entries()){
    assert.equal(r.screen.status,'reviewed');
    assert.equal(r.screen.fingerprint,r.screen.reviewed);
    for(const field of ['fingerprint','reviewed','dependencies']){
      assert.notEqual(r.screen[field],oldPaper[i].screen[field]);
      assert.match(r.screen[field],/^[a-f0-9]{64}$/);
      delete r.screen[field];delete oldPaper[i].screen[field];
    }
  }
  for(const [i,r] of current.filmReview.rows.entries()){
    const prior=previous.filmReview.rows[i];
    assert.equal(r.id,prior.id);
    assert.notEqual(r.fingerprint,prior.fingerprint);
    assert.match(r.fingerprint,/^[a-f0-9]{64}$/);
    delete r.fingerprint;delete prior.fingerprint;
  }
  assert.deepEqual(current,previous);
});

test('午夜當鋪：保留短語仍禁止遲看、重演及掉換卡字次序，失敗不改送件檔', t => {
  const {dir, run, out} = copyPawnshop(t);
  run(TREATMENT, `${source}/EP01-director-treatment.json`);
  run(SCRIPT, bible, shots);
  const file = path.join(dir, shots);
  const src = fs.readFileSync(file, 'utf8');
  const plan = path.join(out, 'production/EP01.json');
  const good = fs.readFileSync(plan, 'utf8');
  const rows = JSON.parse(good).filmReview.rows;
  assert.deepEqual(rows.filter(r=>r.cue_after).map(r=>[r.id,r.start,r.end]), [
    ['look',4.4,4.8], ['resume',4.8,5.6], ['closed',5.6,6.1], ['release',6.1,6.3]
  ]);
  const gaze='抬眼望向黑貓的嘴';
  for (const [edit, expected] of [
    [([a,b])=>{ a.action=a.action.replace(gaze,'等待'); b.action+=gaze; }, /line.cues.*抬眼望向黑貓的嘴/],
    [([a])=>{ a.action+=gaze; }, /line.cues.*唯一/],
    [([a])=>{ a.action=a.action.replace(gaze,'等待'); }, /抬眼望向黑貓的嘴/],
    [([a])=>{ a.action='黑貓等她看定才接下半句，她'+gaze; }, /line.cues.*look/],
    [(_,events)=>{ events.find(r=>r.id==='look').until=2; }, /卡字時序衝突/],
    [(_,events)=>{ events.find(r=>r.id==='look').until=3.1; }, /整句台詞的時窗/]
  ]) {
    const ep=JSON.parse(src);
    edit(ep.shots[1].line.cues,ep.film_review);
    fs.writeFileSync(file,JSON.stringify(ep));
    const r=spawnSync(process.execPath,[SCRIPT,bible,shots],{cwd:dir,encoding:'utf8'});
    assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,expected);
    assert.equal(fs.readFileSync(plan,'utf8'),good);
  }
});

test('插件主示例的劇本、卡字及掉卷片段能共同產生對時的逐鏡詞、合併詞和字幕', t => {
  const { dir, run, out } = copyPawnshop(t);
  const block = (name, language = 'json', occurrence = 1) => {
    const doc = fs.readFileSync(path.join(ROOT, 'plugin', 'patterns', name + '.md'), 'utf8');
    return doc.split('```' + language)[occurrence].split('```')[0].trim();
  };
  const episode = JSON.parse(fs.readFileSync(path.join(dir, shots), 'utf8'));
  const screenplay = block('master-example', 'markdown');
  assert.equal(screenplay, norm(fs.readFileSync(path.join(dir, script))).trim());
  fs.writeFileSync(path.join(dir, script), screenplay);
  Object.assign(episode.shots[1], JSON.parse(block('master-example')));
  Object.assign(episode.shots[2], JSON.parse(block('master-example','json',2)));
  fs.writeFileSync(path.join(dir, shots), JSON.stringify(episode));
  run(TREATMENT, `${source}/EP01-director-treatment.json`);
  run(path.join(path.dirname(SCRIPT), 'check_performance.mjs'), script, `${source}/EP01-performance.md`);
  run(SCRIPT, bible, shots);
  const plan = JSON.parse(fs.readFileSync(path.join(out, 'production/EP01.json'), 'utf8'));
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const call = tasks.get(plan.shots[1].video);
  const drop = tasks.get(plan.shots[2].video);
  const group = tasks.get(plan.merges[0].video);
  assert.equal(block('master-example', 'text'), norm(group.prompts.zh).trim());
  assert.equal(block('master-example', 'text', 2), norm(drop.prompts.zh).trim());
  for (const task of [call, group]) {
    assert.match(task.prompts.zh, /新掌櫃，[\s\S]*右拇指停住[\s\S]*開張了。/);
  }
  assert.match(drop.prompts.zh, /^\s*0\.2s \| 膠帶下緣碰到木地板/m);
  assert.match(group.prompts.zh, /^\s*6\.5s \| 膠帶下緣碰到木地板/m);
  assert.equal(drop.inputs[0].taskId, 'asset:P01 道具圖');
  assert.deepEqual(group.inputs.map(i => i.taskId), ['asset:C01-a 設定圖', 'asset:C02-a 設定圖', 'asset:P01 道具圖']);
  assert.deepEqual(plan.filmReview.rows.flatMap(row => row.problems), []);
  assert.deepEqual(plan.shots[1].subtitles, [{start:0.4, end:2.6, text:'新掌櫃，開張了。'}]);
  const animatic = fs.readFileSync(path.join(out, 'EP01-animatic.csv'), 'utf8');
  assert.match(animatic, /"EP01-003"[^\n]*輕叩一聲[^\n]*滾動聲/);
  assert.match(fs.readFileSync(path.join(out, 'EP01.srt'), 'utf8'), /00:00:00,300 --> 00:00:02,600\r?\n店一賣，債就清了。/);
  assert.match(fs.readFileSync(path.join(out, 'EP01.srt'), 'utf8'), /00:00:08,500 --> 00:00:11,200\r?\n貓……貓說話了？/);
});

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
