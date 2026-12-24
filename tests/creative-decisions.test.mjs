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

test('聲畫核對綁定本鏡依據，核對後任務或模板被換掉不可輸出盲讀',async t=>{
  const {reviewText,compareDirection}=await import('../plugin/shared/scripts/export_director_review.mjs');
  const {file,run}=linkedProject(t);
  const doc=structuredClone(raw);
  const bible=readJson(file('bible.json'));
  const build=()=>{
    fs.writeFileSync(file('bible.json'),JSON.stringify(bible));
    const r=run(doc);
    assert.equal(r.status,0,r.stdout+r.stderr);
    return readJson(file('plan.json'));
  };
  const input=doc.director_supervision.screen=doc.shots.map(s=>({shot:s.id,picture:s.action||s.frame,sound:s.sound||'靜默'}));
  const draft=build();
  input.forEach((item,i)=>item.reviewed=draft.directorSupervision.paper[i].screen.fingerprint);
  const current=build();
  assert.ok(reviewText(current,'reader'));
  const old=structuredClone(current);
  delete old.directorSupervision.paper[0].screen.dependencies;
  assert.ok(reviewText(old,'continuous'));
  assert.throws(()=>reviewText(old,'reader'),/初讀/);
  const target=current.shots[4].video;
  for(const change of [
    p=>p.tasks.find(t=>t.id===target).prompts.zh+='衣領是黃色',
    p=>{p.referenceTemplates={...p.referenceTemplates,[target]:{prompts:{zh:'另一件襯衣'}}}},
  ]) {
    const edited=structuredClone(current);
    change(edited);
    assert.throws(()=>reviewText(edited,'reader'),/初讀/);
    assert.ok(compareDirection(current,edited).staleScreen.includes(shot));
  }
  const voice=bible.characters[1].voice;
  bible.characters[1].voice='低沉急促';
  const delta=build();
  const stale=p=>p.directorSupervision.paper.filter(x=>x.screen.status==='stale').map(x=>x.shot);
  assert.deepEqual(stale(delta),[shot]);
  assert.throws(()=>reviewText(delta,'reader'),/初讀/);
  bible.characters[1].voice=voice;
  bible.pending=['製片稍後到場'];
  assert.deepEqual(stale(build()),[]);
  bible.characters[1].variants[0].outfit='橘色外套';
  const costume=build();
  assert.ok(stale(costume).includes(doc.shots[3].id));
  assert.ok(!stale(costume).includes(doc.shots[0].id));
});

test('單鏡及合併詞把景別範圍限定給主體，前景局部不被擴成全身',t=>{
  const {s,build}=timedPrompts(t);
  s.size='全景';
  s.type='雙人';
  const {single,group,plan}=build();
  for(const text of [single.zh,group.zh]) assert.match(text,/主體全身入鏡|全身入鏡僅限主體/);
  for(const text of [single.en,group.en]) assert.match(text,/main subject.{0,18}full body|full body.{0,18}main subject/i);
  assert.ok(!JSON.stringify(plan.tasks.map(t=>t.prompts)).includes('reveal_in_end'));
});

test('故事摘句風險到達檢查輸出和導演筆記，不混入提示詞',t=>{
  const {file,run}=linkedProject(t);
  fs.writeFileSync(file('story.md'),'沒'+source);
  const r=run();
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout+r.stderr,/see.*回查/);
  const plan=readJson(file('plan.json'));
  assert.ok(plan.directorSupervision.notes.some(n=>/see.*回查/.test(n)));
  assert.doesNotMatch(JSON.stringify(plan.tasks),/沒看見信封|回查原文/);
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
  return {doc,s,p,out,build,file,run};
}

test('故事話窗與卡字動作：逐鏡從本鏡起算，合併從組首起算，字幕保留全片秒數',t=>{
  const {doc,s,p,out,build}=timedPrompts(t);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.video_beats=[{at:.2,text:{zh:'男子低頭',en:'he looks down'}}];
  s.line.cues=[{after:'你還',action:{zh:'1–1.2 秒｜他抬眼',en:'1–1.2s | he looks up'},
    dub_action:{zh:'1 秒｜他轉頭',en:'1s | he turns'}}];
  const {single,group,plan}=build();
  assert.match(single.zh,/0\.2s \| 男子低頭[\s\S]*本鏡起算 0\.5–1\.75 秒，輕聲：“你還”[\s\S]*1–1\.2s \| 他抬眼[\s\S]*“沒拆？”/);
  assert.match(group.zh,/2\.7s \| 男子低頭[\s\S]*合併段起算 3–4\.25 秒，輕聲：“你還”[\s\S]*3\.5–3\.7s \| 他抬眼[\s\S]*“沒拆？”/);
  assert.match(single.en,/shot-local 0\.5–1\.75s, softly: "你還"[\s\S]*1–1\.2s \| he looks up/);
  assert.match(group.en,/group-local 3–4\.25s, softly: "你還"[\s\S]*3\.5–3\.7s \| he looks up/);
  for (const version of [single,group]) {
    assert.doesNotMatch(version.zh,/“你還”[。．.]/);
    assert.doesNotMatch(version.en,/"你還"\./);
  }
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,750\r?\n你還沒拆？/);
  assert.ok(out('-merges.csv').includes('合併段起算 3–4.25 秒'));
  assert.ok(out('-storyboard.md').includes(group.zh));
  p.audio_plan='原生音效';
  const dub=build();
  assert.match(dub.single.zh,/1s \| 他轉頭/);
  assert.match(dub.group.en,/3\.5s \| he turns/);
  for(const prompts of [dub.single,dub.group]) for(const text of Object.values(prompts))
    assert.doesNotMatch(text,/你還|沒拆|他抬眼|he looks up|起算|(?:shot|group)-local/);
  assert.deepEqual(dub.plan.shots[4].subtitles,plan.shots[4].subtitles);
});

test('後配單帶出人名、話窗、語氣、續說和卡字語氣，與字幕和原生生成各自獨立',t=>{
  const {doc,s,p,build,out}=timedPrompts(t);
  s.post='聲音從左門來';
  const off=build();
  const note=off.plan.shots[4].dub;
  assert.match(note,/後配.*畫外音 .+「你還沒拆？」.*本鏡起算 0\.5–1\.75 秒.*輕聲/);
  assert.equal(off.plan.shots[4].post,s.post);
  assert.ok(out('-storyboard_final.md').includes(note));
  assert.doesNotMatch(off.single.zh,/你還沒拆|輕聲/);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.line.cues=[{after:'你還',action:{zh:'1 秒｜他閉嘴',en:'1s | lips close'},tone:{zh:'壓低',en:'lower'},resume_at:1.4}];
  const native=build();
  assert.equal(native.plan.shots[4].post,s.post);
  assert.equal(native.plan.shots[4].dub,undefined);
  assert.match(native.single.zh,/1s \| 他閉嘴/);
  p.audio_plan='原生音效';
  const dub=build();
  assert.match(dub.plan.shots[4].dub,/後配.*「你還沒拆？」.*輕聲.*你還.*壓低.*1\.4/);
  assert.doesNotMatch(dub.group.zh,/你還|壓低|輕聲/);
  assert.deepEqual(dub.plan.shots[4].subtitles,native.plan.shots[4].subtitles);
});

test('組首的整句對白沿用組內時鐘，未指定原生發聲的畫外音交給後配及字幕',t=>{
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
  assert.match(single.zh,/0\.5s \| 門邊傳來問話.*本鏡起算 0\.5–1\.75 秒，輕聲：“你還沒拆？”/);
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

// Check the literal submission strings as well as the numeric clocks.
function inOrder(text, fragments) {
  let previous=-1;
  for(const fragment of fragments) {
    const i=text.indexOf(fragment);
    assert.ok(i>previous,fragment+' is missing or out of order in '+text);
    assert.equal(text.indexOf(fragment,i+1),-1,'duplicate '+fragment);
    previous=i;
  }
}
const responseBeats=()=>[
  {at:0,text:{zh:'他收起地址條',en:'he pockets the label'}},
  {at:.5,text:{zh:'他朝門外抬頭',en:'his chin lifts'}},
  {at:.5,text:{zh:'手指鬆開衣角',en:'fingers open'}},
  {at:.8,text:{zh:'肩膀壓低',en:'shoulders lower'}},
  {at:1.75,text:{zh:'她合上信封',en:'she closes the envelope'}},
  {at:1.95,text:{zh:'她藏起信封',en:'she hides the envelope'}}
];

test('按話窗穿插動作與卡字，保留同拍開口、組內偏移、尾拍及後配順序',t=>{
  const {doc,s,p,build,out}=timedPrompts(t);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.video_beats=responseBeats();
  s.line.cues=[{after:'你還',action:{zh:'1–1.2 秒｜他看腕錶',en:'1–1.2s | he checks the clock'},
    dub_action:{zh:'1 秒｜他轉手腕',en:'1s | his wrist turns'}}];
  const {single,group,plan}=build();
  inOrder(single.zh,['0s | 他收起地址條','0.5s | 他朝門外抬頭','手指鬆開衣角','本鏡起算 0.5–1.75 秒','“你還”','0.8s | 肩膀壓低','1–1.2s | 他看腕錶','“沒拆？”','1.75s | 她合上信封','1.95s | 她藏起信封']);
  inOrder(group.zh,['3s | 他朝門外抬頭','合併段起算 3–4.25 秒','“你還”','3.3s | 肩膀壓低','3.5–3.7s | 他看腕錶','“沒拆？”','4.25s | 她合上信封']);
  inOrder(single.en,['Fingers open','shot-local 0.5–1.75s','"你還"','0.8s | shoulders lower','1–1.2s | he checks the clock','"沒拆？"','1.75s | she closes the envelope']);
  inOrder(group.en,['3s | his chin lifts','group-local 3–4.25s','"你還"','3.3s | shoulders lower','3.5–3.7s | he checks the clock','"沒拆？"','4.45s | she hides the envelope']);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  assert.ok(out('-storyboard.md').includes(group.zh));
  p.audio_plan='原生音效';
  const dub=build();
  inOrder(dub.single.zh,['0.8s | 肩膀壓低','1s | 他轉手腕','1.75s | 她合上信封']);
  inOrder(dub.group.en,['3.3s | shoulders lower','3.5s | his wrist turns','4.25s | she closes the envelope']);
  for(const v of [dub.single,dub.group]) for(const text of Object.values(v)) assert.doesNotMatch(text,/你還|沒拆|腕錶|checks the clock|起算|local /u);
});

test('原生畫外音進入反應之前，後配不洩詞，整句與未定秒的卡字不猜切點',t=>{
  const {doc,s,build}=timedPrompts(t);
  s.video_beats=responseBeats();
  const post=build();
  assert.doesNotMatch(post.single.zh+post.group.en,/你還沒拆|起算|group-local/);
  s.line.native_audio={entry:{zh:'0.5 秒｜門邊傳來問話',en:'0.5s | a voice at the door'}};
  const off=build();
  inOrder(off.single.zh,['手指鬆開衣角','0.5s | 門邊傳來問話','“你還沒拆？”','0.8s | 肩膀壓低','1.75s | 她合上信封']);
  inOrder(off.group.en,['3s | his chin lifts','3s | a voice at the door','"你還沒拆？"','3.3s | shoulders lower','4.25s | she closes the envelope']);
  delete s.line.native_audio;
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  const spoken=build();
  inOrder(spoken.single.zh,['手指鬆開衣角','“你還沒拆？”','0.8s | 肩膀壓低']);
  inOrder(spoken.group.zh,['手指鬆開衣角','“你還沒拆？”','3.3s | 肩膀壓低']);
  s.line.cues=[{after:'你還',action:{zh:'他換了口氣',en:'he draws breath'}}];
  const untimed=build();
  inOrder(untimed.single.zh,['“你還”','他換了口氣','“沒拆？”','0.8s | 肩膀壓低']);
  inOrder(untimed.group.en,['"你還"','He draws breath','"沒拆？"','3.3s | shoulders lower']);
});

test('明寫本鏡起算的卡字按段首換鐘，保留台詞及段內數值',t=>{
  const {doc,s,p,build,out}=timedPrompts(t);
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.video_beats=responseBeats();
  s.line.cues=[{after:'你還',action:{zh:'本镜起算1.00至1.20秒，他抬起標著 2 秒的錶',en:'shot-local 1.00–1.20s, he raises a watch marked 2 seconds'},
    dub_action:{zh:'本鏡起算 1 秒，右手離桌',en:'shot-local 1s, his hand lifts'}}];
  const {single,group,plan}=build();
  inOrder(single.zh,['“你還”','0.8s | 肩膀壓低','1–1.2s | 他抬起標著 2 秒的錶','“沒拆？”','1.75s | 她合上信封']);
  inOrder(group.zh,['“你還”','3.3s | 肩膀壓低','3.5–3.7s | 他抬起標著 2 秒的錶','“沒拆？”','4.25s | 她合上信封']);
  inOrder(group.en,['"你還"','3.3s | shoulders lower','3.5–3.7s | he raises a watch marked 2 seconds','"沒拆？"']);
  assert.doesNotMatch(group.zh,/本[鏡镜]起算/);
  assert.doesNotMatch(group.en,/shot-local/iu);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,750\r?\n你還沒拆？/);
  assert.ok(out('-storyboard.md').includes(group.zh));
  p.audio_plan='原生音效';
  const dub=build();
  inOrder(dub.group.zh,['3.3s | 肩膀壓低','3.5s | 右手離桌','4.25s | 她合上信封']);
  assert.match(dub.group.en,/3\.5s \| his hand lifts/);
  assert.doesNotMatch(dub.group.zh,/你還|沒拆|起算|標著/);
});

test('畫外進聲及非結構動作按鏡頭起點換算，句中的秒數不漂移',t=>{
  const {s,build}=timedPrompts(t);
  delete s.video_beats;
  s.motion={zh:'0 秒｜她看門邊\n本鏡起算 1 至 1.3 秒，手離門框',en:'0s | she looks at the door\nshot-local 1–1.3s, her hand leaves the jamb'};
  s.line.native_audio={entry:{zh:'本镜起算0.5秒，門縫傳來問話',en:'shot-local 0.5s, a voice from the door'}};
  const {group}=build();
  assert.match(group.zh,/2\.5s \| 她看門邊/);
  assert.match(group.zh,/3\.5–3\.8s \| 手離門框/);
  assert.match(group.zh,/3s \| 門縫傳來問話/);
  assert.match(group.en,/3s \| a voice from the door/);
  assert.match(group.en,/3\.5–3\.8s \| her hand leaves the jamb/);
  s.motion={zh:'她讀著紙上的「本鏡起算 1 秒，停住」',en:'she reads “shot-local 1s, stop”'};
  const ordinary=build();
  assert.match(ordinary.group.zh,/「本鏡起算 1 秒，停住」/);
  assert.match(ordinary.group.en,/“shot-local 1s, stop”/);
});

function unlinkedVoice(t) {
  const fixture=timedPrompts(t);
  const a=fixture.doc.shots[3];
  a.video_inputs=structuredClone(fixture.s.video_inputs);
  a.line={type:'對白',who:'C02',text:'我回來了。',tone:{zh:'小聲',en:'quietly'}};
  a.video_beats=[{at:0,text:{zh:'他在門外停步',en:'he pauses'}},{at:1.75,text:{zh:'他低頭',en:'he looks down'}}];
  return {...fixture,a};
}

test('有故事對時但漏一鏡原生人聲，逐鏡和合併仍逐字，不把字幕估時當指令',t=>{
  const {build,a,out}=unlinkedVoice(t);
  const {plan,group}=build();
  const single=plan.tasks.find(x=>x.id===plan.shots[3].video);
  for (const prompts of [single.prompts,plan.referenceTemplates[single.id].prompts,group]) {
    assert.match(prompts.zh,/“我回來了。”/u);
    assert.match(prompts.en,/"我回來了。"/u);
    assert.doesNotMatch(prompts.zh,/起算|僅估時|story_id/u);
    assert.doesNotMatch(prompts.en,/-local |story_id/u);
  }
  assert.equal(plan.shots[3].subtitles[0].text,a.line.text);
  assert.ok(out('-merges.csv').includes('“我回來了。”'));
});

test('原生人聲漏對時在檢查、工作台資料和聲畫覆核中指到該鏡，提示不進初讀或送件詞',t=>{
  const {build,a,p}=unlinkedVoice(t);
  const warning=/EP01-004.*台詞未對時.*story_id/u;
  assert.match(build(true),warning);
  const {plan}=build(), d=plan.directorSupervision;
  const alerts=d.notes.filter(n=>warning.test(n));
  assert.equal(alerts.length,1);
  assert.ok(d.quality.some(q=>q.state==='pending' && q.shot===a.id && /台詞未對時/u.test(JSON.stringify(q))));
  const cut=d.paper.find(x=>x.shot===a.id);
  assert.ok(cut.screen.flags.some(n=>/台詞未對時/u.test(n)));
  assert.doesNotMatch(JSON.stringify([cut.picture,cut.sound,plan.tasks]),/台詞未對時/u);
  assert.ok(!d.notes.some(n=>/EP01-005.*台詞未對時/u.test(n)));
  p.audio_plan='原生音效';
  assert.doesNotMatch(build(true),warning);
  assert.doesNotMatch(JSON.stringify(build().plan.directorSupervision),/台詞未對時/u);
});

test('只有要求原生發聲的畫外音提示台詞漏對時，不替後配或無故事舊案製造時窗',t=>{
  const {build,doc,a}=unlinkedVoice(t);
  const warning=/EP01-004.*台詞未對時/u;
  a.line.type='畫外音';
  assert.doesNotMatch(build(true),warning);
  a.line.native_audio={entry:{zh:'從門外傳來',en:'from the hallway'}};
  assert.match(build(true),warning);
  delete doc.story_link;
  delete doc.film_review;
  assert.doesNotMatch(build(true),warning);
  assert.doesNotMatch(build().group.zh,/起算|台詞未對時/u);
});

function linkedOptics(t) {
  const {run}=linkedProject(t);
  return (lens,following,prev={},next={})=>{
    const doc=structuredClone(raw);
    Object.assign(doc.shots[4],{lens,camera:'固定'},prev);
    Object.assign(doc.shots[5],{lens:following,camera:'固定'},next);
    const r=run(doc,'--check-only');
    assert.equal(r.status,0,(r.stdout+r.stderr).slice(-420));
    return (r.stdout+r.stderr).split('\n').filter(l=>/EP01-006.*接續.*焦段/u.test(l));
  };
}

test('接續鏡改焦段：推拉機位不等於光學變焦，保留逐鏡提示',t=>{
  const check=linkedOptics(t);
  assert.match(check('32mm','50mm',{camera:'拉遠'}).join(),/32mm.*50mm.*變焦/u);
  assert.match(check('廣角','中長焦').join(),/24mm.*85mm/u);
  assert.match(check('標準','35 MM',{}, {camera:'移焦到前景'}).join(),/50mm.*35mm/u);
});

test('切鏡、同等焦距、沒有可比毫米數與已標變焦的接續不誤報焦段',t=>{
  const check=linkedOptics(t);
  for(const args of [
    ['24mm','50mm',{}, {link:'切'}],['廣角','24 MM'],['35mm','小廣角'],['微距','85mm'],
    ['魚眼','超廣角'],[undefined,'50mm'],['32mm','85mm',{camera:'變焦推近'}],
    ['85mm','32mm',{}, {camera:'變焦拉遠'}], ['35mm','85mm',{camera:'滑動變焦'}]
  ])assert.deepEqual(check(...args),[],JSON.stringify(args));
});

test('字幕揭詞沿用核定話窗與原文，分拍時碼只進字幕及剪輯交接',t=>{
  const {s,build,out}=timedPrompts(t);
  const base=build();
  s.line.subtitle_breaks=[{after:'你還',at:1.1}];
  const edited=build();
  assert.deepEqual(edited.plan.shots[4].subtitles,[{start:.5,end:1.1,text:'你還'},{start:1.1,end:1.75,text:'沒拆？'}]);
  assert.deepEqual(edited.single,base.single);
  assert.deepEqual(edited.group,base.group);
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,100\r?\n你還\r?\n\r?\n\d+\r?\n00:00:12,100 --> 00:00:12,750\r?\n沒拆？/);
});
test('故事時鐘未接通只報上游，不以成串話窗錯誤掩蓋首因，仍檢查分句本身',t=>{
  const {doc,s,build,run}=timedPrompts(t);
  s.line.subtitle_breaks=[{after:'你還',at:1.1}];
  build(true);
  doc.film_review[0].shot=doc.shots[3].id;
  const broken=()=>{
    const r=run(doc,'--check-only');
    assert.equal(r.status,1);
    const log=r.stderr+r.stdout;
    assert.match(log,/錯誤.*story_link/);
    assert.doesNotMatch(log,/需要已對時的完整台詞/);
    return log;
  };
  assert.doesNotMatch(broken(),/錯誤.*subtitle_breaks/);
  s.line.subtitle_breaks[0].after='不存在';
  assert.match(broken(),/錯誤.*subtitle_breaks.*原話/);
  s.line.subtitle_breaks[0]={after:'你還',at:18};
  assert.match(broken(),/錯誤.*subtitle_breaks.*鏡/);
});
test('後配字幕只定出字時間，合併掃描和明示組保留話窗，不放行畫內讀字',t=>{
  const {doc,s,build,run}=timedPrompts(t);
  s.line.subtitle_breaks=[{after:'你還',at:1.1}];
  const base=build();
  for(const msg of ['镜内0.5至8秒后配孙姨电话音。5.7秒收住布边，对准「那个人」落字，后半句不能提前出字幕。',
    '镜内开头补一次欲言又止的无声开唇。2至4.5秒才补真实口型与对白，「挂吧」在3.4秒后出字幕。',
    '外置字幕按話窗分句。','External subtitles follow speech.']){
    s.post=msg;
    const revised=build();
    assert.deepEqual(revised.group,base.group);
    assert.deepEqual(revised.plan.shots[4].subtitles,base.plan.shots[4].subtitles);
  }
  for(const note of ['外置字幕按話窗。手機上要讀清號碼。','屏幕3秒后出字幕。','外置字幕，螢幕亮起字幕','External captions. Readable address.','投影機出字幕。']){
    s.post=note;
    assert.throws(()=>build(true),/請保留逐鏡製作/);
  }
  s.post='外置字幕按話窗，後半句不能提前出字幕。';
  s.frame+='。外置字幕';
  assert.throws(()=>build(true),/請保留逐鏡製作/);
  s.frame=raw.shots[4].frame;
  delete doc.merges;
  // A dedicated first frame stays separate even when the only post is a subtitle.
  let before=JSON.parse(run(doc,'--merge-review').stdout).cuts[3];
  assert.equal(before.state,'separate');
  assert.match(before.reason,/首幀/);
  doc.shots[3].video_inputs=structuredClone(s.video_inputs);
  const r=run(doc,'--merge-review');
  assert.equal(r.status,0,r.stderr);
  const pair=JSON.parse(r.stdout).cuts[3];
  assert.equal(pair.state,'available',JSON.stringify(pair));
});
test('字幕揭詞拒絕錯字、空尾段、逆序、失去話窗及毫秒取整後重疊',t=>{
  const {s,build}=timedPrompts(t);
  for(const bad of [[{at:.4,after:'你還'}],[{at:1,after:'換字'}],[{at:1,after:'？'}],
    [{at:1,after:'你'},{at:.85,after:'還'}],[{at:1.74999,after:'你還'}],[]]){
    s.line.subtitle_breaks=bad;
    assert.throws(()=>build(true),/subtitle_breaks/);
  }
  const f=unlinkedVoice(t);
  f.a.line.subtitle_breaks=[{at:1,after:'回來'}];
  assert.throws(()=>f.build(true),/subtitle_breaks/);
});

test('起幅在畫外的人物在指定的節拍入畫，保住原聲原話且不偷跑到起幅',t=>{
  const {doc,s,build}=timedPrompts(t);
  s.line.type='對白'; s.cast=structuredClone(doc.shots[3].cast);
  s.cast[0].enter_at=.5;
  s.cast[0].pos={zh:'從木格扇後側身入畫',en:'steps out from the wooden lattice'};
  s.video_beats=responseBeats();
  const {single,group}=build();
  inOrder(single.zh,['0s | 他收起地址條','0.5s |','從木格扇後側身入畫','“你還沒拆？”']);
  inOrder(group.zh,['3s | 他朝門外抬頭','從木格扇後側身入畫','“你還沒拆？”']);
  inOrder(single.en,['0.5s |','steps out from the wooden lattice','"你還沒拆？"']);
  for(const bad of [.8,.333,0,'0.5']) {
    s.cast[0].enter_at=bad;
    assert.throws(()=>build(true),/enter_at/);
  }
});
test('已定時的原生對白未列演員，拒絕靜默丟失逐鏡及合併段的台詞',t=>{
  const {s,build}=timedPrompts(t);
  s.line.type='對白';s.cast=[];
  assert.throws(()=>build(true),/原生對白.*enter_at/);
});

test('分批檢查保留入畫與字幕的本鏡限制，延後絕對話窗，不造出提前揭詞的字幕',t=>{
  const {doc,s,file,run,build}=timedPrompts(t);
  s.line.type='對白'; s.cast=structuredClone(doc.shots[3].cast);
  s.cast[0].enter_at=.5;
  s.video_beats=responseBeats();
  s.line.subtitle_breaks=[{at:1.1,after:'你還'}];
  const full=build();
  assert.equal(full.plan.shots[4].subtitles.length,2);
  const check=(status,pattern,output=false)=>{
    const r=run(doc,'--partial',...output?[]:['--check-only']);
    assert.equal(r.status,status,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,pattern);
  };
  check(0,/subtitle_breaks.*整集/,true);
  assert.doesNotMatch(fs.readFileSync(file('out/drafts/EP01/EP01.srt'),'utf8'),/你還|沒拆/);
  for(const list of [[],[{at:1,after:'換字'}],[{at:0,after:'你'}],[{at:s.duration,after:'你'}],
    [{at:.7,after:'你'},{at:.70001,after:'還'}]]) {
    s.line.subtitle_breaks=list;
    check(1,/subtitle_breaks/);
  }
  s.line.subtitle_breaks=[{at:.4,after:'你還'}];
  check(0,/局部時鐘/);
  assert.throws(()=>build(true),/subtitle_breaks/);
  s.line.subtitle_breaks[0].at=1;
  s.cast[0].enter_at=.8;
  check(0,/局部時鐘/);
  assert.throws(()=>build(true),/enter_at/);
  s.cast[0].enter_at=.4;
  check(1,/enter_at/);
  s.cast=[];
  check(1,/原生對白.*enter_at/);
});
test('分批檢查不可用錯配事件偽造對白，局部原文與角色仍須相符',t=>{
  const {doc,run,build}=timedPrompts(t);
  build(true);
  for (const type of ['track','actor','words']) {
    const d=structuredClone(doc);
    if(type==='track')d.film_review[0].story_id='see';
    if(type==='actor')d.shots[4].line.who='C01';
    if(type==='words')d.shots[4].line.text='你還沒寫？';
    const r=run(d,'--partial','--check-only');
    assert.equal(r.status,1,type+' '+r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,/story_link.*(?:軌道|說話人|台詞原文)/);
  }
});
test('分批檢查與整集都攔下音效重引的短句，避免單鏡與合併多說一句',t=>{
  const {doc,s,run,build}=timedPrompts(t);
  s.line.type='對白'; s.cast=structuredClone(doc.shots[3].cast);
  s.sound={zh:'第二字落下時衣料聲停',en:'cloth goes quiet on the second syllable'};
  build(true);
  for(const sound of [{zh:'衣料聲在“你還”後停住',en:'cloth stops'},{zh:'衣料聲停',en:'cloth stops after "你還"'},
    {zh:'在「沒拆？」後衣料聲停',en:'cloth stops'}]){
    s.sound=sound;
    assert.throws(()=>build(true),/sound.*重引/);
    const r=run(doc,'--partial','--check-only');
    assert.equal(r.status,1);
    assert.match(r.stdout+r.stderr,/sound.*重引/);
  }
  s.sound={zh:'衣料聲停，緊接著“咔嚓”一聲',en:'a sharp "snap"'};
  build(true);
});

test('取景實算在完整建置和只檢查共用，數值不外送',t=>{
  const {s,p,build}=timedPrompts(t);
  s.lens='50mm'; p.aspect='16:9';
  s.frame_checks=[{at:0,eye:[0,-2.45,1.45],look:[0,0,1.45],
    points:[{name:'取景證明範例',xyz:[0,-.24,.85]}]}];
  for (const check of [true,false]) assert.throws(()=>build(check),/frame_checks.*取景證明範例.*出框/);
  s.frame_checks[0].look=[0,0,1.19];
  const {single,group,plan}=build();
  assert.equal(plan.shots[4].frameChecks[0].points[0].inFrame,true);
  assert.equal(plan.shots[3].frameChecks,undefined);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/取景證明範例|frame_checks/);
});

test('取景實算同批：成對的道具不會在設定圖末尾另被要求單一物件',t=>{
  const {file,run}=linkedProject(t);
  const bible=readJson(file('bible.json'));
  bible.project.prompt_langs=['zh','en'];
  const first=bible.props[0];
  first.desc={zh:'一對短柄木槌',en:'a pair of wooden mallets'};
  for(const medium of ['真人寫實','2D 動畫']){
    bible.project.medium=medium;
    fs.writeFileSync(file('bible.json'),JSON.stringify(bible));
    const result=run(structuredClone(raw),'--production-plan','test.json');
    assert.equal(result.status,0,result.stdout+result.stderr);
    const plan=readJson(file('test.json'));
    const terms=JSON.stringify(plan.tasks.filter(task=>task.prompts?.zh?.includes('一對短柄木槌')));
    assert.match(terms,/一對短柄木槌/);
    assert.match(terms,/pair of wooden mallets/);
    assert.doesNotMatch(terms,/單一物件|single object/);
  }
});

test('取景實算明填鏡心高度，出詞不能另塞預設約數，起幅不許對不上',t=>{
  const {s,build}=timedPrompts(t);
  s.height='2.1m';s.lens='50mm';
  const {single,group}=build();
  for(const p of [single,group]){
    assert.match(p.zh,/鏡心離地2\.1公尺/);
    assert.match(p.en,/camera 2\.1 m above the floor/);
  }
  s.frame_checks=[{at:0,eye:[0,-2,2],look:[0,0,1],points:[{name:'上緣',xyz:[0,0,1]}]}];
  assert.throws(()=>build(true),/frame_checks.*height/);
  s.frame_checks[0].eye[2]=2.1;
  assert.doesNotMatch(build(true),/2\.1m.*不在用詞表/);
});

test('原生音效保留設計的呼吸，不把禁說話擴張成禁氣聲',t=>{
  const {doc,p,build}=timedPrompts(t);
  p.audio_plan='原生音效';
  doc.shots[3].sound={zh:'短吸一口氣，再慢慢吐出',en:'a short breath in, then a slow exhale'};
  const {group,plan}=build();
  const single=plan.tasks.find(x=>x.id===plan.shots[3].video).prompts;
  for(const text of [single,group]){
    assert.match(text.zh,/短吸一口氣/);
    assert.match(text.en,/short breath in/);
    assert.match(text.en,/no dialogue or narration/i);
    assert.doesNotMatch(text.en,/no dialogue or voices/i);
  }
  assert.match(JSON.stringify(plan.shots[3].acceptance),/保留.*呼吸/);
  assert.doesNotMatch(JSON.stringify(plan),/沒有人聲、字幕/);
});

test('局部保留已讀故事來源，無對白的起鏡不該誤報整集證據失效',t=>{
  const {file,run}=linkedProject(t);
  const doc=structuredClone(raw);
  const opening={id:'before',actor,at:.15,until:.75,anchor:'看見信封'};
  fs.writeFileSync(file('choices.json'),JSON.stringify({...data,events:[opening,...data.events]}));
  const linked={id:'setup',shot:doc.shots[0].id,story_id:'before',track:'read',cue:'遠處燈光',purpose:'先認方位'};
  doc.film_review.unshift(linked);
  const full=run(doc);
  assert.equal(full.status,0,full.stdout+full.stderr);
  Object.assign(linked,{basis:readJson(file('plan.json')).filmReview.rows[0].fingerprint,proof:'核過起幅',level:1,result:'verified'});
  const draft=()=>{const p=run(doc,'--partial','--check-only');assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout+p.stderr};
  const clean=draft();
  assert.match(clean,/局部時鐘/);
  assert.doesNotMatch(clean,/setup · .*指紋不同|來源已改/);
  fs.appendFileSync(file('story.md'),'來人停步。');
  assert.match(draft(),/setup · 分批指紋不同/);
  const changed=run(doc,'--check-only');
  assert.match(changed.stdout+changed.stderr,/setup · 來源已改/);
});

test('取景實算對照前鏡尾秒與本鏡起幅的握點，隱藏量距名',t=>{
  const {s,doc,p,build}=timedPrompts(t);
  const prev=doc.shots[3];
  p.aspect='16:9';
  prev.lens=s.lens='35mm';
  const point=(name,at,x)=>({at,eye:[0,-3,1],look:[0,0,1],points:[{name,xyz:[x,0,1]}]});
  prev.frame_checks=[point('握柄量距前',prev.duration,.1)];
  s.frame_checks=[{...point('握柄量距後',0,0),distances:[{a:'握柄量距後',b:'握柄量距前',prev:prev.id,max_m:.002}]}];
  assert.throws(()=>build(true),/frame_checks.*握柄量距後.*握柄量距前/);
  s.frame_checks[0].points[0].xyz[0]=.1;
  const {single,group,plan}=build();
  assert.equal(plan.shots[4].frameChecks[0].distances[0].meters,0);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/握柄量距/);
});

test('分批首鏡缺前一段只標待查，完整建置不得跳過跨切距離',t=>{
  const {run}=linkedProject(t),doc=structuredClone(raw),s=doc.shots[0];
  s.lens='35mm';
  s.frame_checks=[{at:0,eye:[0,-3,1],look:[0,0,1],points:[{name:'杯',xyz:[0,0,1]}],
    distances:[{a:'杯',b:'杯',prev:'EP01-000',max_m:.01}]}];
  const draft=run(doc,'--partial','--check-only');
  assert.equal(draft.status,0,draft.stdout+draft.stderr);
  assert.match(draft.stdout+draft.stderr,/跨切距離待整集核對/);
  const full=run(doc,'--check-only');
  assert.equal(full.status,1);
  assert.match(full.stdout+full.stderr,/frame_checks.*前鏡/);
});

test('取景實算在單鏡和組段匯出前分查角色視線，不把在框內當作看得見',t=>{
  const {s,p,build}=timedPrompts(t);
  s.height='2m';s.lens='26mm';p.aspect='16:9';
  const points=[{name:'觀察眼',xyz:[-1,0,1.5]},{name:'對側鞋',xyz:[1,0,.1]}];
  const c={at:0,eye:[0,-4,2],look:[0,0,.8],points,occluders:[{id:'遮擋薄板',min:[-.5,-.25,.78],max:[.5,.25,.83]}],
    sightlines:[{to:'對側鞋'},{from:'觀察眼',to:'對側鞋',margin_m:.02}]};
  s.frame_checks=[c];
  for(const check of [true,false]) assert.throws(()=>build(check),/frame_checks.*觀察眼.*對側鞋.*遮擋薄板/);
  for(const v of points)v.xyz[1]=.33;
  const {plan,single,group}=build();
  assert.deepEqual(plan.shots[4].frameChecks[0].sightlines.map(s=>s.hits),[[],[]]);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/遮擋薄板|觀察眼|occluders|sightlines/);
});

const staggeredReply=t=>{
  const f=timedPrompts(t),{doc,s}=f;
  s.line.type='對白';
  s.cast=doc.shots[3].cast;
  s.video_beats=responseBeats();
  s.video_beats.splice(4,0,
    {at:1.1,text:{zh:'門軸一晃',en:'the hinge shifts'}},
    {at:1.26,text:{zh:'他望向門軸',en:'he looks at the hinge'}},
    {at:1.46,text:{zh:'他收回目光',en:'he looks back'}},
    {at:1.5,text:{zh:'他抬頷',en:'his chin rises'}});
  s.line.cues=[{after:'你還',action:{zh:'1 秒｜他閉嘴',en:'1s | his lips close'},
    dub_action:{zh:'1 秒｜他咬唇',en:'1s | he bites his lip'},resume_at:1.5}];
  // The subtitle is deliberately earlier than the voice.
  s.line.subtitle_breaks=[{after:'你還',at:1.2}];
  return f;
};
test('續聲時點安排停頓內的反應，兩個時鐘分開算，後配不輸出人聲',t=>{
  const {s,p,build}=staggeredReply(t);
  const {single,group,plan}=build();
  inOrder(single.zh,['“你還”','1s | 他閉嘴','1.1s | 門軸一晃','1.26s | 他望向門軸','1.46s | 他收回目光','1.5s | 他抬頷','本鏡起算 1.5 秒續說','“沒拆？”','1.75s | 她合上信封']);
  inOrder(group.en,['"你還"','3.5s | his lips close','3.6s | the hinge shifts','3.96s | he looks back','4s | his chin rises','group-local 4s','"沒拆？"','4.25s | she closes the envelope']);
  for(const msg of [single.zh,single.en,group.zh,group.en]) for(const tok of ['你還','沒拆？']) assert.equal(msg.split(tok).length,2);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.2,text:'你還'},{start:1.2,end:1.75,text:'沒拆？'}]);
  delete s.line.cues[0].resume_at;
  const original=build();
  inOrder(original.single.zh,['他閉嘴','“沒拆？”','門軸一晃']);
  s.line.cues[0].resume_at=1.5;
  p.audio_plan='原生音效';
  const dub=build();
  inOrder(dub.group.zh,['3.5s | 他咬唇','3.6s | 門軸一晃','4s | 他抬頷']);
  for(const v of [dub.single,dub.group]) for(const text of Object.values(v)) assert.doesNotMatch(text,/你還|沒拆|續說|起算|local /u);
});
test('續聲時點拒絕越窗、倒序、無下句、跨語言或內文時間矛盾',t=>{
  const {s,build}=staggeredReply(t);
  const [c]=s.line.cues;
  for(const bad of ['1.1',null,NaN,-1,.6,1,1.75,2]){
    c.resume_at=bad;assert.throws(()=>build(true),/resume_at/);
  }
  c.resume_at=1.5;
  c.after='拆？';assert.throws(()=>build(true),/resume_at/);c.after='你還';
  c.action.en='his lips close';assert.throws(()=>build(true),/resume_at/);
  c.action.en='1.6s | his lips close';assert.throws(()=>build(true),/resume_at/);
  c.action.en='1s | his lips close';
  s.line.cues.push({after:'沒',action:{zh:'1.3 秒｜他垂眼',en:'1.3s | eyes down'}});
  assert.throws(()=>build(true),/resume_at/);s.line.cues.pop();
  c.action.zh='1 秒｜他閉嘴，1.4秒才接下半句';
  assert.throws(()=>build(true),/resume_at/);
});
test('續聲時點僅辨明示的再開口，合併換算，時長和一般語句不改',t=>{
  const {s,build}=staggeredReply(t);
  const [c]=s.line.cues;
  delete c.resume_at;
  c.action.zh='1 秒｜他閉嘴，等一口氣，1.5秒才接下半句';
  const spaced=build();
  inOrder(spaced.single.zh,['1.5秒才接下半句','他收回目光','本鏡起算 1.5 秒續說','“沒拆？”']);
  inOrder(spaced.group.zh,['4秒才接下半句','他收回目光','合併段起算 4 秒續說','“沒拆？”']);
  inOrder(spaced.group.en,['3.96s | he looks back','group-local 4s','"沒拆？"']);
  c.action.zh='1 秒｜他閉嘴，等0.25秒才接下半句';
  const wait=build();
  inOrder(wait.group.zh,['等0.25秒才接下半句','“沒拆？”','3.6s | 門軸一晃']);
  assert.doesNotMatch(wait.group.zh,/秒續說/);
});
test('後製口語的字幕顯隱不阻止合併，真實可讀表面仍要獨立製作',t=>{
  const {s,build}=timedPrompts(t);
  s.line.subtitle_breaks=[{after:'你還',at:1.1}];
  const base=build();
  for(const post of ['按两代和末声大姐分三次亮字幕，称呼得等到人抬眼再落。','四块落在125.85秒前，字幕随声收掉，余下只留低风机声。','字幕隨聲收掉。']){
    s.post=post;assert.deepEqual(build().group,base.group);
  }
  for(const post of ['字幕隨聲收掉。另有可讀文字。','字幕机分三次亮字幕。','电视分三次亮字幕。','手机上字幕随声收掉。','投影分三次亮字幕。','分三次亮字幕，字幕要贴在车身。','画面字幕随声收掉。']){
    s.post=post;assert.throws(()=>build(true),/請保留逐鏡製作/);
  }
  delete s.line.subtitle_breaks;
  s.post='分三次亮字幕。';
  assert.throws(()=>build(true),/請保留逐鏡製作/);
});

test('續聲時點完整核對話窗，分批只查本鏡，不拿字幕推算',t=>{
  const {doc,s,build,run}=staggeredReply(t);
  delete s.line.subtitle_breaks;
  const full=build();
  assert.match(full.single.zh,/本鏡起算 1.5 秒續說/);
  const part=run(doc,'--partial','--check-only');
  assert.equal(part.status,0,part.stdout+part.stderr);
  assert.match(part.stdout+part.stderr,/resume_at.*分批.*整集/);
  s.line.cues[0].resume_at=s.duration;
  const outside=run(doc,'--partial','--check-only');
  assert.equal(outside.status,1,outside.stdout+outside.stderr);
  assert.match(outside.stdout+outside.stderr,/resume_at.*整句話窗內/);
  s.line.cues[0].resume_at=1.5;
  delete doc.story_link;
  delete doc.film_review;
  assert.throws(()=>build(true),/resume_at.*續聲需先對好整句話窗/);
});

test('水平距離及銀幕間距會進製作清單，逐鏡合併詞不洩漏',t=>{
  const {s,p,build}=timedPrompts(t);
  p.aspect='16:9';s.lens='36mm';
  const c={at:0,eye:[0,-4,1],look:[0,0,1],points:[
    {name:'驗證足',xyz:[0,0,1]},{name:'驗證邊',xyz:[.2,0,1.002]}],
    distances:[{a:'驗證足',b:'驗證邊',plane:'xy',max_m:.2}],
    screen_spans:[{a:'驗證足',b:'驗證邊',axis:'y',min_ratio:.004}]};
  s.frame_checks=[c];
  assert.throws(()=>build(true),/frame_checks.*間距.*驗證足.*驗證邊/);
  c.points[1].xyz[2]=1.012;
  const {single,group,plan}=build();
  const r=plan.shots[4].frameChecks[0];
  assert.equal(r.distances[0].meters,.2);
  assert.ok(r.screenSpans[0].ratio>.005);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/驗證足|驗證邊|screen_spans|screenSpans/);
});

test('朝向的左右距離在建置核對，反向擋下，驗證座標不混入送件詞',t=>{
  const {s,p,build}=timedPrompts(t);
  p.aspect='16:9';s.lens='35mm';
  const c={at:0,eye:[0,-5,1],look:[0,0,1],points:[
    {name:'布邊結',xyz:[.22,0,1.12]},{name:'衣襟中線',xyz:[0,0,1]}],
    distances:[{a:'布邊結',b:'衣襟中線',facing_xy:[0,-1],side:'left',min_m:.20}]};
  s.frame_checks=[c];
  const {single,group,plan}=build();
  assert.equal(plan.shots[4].frameChecks[0].distances[0].meters,.22);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/布邊結|衣襟中線|facing_xy/);
  c.points[0].xyz[0]=-.22;
  assert.throws(()=>build(true),/frame_checks.*左側.*布邊結.*衣襟中線/);
});

test('有限線段量距實際建置會攔離手，單鏡及合併詞不混入技術量點',t=>{
  const {s,p,build}=timedPrompts(t);
  p.aspect='16:9';s.lens='35mm';
  const c={at:0,eye:[0,-4,1],look:[0,0,1],points:[
    {name:'點位掌',xyz:[0,0,1.56]},{name:'點位左',xyz:[-1,0,1]},{name:'點位右',xyz:[1,0,1]}],
    distances:[{a:'點位掌',b:'點位左',segment_end:'點位右',max_m:.015}]};
  s.frame_checks=[c];
  assert.throws(()=>build(true),/frame_checks.*點位掌.*點位左.*點位右.*0\.5600/);
  c.points[0].xyz[2]=1.012;
  const {single,group,plan}=build();
  const result=plan.shots[4].frameChecks[0].distances[0];
  assert.equal(result.fraction,.5);assert.ok(Math.abs(result.meters-.012)<1e-7);
  assert.doesNotMatch(JSON.stringify({single,group,tasks:plan.tasks}),/點位|segment_end/);
});

test('局部時鐘混合故事話窗與鏡內卡字反應，不用鏡尾冒充說完',t=>{
  const {doc,s,build,run}=timedPrompts(t);
  s.line.type='對白';s.cast=structuredClone(doc.shots[3].cast);
  const after='你還沒拆？', anchor='男子縮回右手';
  s.line.cues=[{after,action:{zh:'1.75 秒｜'+anchor,en:'1.75s | he pulls his right hand back'}}];
  const reaction={shot:s.id,track:'performance',id:'pull',at:1.75,until:2,cue:'收手',purpose:'讓出位置',
    cue_after:after,after:'f1',anchor};
  doc.film_review.push(reaction);
  const full=build();
  assert.equal(full.plan.filmReview.rows[1].start,12.75);
  const check=(status,pattern)=>{
    const r=run(doc,'--partial','--check-only'),log=r.stdout+r.stderr;
    assert.equal(r.status,status,log);assert.match(log,pattern);
  };
  check(0,/pull.*前置.*整集/);
  reaction.at=1.65;
  check(0,/pull.*前置.*整集/);
  assert.throws(()=>build(true),/卡字動作與整句台詞|卡字時序/);
  reaction.at=1.2;
  check(1,/卡字時序衝突/); // 1.25 seconds of dialogue cannot fit.
  reaction.at=1.75;
  doc.film_review[0].until=1.85;
  check(1,/卡字時序衝突/);
  doc.film_review[0].until=1.75;
  check(0,/局部時鐘/);
  assert.equal(build().plan.filmReview.rows[1].fingerprint,full.plan.filmReview.rows[1].fingerprint);
});

test('外置字幕與前一句實體動作、擬音或揭字限制分開看',t=>{
  const {s,build}=timedPrompts(t);
  const a=build();
  for(const post of ['听字落后才提起手机的摩擦声。枝擦放在3.6及4.7秒。女儿电话后配按镜内0.1–2.2秒，外置字幕跟声。','0.5–1.2秒与2.1–2.95秒同一张纸分两次拆。3.1秒起报四。外置字幕跟声。','不要提前出字幕。女儿电话后配，外置字幕跟声。','先别出字幕，外置字幕跟声。','手機放回桌面，獨立字幕隨聲。','後半句等她抬頭。外置字幕跟聲。','分三次敲門，外置字幕跟聲。','先抬手機。然後外置字幕跟聲。']){
    s.post=post;const b=build();
    assert.deepEqual(b.group,a.group);
    assert.deepEqual(b.plan.shots[4].subtitles,a.plan.shots[4].subtitles);
  }
  for(const post of ['外置字幕貼到手機上。','手机里有外置字幕。','外置字幕在手机亮起。','手機播放。此處疊加外置字幕。','手放下，字幕写在纸上。外置字幕跟声。','不要提前出字幕。','后半句出字幕，外置字幕跟声。','外置字幕跟声。分两次出字。','字幕分两段显示，外置字幕跟声。','手機顯示外置字幕。','塔上叠加2036字样，外置字幕跟声。']){
    s.post=post;assert.throws(()=>build(true),/請保留逐鏡製作/,post);
  }
});
test('句末動作不添停頓，無指定停口的卡字只標整句',t=>{
  const {s,build}=staggeredReply(t);
  const [q]=s.line.cues;
  delete q.resume_at;
  q.action={zh:'1 秒｜他垂眼',en:'1s | eyes lower'};
  const split=build();
  assert.match(split.single.zh,/整句時窗/);
  assert.doesNotMatch(split.single.zh,/含停頓/);
  assert.match(split.group.en,/whole line/);
  assert.doesNotMatch(split.group.en,/including pauses/);
  q.after='拆？';
  q.action={zh:'1.75 秒｜他垂眼',en:'1.75s | eyes lower'};
  const after=build();
  for(const s of [after.single,after.group]){assert.doesNotMatch(s.zh,/整句|停頓/);assert.doesNotMatch(s.en,/whole line/);}
});
test('明示續聲夾著下一個字時不可同時收聲',t=>{
  const {s,build}=staggeredReply(t);
  s.line.cues.push({after:'沒',action:{zh:'1.5 秒｜他吐完這字',en:'1.5s | he finishes this word'}});
  assert.throws(()=>build(true),/resume_at/);
});
test('帶停頓的整句時窗不讓首段佔滿，逐鏡和合併、兩種語言都覆核',t=>{
  const {s,build}=staggeredReply(t);
  const {single,group}=build();
  inOrder(single.zh,['整句含停頓','本鏡起算 0.5–1.75 秒','“你還”','1s | 他閉嘴','本鏡起算 1.5 秒續說','“沒拆？”']);
  inOrder(group.zh,['整句含停頓','合併段起算 3–4.25 秒','“你還”','3.5s | 他閉嘴','合併段起算 4 秒續說','“沒拆？”']);
  inOrder(single.en,['whole line including pauses','shot-local 0.5–1.75s','"你還"','shot-local 1.5s','"沒拆？"']);
  inOrder(group.en,['whole line including pauses','group-local 3–4.25s','"你還"','group-local 4s','"沒拆？"']);
  delete s.line.cues[0].resume_at;
  const flexible=build();
  assert.match(flexible.group.zh,/整句含停頓/);
  assert.doesNotMatch(flexible.single.zh,/秒續說/);
});
test('單句外置字幕不用偽造分句時碼，逐段掃描及已選段一致，仍攔畫內字',t=>{
  const {doc,s,build,run}=timedPrompts(t);
  assert.ok(!s.line.subtitle_breaks);
  const base=build();
  for(const post of ['遠處輪聲不斷。外置字幕跟聲。','独立字幕按原声收掉。','Sidecar captions follow the call.','External subtitles follow speech.']){
    s.post=post;
    const after=build();
    assert.deepEqual(after.group,base.group);assert.deepEqual(after.plan.shots[4].subtitles,base.plan.shots[4].subtitles);
  }
  for(const post of ['字幕跟声。','外置字幕分三次亮字幕。','外置字幕分三段出字。','外置字幕跟聲。另有內嵌字幕。','手機顯示外置字幕。','畫面上是外置字幕跟聲。','External captions. Readable address.','Burned-in external captions.','投影外置字幕。','先看2026，年號貼在高塔上。外置字幕跟聲。']){
    s.post=post;assert.throws(()=>build(true),/請保留逐鏡製作/);
  }
  s.post='外置字幕跟聲。';
  delete doc.merges;
  const a=doc.shots[3];
  for(const q of [a,s])q.video_inputs={mode:'reference',references:[{asset:'C02-a 設定圖',use:{zh:'眼鏡',en:'glasses'}}]};
  const check=()=>JSON.parse(run(doc,'--merge-review').stdout).cuts[3];
  assert.equal(check().state,'available');
  s.post='畫面出字幕。';assert.equal(check().state,'separate');
});
