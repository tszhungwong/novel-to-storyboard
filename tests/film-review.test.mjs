import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {examples,readJson} from './fixtures/seed.mjs';
import {filmReview,filmMarkdown} from '../plugin/shared/scripts/film_review.mjs';
import {compareDirection} from '../plugin/shared/scripts/export_director_review.mjs';

const event={id:'look',shot:'a',cue:'抬眼',purpose:'認出來客',track:'performance'};
const shots=[{id:'a',duration:3,take_review:{events:[{id:'eyes',at:1,frame:'抬眼'}]}},{id:'b',duration:2}];
const plan={episode:'EP01',languages:['zh'],shots:shots.map(s=>({...s,video:s.id})),
  directorSupervision:{paper:[{shot:'a',start:0,end:3},{shot:'b',start:3,end:5}],beats:[],choices:[]},
  tasks:['a','b','g'].map(id=>({id,prompts:{zh:id==='g'?'轉身':'抬眼'}})),
  merges:[{id:'group',video:'g',shots:[{id:'a'},{id:'b'}]}]};
function build(rows,p=plan,options={}){
  const messages=[];
  const review=filmReview(rows,shots,p,{issue:(id,m)=>messages.push([id,m]),...options});
  assert.equal(messages.length,review.rows.flatMap(r=>r.problems).length);
  return review;
}

test('取樣點移速獨立核對動作中段、實測路程下限與整體時窗，舊稿不猜同名部位',()=>{
  const row={...event,track:'movement',distance:1,speed:1,sample_point:'手環'};
  const fresh=()=>[0,1,2,2.5,3].map((at,i)=>({at,points:[
    {name:'手環',xyz:[0,0,[0,0,0,.8,1][i]]},
    {name:'影子',xyz:[0,i,0]}]}));
  const run=(item,samples=fresh(),opts={})=>{
    const first={...shots[0],frame_checks:samples};
    return filmReview([item],[first,shots[1]],plan,{issue:()=>{},...opts}).rows[0];
  };
  const tooFast=run(row);
  assert.equal(tooFast.status,'conflict');
  assert.match(tooFast.problems.join(' '),/手環.*2–2\.5.*1\.6.*1/);
  assert.match(filmMarkdown({rows:[tooFast]}),/手環/);
  const samples=fresh();
  samples[3].points[0].xyz=[.3,.4,0];
  assert.match(run({...row,speed:3},samples).problems.join(' '),/路程/);
  samples[3].points[0].xyz=[0,0,.5];
  const pass=run(row,samples);
  assert.deepEqual(pass.problems,[]);
  assert.equal(pass.sampledMeters,1);
  assert.equal(pass.peakMinSpeed,1);
  assert.notEqual(pass.fingerprint,tooFast.fingerprint);
  assert.deepEqual(run({...row,at:2,distance:1},samples).problems,[]);
  assert.deepEqual(run({...row,at:1,until:2,distance:1}).problems,[]);
  assert.match(run({...row,until:2.25}).problems.join(' '),/端點/);
  const skipped=fresh();
  skipped[2].points.shift();
  assert.match(run(row,skipped).problems.join(' '),/手環.*取樣/);
  assert.match(run({...row,sample_point:'找不到'}).problems.join(' '),/找不到/);
  for(const invalid of [{end_shot:'b'},{track:'read'},{distance:undefined,speed:undefined}]){
    const record=JSON.parse(JSON.stringify({...row,...invalid}));
    assert.throws(()=>run(record),/sample_point/);
  }
  const {sample_point,...legacy}=row;
  assert.deepEqual(run({...legacy,subject:'手環'}).problems,[]);
  assert.deepEqual(run({...row,story_id:'t'},fresh(),{partial:true}).problems,[]);
});

test('同一成片時鐘保留並行、聲橋、剪點、場外距離及前置順序',()=>{
  const r=build([
    {...event,id:'arrive',track:'movement',end_shot:'b',until:1,distance:9,speed:2,subject:'人',from:'東',to:'西'},
    {...event,id:'again',track:'movement',shot:'b',subject:'人',from:'東',to:'門',after:'arrive'},
    {...event,id:'bell',track:'effect',cue:'鐘聲',at:2,end_shot:'b',until:.5},
    {...event,id:'bell2',track:'effect',cue:'鐘聲',shot:'b'},
    {...event,id:'letter',track:'read',minimum:4},
    {...event,id:'eyes',track:'read',cue:'認臉'},
    {...event,id:'glow',track:'vfx',mask:'煙遮字'},
    {...event,id:'parallel',track:'camera'}
  ]);
  const row=id=>r.rows.find(x=>x.id===id);
  assert.equal(row('bell').seconds,1.5);
  assert.equal(row('parallel').status,'review');
  for(const [id,re] of [['arrive',/4.5s/],['again',/前置.*不連續.*重疊/],['bell2',/同聲/],['letter',/至少/],['glow',/遮擋/],['eyes',/同時/]])
    assert.match(row(id).problems.join(' '),re);
});

test('24 格跨切點不借格：畫外移動連續計時，末段只剩本段的可用時間',()=>{
  const f=1/24;
  const cuts=['leave','insert','arrive','answer'].map((id,i)=>({id,duration:(i===1?4:1)*f}));
  const paper=cuts.map((s,i)=>({shot:s.id,start:[0,.041667,.208333,.25][i],end:[.041667,.208333,.25,.291667][i]}));
  const p={shots:cuts,tasks:[],directorSupervision:{paper,beats:[],choices:[]}};
  const route={...event,id:'walk',shot:'leave',end_shot:'insert',track:'movement',subject:'車長',distance:5*f,speed:1};
  const arrive={...event,id:'there',shot:'arrive',after:'walk',until:.041667,minimum:f};
  const answer={...event,id:'reply',shot:'answer',after:'there',minimum:2*f};
  const visible={...event,id:'sign',shot:'insert',at:f,until:3*f,mask:'門框',obscured:f,minimum:f};
  const flagged=[];
  const review=filmReview([route,arrive,answer,visible],cuts,p,{issue:id=>flagged.push(id)});
  assert.deepEqual(flagged,['answer']);
  const row=id=>review.rows.find(r=>r.id===id);
  assert.equal(row('walk').end,row('there').start);
  assert.equal(row('there').end,row('reply').start);
  assert.deepEqual([row('sign').start,row('sign').end,row('sign').visibleSeconds],[.083333,.166667,.041667]);
  for (const id of ['walk','there','sign']) assert.deepEqual(row(id).problems,[]);
  assert.match(row('reply').problems.join(),/至少需 0.083333s，僅有 0.041667s/);
  assert.throws(()=>filmReview([{...arrive,at:f}],cuts,p,{}),/超出成片/);
  assert.throws(()=>filmReview([{...arrive,until:2*f}],cuts,p,{}),/超出成片/);
});

test('後製原文和送件動作分軌鎖定，不能用鄰鏡、否定句或模型詞代答',()=>{
  const p=structuredClone(plan);
  p.merges=[];
  const hold={...event,anchor:'抬眼',post_anchor:'投影淡入'};
  const one=()=>build([hold],p).rows[0];
  p.shots[1].post='投影淡入';
  p.tasks[0].prompts.zh='抬眼。投影淡入。';
  assert.match(one().problems.join(),/後製.*投影淡入/);
  p.shots[0].post='沒有投影淡入';
  assert.equal(one().status,'conflict');
  p.shots[0].post='投影淡入，保留輪廓。';
  p.tasks[0].prompts.zh='抬眼';
  const accepted=one();
  assert.deepEqual(accepted.problems,[]);
  assert.match(filmMarkdown({rows:[accepted]}),/後製.*投影淡入/);
  p.shots[0].post='投影淡入，保留原曝光。';
  assert.notEqual(accepted.fingerprint,one().fingerprint);
  p.tasks[0].prompts.zh='轉身';
  assert.match(one().problems.join(),/送件詞缺原文/);
  assert.throws(()=>build([{...hold,end_shot:'b'}],p),/post_anchor.*單鏡/);
});

test('逐鏡與合併原文、時限、指紋及證據不能代簽或跨版沿用',()=>{
  const [r]=build([{...event,take:'eyes',anchor:'抬眼'}]).rows;
  assert.match(r.problems.join(),/缺原文.*g/);
  assert.equal(r.event.id,'eyes');
  assert.equal(build([{...event,take:'unknown'}]).rows[0].status,'conflict');
  const linked={...event,alternate:'先拍手',cost:'少看表情',take:'eyes'};
  const first=build([linked]);
  const reviewed={...linked,basis:first.rows[0].fingerprint,level:2,result:'verified',proof:'讀稿紀錄 p2'};
  const accepted=build([reviewed]);
  assert.equal(accepted.rows[0].status,'verified');
  assert.match(filmMarkdown(accepted,'en'),/Film review.*[\s\S]*L2/);
  assert.equal(build([reviewed],plan,{documents:['新版劇本']}).rows[0].status,'review');
  const recut={...plan,sceneDirection:[{shots:[{id:'a'}],notes:[{text:'改了場次光線'}]}]};
  assert.ok(build([reviewed],recut).rows[0].stale);
  const update=JSON.parse(JSON.stringify(plan));
  update.tasks[2].prompts.zh='新版';
  const changed=build([reviewed],update);
  assert.ok(changed.rows[0].stale);
  const diff=compareDirection({...plan,filmReview:accepted},{...update,filmReview:changed});
  assert.deepEqual(diff.recheckFilmReview,['look']);
  const later={...event,id:'later',shot:'b',after:'look'};
  const old=build([event,later]).rows[1];
  assert.ok(build([{...event,cue:'停住'},{...later,basis:old.fingerprint}]).rows[1].stale);
});

test('追到上游合併任務，換鍵序不失效，手動衝突保留優先級',()=>{
  const p=JSON.parse(JSON.stringify(plan));
  p.merges[0].shots=[{id:'a'}];
  p.tasks[1].inputs=[{taskId:'a'}];
  const r={...event,shot:'b',anchor:'抬眼'};
  const before=build([r],p).rows[0];
  assert.deepEqual(before.problems,[]);
  const stored={basis:before.fingerprint,...Object.fromEntries(Object.entries(r).reverse())};
  assert.equal(build([stored],p).rows[0].stale,false);
  p.tasks[2].prompts.zh='更改上游合併詞';
  const [changed]=build([{...stored,result:'conflict'}],p,{partial:true}).rows;
  assert.equal(changed.stale,true);
  assert.equal(changed.status,'conflict');
});

test('時間越界、缺鏡、循環、未知欄位及空證據不得靜默通過',()=>{
  for(const bad of [[],[event,event],[{...event,after:'look'}],[{...event,after:'x'},{...event,id:'x',after:'look'}],
    ...[{track:'fake'},{shot:'unknown'},{until:4},{at:3},{level:6},{extra:3},{result:'verified'},{alternate:'備選'},{speed:0}].map(r=>[{...event,...r}])])
    assert.throws(()=>build(bad),/film_review/);
  assert.equal(build([{...event,shot:'later'}],plan,{partial:true}).rows.length,0);
});

test('同源輸出且提示詞不含內部批註，資料錯誤不覆蓋已建置檔',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'film-review-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=f=>path.join(dir,f);
  const raw=readJson(path.join(examples,'EP01.json'));
  for(const f of ['bible.json','director-plan.md','EP01-director-treatment.md','EP01-performance.md'])
    fs.copyFileSync(path.join(examples,f),file(f));
  const script=fileURLToPath(new URL('../plugin/shared/scripts/build_storyboard.mjs',import.meta.url));
  const shot=raw.shots[0].id;
  const run=(rows,success=true)=>{
    const data={...raw,director_supervision:{version:'1',blueprint:{theme:'信任',priority:'反應'},beats:[{shot,focus:'手',purpose:'選擇'}]},film_review:rows};
    fs.writeFileSync(file('EP01.json'),JSON.stringify(data));
    const r=spawnSync(process.execPath,[script,'bible.json','EP01.json','--workbench','--production-plan','plan.json'],{cwd:dir,encoding:'utf8'});
    assert.equal(r.status,success?0:1,r.stdout+r.stderr);
    return readJson(file('plan.json'));
  };
  const base=run(undefined);
  const rec={...event,shot,minimum:99,cue:'內審 </script> 別外傳'};
  const result=run([rec]);
  assert.equal(result.filmReview.rows[0].status,'conflict');
  assert.deepEqual(base.tasks,result.tasks);
  const read=name=>fs.readFileSync(file('out/EP01-'+name),'utf8');
  for (const f of ['storyboard.md','storyboard_final.md']) assert.match(read(f),/影片複核[\s\S]*內審 &lt;\/script&gt;/);
  const data=JSON.parse(read('workbench.html').split('id="data">')[1].split('</script>')[0]);
  assert.deepEqual(data.filmReview,result.filmReview);
  assert.deepEqual(run([{...rec,until:999}],false),result);
});

test('卡字鎖核對合併詞，保留後配及聽完才停步的選擇',()=>{
  const stop={...event,cue:'鞋尖收回門內',anchor:'鞋尖收回門內',cue_after:'等我。',at:2};
  const context={speech:{start:0,end:2},parts:[
    {after:'別走，',quote:'“別走，”',action:'她繼續走'},
    {after:'等我。',quote:'“等我。”',action:stop.anchor}
  ]};
  const options={cueContext:()=>context};
  const p=JSON.parse(JSON.stringify(plan));
  const text='“別走，”她繼續走。“等我。”';
  p.merges[0].shots=[{id:'a',start:0,end:3},{id:'b',start:3,end:5}];
  const merged=body=>'0–3s | a | '+body+'\n3–5s | b｜硬切 旅客走遠。';
  for (const t of p.tasks) t.prompts.zh=text+stop.anchor;
  p.tasks[2].prompts.zh=merged(text+stop.anchor);
  assert.equal(build([stop],p,options).rows[0].status,'review');
  assert.throws(()=>build([{...stop,at:1}],p,options),/整句台詞/);
  assert.throws(()=>build([{...stop,cue_after:'等我'}],p,options),/line.cues/);
  context.speech.end=26/24;
  assert.equal(build([{...stop,at:26/24}],p,options).rows[0].start,1.083333);
  assert.throws(()=>build([{...stop,at:25/24}],p,options),/整句台詞/);
  p.tasks[2].prompts.zh=merged(stop.anchor+text);
  assert.throws(()=>build([stop],p,options),/g 送件詞/);
  for (const part of context.parts) part.quote='';
  for (const t of p.tasks) t.prompts.zh='她繼續走。'+stop.anchor;
  p.tasks[2].prompts.zh=merged('她繼續走。'+stop.anchor);
  assert.equal(build([stop],p,options).rows[0].status,'review');
});

test('合併詞只在所屬完整段界內驗卡字，逐鏡、模板、共用導言及剪輯尾量都不能代答',()=>{
  const p=structuredClone(plan);
  p.merges[0].shots=[{id:'a',start:0,end:3},{id:'b',start:3,end:5}];
  const q='“上車。”', action='左手離開扶梯', ok=q+action;
  const cue={...event,anchor:action,cue_after:'上車。'};
  const options={cueContext:()=>({parts:[{after:'上車。',quote:q,action}]})};
  const make=(a,b,head='',tail='')=>head+'\n0–3s | a | '+a+'\n3–5s | b｜硬切 '+b+'\n5–6s | '+tail;
  for (const task of p.tasks) task.prompts.zh=ok;
  const check=(str,row=cue)=>{p.tasks[2].prompts.zh=str;return build([row],p,options).rows[0]};
  assert.deepEqual(check(make(ok,q)).problems,[]);
  for(const str of [make(q,action),make('',ok),make(action,q,q),make(q,'','',action),make(ok,action),ok,
    make(ok,q).replace(' | b｜',' | bad｜').replace(' | a | ',' | abc | '),
    make(q,action).replace('3–5s | b｜硬切 ',''),
    make(q,action).replace('3–5s | b｜硬切 ','0–3s | a | ')]) {
    assert.throws(()=>check(str),/film_review look.*a.*g/);
  }
  assert.throws(()=>check(make(q,ok),{...cue,shot:'b',end_shot:'a'}),/鏡序倒置/);
  assert.throws(()=>check(make(q,q,'',action),{...cue,shot:'b'}),/b.*g/);
  assert.deepEqual(check(make(q,ok),{...cue,shot:'b'}).problems,[]);
  const plain={...event,anchor:action};
  assert.match(check(make(q,action),plain).problems.join(),/缺原文.*g/);
  assert.deepEqual(check(make(action,action),plain).problems,[]);
  assert.deepEqual(check(make(q,action),{...plain,end_shot:'b'}).problems,[]);
  p.referenceTemplates={g:{prompts:{zh:make(q,action)}}};
  assert.throws(()=>check(make(ok,q)),/g.*模板/);
  assert.match(check(make(ok,q),plain).problems.join(),/g.*模板/);
  p.referenceTemplates={a:{prompts:{zh:q}}};
  assert.throws(()=>check(make(ok,q)),/a.*模板/);
  p.referenceTemplates={};
  p.tasks[0].prompts.zh=action;
  options.cueContext=()=>({parts:[{after:'上車。',quote:'',action}]});
  assert.deepEqual(check(make(action,'')).problems,[]);
  assert.throws(()=>check(make('',action)),/a.*g/);
});

test('「沒有抬眼」不能代替「抬眼」，寫明要壓住反應和「分別」不受影響',()=>{
  const p=structuredClone(plan);
  p.merges[0].shots=[{id:'a',start:0,end:3},{id:'b',start:3,end:5}];
  const q='“回來。”', row={...event,anchor:'抬眼',cue_after:'回來。'};
  function check(action,render,rec=row) {
    p.tasks[0].prompts.zh=q+action;
    p.tasks[2].prompts.zh='0–3s | a | '+q+render+'\n3–5s | b｜硬切 她走開';
    return build([rec],p,{cueContext:()=>({parts:[{after:'回來。',quote:q,action}]})}).rows[0];
  }
  assert.throws(()=>check('他抬眼','他没有抬眼'),/g.*抬眼/);
  assert.throws(()=>check('他未抬眼','他抬眼'),/line.cues.*抬眼/);
  assert.match(check('抬眼','他未抬眼',{...event,anchor:'抬眼'}).problems.join(),/抬眼.*g/);
  assert.deepEqual(check('他沒有抬眼','他沒有抬眼',{...row,anchor:'沒有抬眼'}).problems,[]);
  assert.deepEqual(check('兩人分別抬眼','兩人分別抬眼').problems,[]);
});

test('缺少分段時標不退回整組搜尋，普通事件只提示，卡字不許出件',()=>{
  const p=structuredClone(plan);
  for(const t of p.tasks) t.prompts.zh='“回來。”抬眼';
  const row={...event,anchor:'抬眼'};
  const options={cueContext:()=>({parts:[{after:'回來。',quote:'“回來。”',action:'抬眼'}]})};
  assert.match(build([row],p).rows[0].problems.join(),/g.*a.*段/);
  assert.throws(()=>build([{...row,cue_after:'回來。'}],p,options),/a.*g.*段/);
});

test('可辨秒數扣掉遮蔽時間，不把整鏡當成閱讀時間',()=>{
  const x={...event,at:1,until:3,obscured:1.5,mask:'背影',minimum:1};
  const r=build([x]).rows[0];
  assert.equal(r.visibleSeconds,.5);
  assert.match(r.problems.join(' '),/可辨/);
  assert.throws(()=>build([{...x,obscured:3}]),/遮擋/);
});

test('跨切唯一可見上限小於最低表演時間，聲音、裁餘和相鄰鏡都不能補足',()=>{
  const check=(raw,key='people')=>{
    const events=[];
    const x=filmReview([{...event,subject:'小梅',at:2,end_shot:'b',until:.8,minimum:1.4,...raw}],shots,plan,{
     issue:(id,m)=>events.push(m),visibility:(s,r)=>s.id==='b'&&key==='people'?'主體在畫外':null
    });
    return x.rows[0];
  };
  const missing=check({});
  assert.equal(missing.status,'conflict');
  assert.equal(missing.visibleSeconds,1);
  assert.match(missing.problems.join(),/b.*1s.*1.4s/);
  assert.equal(check({minimum:1}).problems.length,0);
  assert.equal(check({track:'ambience'}).problems.length,0);
  assert.equal(check({track:'read'},'visible').problems.length,0);
  assert.equal(check({mask:'短暫被擋',obscured:.5}).visibleSeconds,1);
  assert.equal(check({at:1.6}).problems.length,0);
});

test('局部時鐘不能把同鏡故事事件擴成整鏡而誤判先後與重疊',()=>{
  const a={...event,id:'lift',story_id:'up',track:'movement',subject:'甲'},
    b={...a,id:'place',story_id:'down',after:'lift'};
  const storyTimes=new Map([['up',{at:53,until:53.6}],['down',{at:53.6,until:54}]]);
  const options={partial:true,storyTimes};
  for (const pair of [[a,b],[b,a]]) {
    const r=build(pair,plan,options);
    assert.ok(r.rows.every(x=>x.status==='review'&&!x.problems.length),JSON.stringify(r));
  }
  // Explicit shot times remain authoritative for the draft, including real collisions.
  const local=build([{...a,at:.1,until:1.3},{...b,at:1,until:1.6}],plan,options);
  assert.match(local.rows[1].problems.join(' '),/前置.*重疊/);
  storyTimes.set('up',{at:53,until:53.8});
  assert.match(build([a,b],plan,options).rows[1].problems.join(' '),/前置.*重疊/);
  assert.match(build([a,b],plan,{storyTimes}).rows[1].problems.join(' '),/前置.*重疊/);
});

test('分批重算故事指紋，不能把省略的時窗報成來源變動或代替整集簽核',()=>{
  const one={...event,story_id:'blink'},two={...event,id:'reply',story_id:'answer',shot:'b',after:'look'};
  const storyTimes=new Map([['blink',{at:.7,until:1.8}],['answer',{at:3.2,until:4}]]);
  const full=[{...one,at:.7,until:1.8},{...two,at:.2,until:1}];
  const baseline=build(full).rows;
  const proof=(r,i)=>({...r,basis:baseline[i].fingerprint,proof:'核對畫幅',level:1,result:'verified'});
  const draft=[one,two].map(proof),partial={partial:true,storyTimes};
  const same=build(draft,plan,partial).rows;
  assert.deepEqual(same.map(r=>[r.stale,r.status,r.problems]),[[false,'review',[]],[false,'review',[]]]);
  assert.deepEqual(same.map(r=>[r.start,r.end]),[[0,3],[3,5]]);
  assert.deepEqual(build(full.map(proof)).rows.map(r=>r.status),['verified','verified']);
  const altered=[{...draft[0],cue:'瞄一眼'},draft[1]];
  for (const r of build(altered,plan,partial).rows) assert.ok(r.stale && r.status==='review');
  assert.ok(build([{...draft[0],at:.2}],plan,partial).rows[0].stale);
  const shifted={partial:true,storyTimes:new Map([['blink',{at:70,until:71}],['answer',{at:73,until:74}]])};
  for (const r of build(draft,plan,shifted).rows) {
    assert.equal(r.status,'review');
    assert.equal(r.basisDeferred,true);
    assert.ok(!r.problems.some(p=>p.includes('來源已改')));
  }
  assert.ok(build([{...full[0],cue:'瞄一眼',basis:baseline[0].fingerprint}]).rows[0].stale);
});

test('局部時鐘混合兩個來源只延後無法判定的邊界，能證明的早晚照查',()=>{
  const fixed={...event,id:'first',until:1.6};
  const link={...event,id:'next',after:'first',story_id:'listen'};
  const storyTimes=new Map([['listen',{at:55.1,until:56.6}]]);
  const read=(a,b)=>build([a,b],plan,{partial:true,storyTimes}).rows.find(r=>r.id==='next');
  assert.match(read(fixed,link).problems.join(),/前置/);
  const draft=read({...fixed,until:.8},link);
  assert.equal(draft.status,'review');assert.deepEqual(draft.problems,[]);
  assert.equal(draft.orderDeferred,true);
  assert.match(read({...fixed,until:.8},{...link,until:2.2}).problems.join(),/前置/);
  assert.equal(read({...fixed,until:.8},{...link,until:2.3}).orderDeferred,undefined);
  const early={...event,story_id:'listen',id:'first'};
  const exact={...event,id:'next',after:'first',at:1.7};
  assert.match(read({...early,at:.25},exact).problems.join(),/前置/);
  assert.equal(read({...early,at:.2},exact).orderDeferred,undefined);
  assert.equal(read(early,exact).orderDeferred,true);
  assert.match(read(early,{...exact,at:1.49}).problems.join(),/前置/);
  assert.equal(read({...early,end_shot:'b'},{...exact,shot:'b',at:.9}).orderDeferred,true);
  assert.match(read({...early,end_shot:'b'},exact).problems.join(),/前置/);
});
