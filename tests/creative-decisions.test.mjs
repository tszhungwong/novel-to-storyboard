import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {examples,readJson} from './fixtures/seed.mjs';
import {storyChoices} from '../plugin/shared/scripts/story_choices.mjs';
import {reviewCommand} from '../plugin/shared/scripts/review_stages.mjs';
import {creativeReview} from '../plugin/shared/scripts/director_supervision.mjs';

const source='看見信封。陳嶼：你還沒拆？';
const actor='陳嶼',shot='EP01-005';
const raw=readJson(path.join(examples,'EP01.json'));
raw.director_supervision={version:'1',blueprint:{theme:'信任',priority:'反應'},beats:[{shot,focus:'信封',purpose:'轉移視線',emotion:4}]};
raw.story_link={story:'story.md',choices:'choices.json'};
raw.film_review=[{id:'f1',story_id:'say',shot,track:'dialogue',cue:'試探',purpose:'讓她回話'}];
const data={duration:raw.shots.reduce((n,s)=>n+s.duration,0),goals:{陳嶼:'確認信還在',林晚:'收好信'},
  events:[{id:'see',actor,at:11.5,until:11.75,anchor:'看見信封'},
    {id:'say',actor,at:11.5,until:12.75,anchor:'陳嶼：你還沒拆？',line:'你還沒拆？',emotion:'試探',position:'桌邊',state:'收手',turn:true}],
  decisions:[{cue:'see',act:'say',alternative:'等她開口',reason:'看見信封未拆',intent:'讓她先說',newGoal:'探口風'}]};

test('拒絕沒有新目標的轉向、佔位字與錯誤說話者',()=>{
  for(const patch of [{newGoal:'確認信還在'},{newGoal:undefined},{intent:'待定'},{alternative:'TODO'}])
    assert.throws(()=>storyChoices({...data,decisions:[{...data.decisions[0],...patch}]},source),/轉向|目的|替代/);
  const other=JSON.parse(JSON.stringify(data).replace('陳嶼：','林晚：'));
  assert.throws(()=>storyChoices(other,source.replace('陳嶼：','林晚：')),/說話者/);
});

test('六種狀態分別有依據，保留不等於驗證',()=>{
  const d={notes:[],beats:[{shot,levels:[null,null,null,null],focus:'信'}],paper:[],
    reviews:[{shot,status:'accepted',proof:'保持未知'},{shot,status:'open'}]};
  const rows=['verified','conflict','review','na'].map(status=>({shot,status,problems:[],level:2,proof:'讀稿'}));
  assert.deepEqual(creativeReview(d,{rows}).map(r=>r.state),['verified','conflict','pending','kept','risk','unrated']);
});

function linkedProject(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'story-link-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=f=>path.join(dir,f);
  for(const f of ['bible.json','director-plan.md','EP01-director-treatment.md','EP01-performance.md'])
    fs.copyFileSync(path.join(examples,f),file(f));
  const script=fileURLToPath(new URL('../plugin/shared/scripts/build_storyboard.mjs',import.meta.url));
  fs.writeFileSync(file('story.md'),source);
  fs.writeFileSync(file('choices.json'),'\uFEFF'+JSON.stringify(data));
  const run=(doc=raw,...options)=>{
    fs.writeFileSync(file('EP01.json'),JSON.stringify(doc));
    const args=options.length ? options : ['--workbench','--production-plan','plan.json'];
    return spawnSync(process.execPath,[script,'bible.json','EP01.json',...args],{cwd:dir,encoding:'utf8'});
  };
  const out=f=>fs.readFileSync(file('out/EP01'+f),'utf8');
  return {file,run,out};
}

test('人物對時、字幕和工作台同源，錯誤不覆寫，交付時重核原稿',t=>{
  const {file,run,out}=linkedProject(t);
  const r=run();
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/未知欄位.*story_link/);
  const plan=readJson(file('plan.json')),ds=plan.directorSupervision;
  assert.equal(ds.people[0].outcome,'探口風');
  assert.ok(ds.quality.length);
  assert.equal(plan.filmReview.rows[0].at,.5);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,750/);
  const rendered=JSON.parse(out('-workbench.html').split('id="data">')[1].split('</script>')[0]);
  assert.deepEqual(rendered.directorSupervision.people,ds.people);
  assert.deepEqual(rendered.directorSupervision.quality,ds.quality);
  for(const patch of [{at:.1},{subject:'林晚'},{story_id:'bad'}]){
    const bad=run({...raw,film_review:[{...raw.film_review[0],...patch}]});
    assert.equal(bad.status,1);
    assert.match(bad.stdout+bad.stderr,/story_link/);
    assert.deepEqual(readJson(file('plan.json')),plan);
  }
  const draft=run(raw,'--partial');
  assert.equal(draft.status,0,draft.stdout+draft.stderr);
  assert.match(draft.stdout+draft.stderr,/局部時鐘/);
  const call=(a,...args)=>reviewCommand(file('plan.json'),a,args);
  call('init','board');
  const files=['board='+file('plan.json'),'choices='+file('choices.json'),'story='+file('story.md')];
  assert.throws(()=>call('submit','board',...files.slice(0,2)),/故事或選擇/);
  assert.equal(call('submit','board',...files).current.state,'pending');
  fs.appendFileSync(file('story.md'),'她回頭。');
  assert.throws(()=>call('submit','board',...files),/故事或選擇/);
  assert.equal(call('status').current.state,'changed');
});

function timedPrompts(t) {
  const {file,run,out}=linkedProject(t);
  const bible=readJson(file('bible.json'));
  const p=bible.project;
  Object.assign(p,{prompt_langs:['zh','en'],audio_plan:'原生音訊',video_ref_max:8,
    video_ref_syntax:{zh:'@圖片{n}',en:'@image{n}'},video_suffix:'--ar {ar} --duration {dur}'});
  p.tool_limits.multi_shot_reference=true;
  const doc=structuredClone(raw);
  const s=doc.shots[4];
  // 成片 8.5 秒才進合併段，11 秒才切到問話。多生成的尾量不能算進前面的鏡頭。
  doc.merges=[{id:'G01',from:doc.shots[3].id,to:s.id,why:'開門後沿視線切到信封',tail_seconds:1}];
  s.video_inputs={mode:'reference',references:[{asset:'C02-a 設定圖',use:{zh:'眼鏡',en:'glasses'}}]};
  s.line.tone={zh:'輕聲',en:'softly'};
  const build=(check=false)=>{
    fs.writeFileSync(file('bible.json'),JSON.stringify(bible));
    const r=check ? run(doc,'--check-only') : run(doc,'--production-plan','plan.json');
    const log=r.stdout+r.stderr;
    assert.equal(r.status,0,log);
    if(check) return log;
    const plan=readJson(file('plan.json'));
    const task=id=>plan.tasks.find(v=>v.id===id);
    const single=task(plan.shots[4].video), group=task(plan.merges[0].video);
    for(const v of [single,group]) for(const lang of plan.languages) {
      const template=plan.referenceTemplates[v.id].prompts[lang];
      const token=lang==='zh'?'@圖片$1':'@image$1';
      assert.equal(template.replace(/\{\{ref:(\d+)\}\}/g,token),v.prompts[lang]);
      if(v===group) assert.equal(v.referenceTemplates[lang],template);
    }
    return {single:single.prompts,group:group.prompts,plan};
  };
  return {doc,s,p,out,build};
}

test('故事話窗與卡字動作：逐鏡從本鏡起算，合併從組首起算，字幕保留全片秒數',t=>{
  const {doc,s,p,out,build}=timedPrompts(t);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.video_beats=[{at:.2,text:{zh:'男子低頭',en:'he looks down'}}];
  s.line.cues=[{after:'你還',action:{zh:'1–1.2 秒｜他抬眼',en:'1–1.2s | he looks up'},
    dub_action:{zh:'1 秒｜他轉頭',en:'1s | he turns'}}];
  const {single,group,plan}=build();
  assert.match(single.zh,/0\.2s \| 男子低頭[\s\S]*本鏡起算 0\.5–1\.75 秒，輕聲：“你還”[\s\S]*1–1\.2 秒｜他抬眼[\s\S]*“沒拆？”/);
  assert.match(group.zh,/2\.7s \| 男子低頭[\s\S]*合併段起算 3–4\.25 秒，輕聲：“你還”[\s\S]*3\.5–3\.7 秒｜他抬眼[\s\S]*“沒拆？”/);
  assert.match(single.en,/shot-local 0\.5–1\.75s, softly: "你還"[\s\S]*1–1\.2s \| he looks up/);
  assert.match(group.en,/group-local 3–4\.25s, softly: "你還"[\s\S]*3\.5–3\.7s \| he looks up/);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,750\r?\n你還沒拆？/);
  assert.ok(out('-merges.csv').includes('合併段起算 3–4.25 秒'));
  assert.ok(out('-storyboard.md').includes(group.zh));
  p.audio_plan='原生音效';
  const dub=build();
  assert.match(dub.single.zh,/1 秒｜他轉頭/);
  assert.match(dub.group.en,/3\.5s \| he turns/);
  for(const prompts of [dub.single,dub.group]) for(const text of Object.values(prompts))
    assert.doesNotMatch(text,/你還|沒拆|他抬眼|he looks up|起算|(?:shot|group)-local/);
  assert.deepEqual(dub.plan.shots[4].subtitles,plan.shots[4].subtitles);
});

test('組首的整句對白沿用組內時鐘；未指定原生發聲的畫外音只入字幕',t=>{
  const {doc,s,build}=timedPrompts(t);
  const next=doc.shots[5];
  next.link='切';
  delete next.refs;
  Object.assign(doc.merges[0],{from:s.id,to:next.id});
  const post=build();
  assert.doesNotMatch(post.single.zh,/你還沒拆|本鏡起算/);
  assert.doesNotMatch(post.group.en,/你還沒拆|group-local/);
  assert.deepEqual(post.plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  const native=build();
  assert.match(native.single.zh,/本鏡起算 0\.5–1\.75 秒，輕聲：“你還沒拆？”/);
  assert.match(native.group.zh,/合併段起算 0\.5–1\.75 秒，輕聲：“你還沒拆？”/);
  assert.match(native.group.en,/group-local 0\.5–1\.75s, softly: "你還沒拆？"/);
});

test('原生畫外音沿用對時，逐鏡與合併的上限均按含時窗、不含工具參數的送件詞計算',t=>{
  const {doc,s,p,build}=timedPrompts(t);
  s.line.native_audio={entry:{zh:'0.5 秒｜門邊傳來問話',en:'0.5s | a voice at the door'}};
  const {single,group}=build();
  assert.match(single.zh,/0\.5 秒｜門邊傳來問話.*本鏡起算 0\.5–1\.75 秒，輕聲：“你還沒拆？”/);
  assert.match(group.en,/3s \| a voice at the door.*group-local 3–4\.25s, softly: "你還沒拆？"/);
  const words=text=>text.replace(/ --ar .+$/,'').match(/\S+/g).length;
  const n=[...single.zh.replace(/ --ar .+$/,'')].length;
  const m=words(group.en);
  p.prompt_limits={video:{zh:n-1,en:m-1}};
  const log=build(true);
  assert.ok(log.includes(`${shot}：影片提示詞（zh）有 ${n} 字，超過工具上限 ${n-1}`),log);
  assert.ok(log.includes(`G01：影片提示詞（en）有 ${m} 個詞，超過工具上限 ${m-1}`),log);
  delete doc.merges;
  p.prompt_limits.video.zh=n;
  assert.doesNotMatch(build(true),/EP01-005：影片提示詞（zh）/);
  p.prompt_limits.video.zh=n-1;
  assert.match(build(true),/EP01-005：影片提示詞（zh）/);
});
