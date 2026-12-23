import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {examples,readJson} from './fixtures/seed.mjs';
import {directorSupervision,directorMarkdown} from '../plugin/shared/scripts/director_supervision.mjs';
import {reviewText,compareDirection} from '../plugin/shared/scripts/export_director_review.mjs';
import {reviewCommand} from '../plugin/shared/scripts/review_stages.mjs';
import {reviewSnapshot} from '../plugin/shared/scripts/project_workbench.mjs';

const dir=fileURLToPath(new URL('../plugin/shared/scripts/',import.meta.url));
const base={version:'v1',blueprint:{theme:'保留未知',priority:'先見信封',_private:'note'},
  beats:[{shot:'EP01-001',focus:'信封',purpose:'建立不安',levels:[3,2,null,1]}]};
const source=[{id:'EP01-001',duration:2,action:'窗外',video_beats:[{at:1,text:'轉身'}]},
  {id:'EP01-002',duration:1.5,action:'向前',sound:'輕響'}];
function inspect(input, partial=false){
  const errors=[], hints=[];
  const data=directorSupervision(input,source,{groups:[{id:'G01',segments:[{id:'EP01-002',start:2}]}],partial,
    value:v=>v||'',audio:s=>s.sound,err:(k,m)=>errors.push(k+' '+m),hint:(k,m)=>hints.push(k+' '+m)});
  return {data,errors,hints};
}
function temp(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'director-217-'));
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  return cwd;
}

test('統籌為選填，未知鍵、錯拍、前後依據與虛填媒體不得靜默匯出',()=>{
  assert.deepEqual(inspect(),{errors:[],hints:[],data:undefined});
  for(const invalid of [null,{}, {...base,verdict:3}, {...base,blueprint:{theme:'t',priority:'p',extra:'x'}},
    {...base,arcs:{}},{...base,choices:[{shot:'EP01-001'}]}, {...base,screen:[{shot:'EP01-001'}]},
    {...base,reviews:[{shot:'EP01-001',role:'攝影',issue:'太暗',fix:'補光',status:'resolved',evidence:'media'}]},
    ...[{shot:'lost'},{at:2},{at:null},{at:-1},{at:1.01,anchor:'轉身'},{levels:[1,2,null,7]},{fallback:'無風險'},
      {levels:null},{wrong:'field'},{focus:''}].map(b=>({...base,beats:[{...base.beats[0],...b}]})),
    {...base,beats:[base.beats[0],base.beats[0]]}]){
    const r=inspect(invalid);
    assert.ok(r.errors.length && !r.data,JSON.stringify(invalid));
  }
  assert.equal(inspect({...base,beats:[{...base.beats[0],shot:'later'}]},true).data.beats.length,0);
});
test('時間從剪入順序推算，提示不代替審核，盲讀不洩漏意圖或詳細欄位',()=>{
  const {data,errors,hints}=inspect({...base, beats:[
    {shot:'EP01-002',at:1,focus:'眼睛',purpose:'改變期待',risk:'遮臉',fallback:'調整景別',levels:[5,4,4,4],reveal:'新消息'},
    {...base.beats[0],at:1,anchor:'轉身'},base.beats[0]],
    audience:'未明白伏筆', verdict:'保留懸念', screen:[{shot:'EP01-001',picture:'路燈',sound:'汽笛'}],
    arcs:[{character:'郵差',from:'低頭',turn:'聽見',to:'停住'}],
    choices:[{shot:'EP01-002',conflict:'逆光',decision:'剪影',reason:'神秘',cost:'失去眼神',check:'輪廓'}],
    reviews:[{shot:'EP01-002',role:'剪輯',issue:'疑慮',fix:'待試',status:'open',evidence:'text'}]});
  assert.deepEqual(errors,[]);assert.equal(hints.length,4);
  assert.deepEqual(data.beats.map(b=>[b.start,b.end,b.groupAt]),[[0,1,undefined],[1,2,undefined],[3,3.5,3]]);
  const en=directorMarkdown(data,'en');
  assert.match(en,/Director overview[\s\S]*G01 \+3s[\s\S]*Fallback/);
  assert.doesNotMatch(en,/note/);
  const plan={episode:'EP01',directorSupervision:data,shots:source,languages:['en'],tasks:[
    {kind:'video_t2v',id:'clip',model:'override',duration:4,inputs:[
      {role:'first_frame',taskId:'first'},{role:'reference',use:{en:'Light'},taskId:'img'}]}]};
  assert.equal(reviewText(plan,'audience'),'0–2s\n路燈\n汽笛\n\n2–3.5s\n向前\n輕響');
  assert.doesNotMatch(reviewText(plan,'picture'),/汽笛|輕響/);
  assert.doesNotMatch(reviewText(plan,'sound'),/路燈|向前/);
  assert.match(reviewText(plan,'continuous'),/1s 轉身/);
  assert.match(reviewText(plan,'feasibility'),/遮臉[\s\S]*override[\s\S]*first_frame first\nreference 1 img Light/);
  assert.throws(()=>reviewText(plan,'no'));
  assert.throws(()=>reviewText({...plan,shots:source.slice(1)},'audience'));
  assert.throws(()=>reviewText({...plan,shots:source.slice().reverse()},'audience'));
});
test('同集返修追查上游圖、接鏡與合併；純創作改動不強迫重做媒體',()=>{
  const old={episode:'EP01',directorSupervision:inspect(base).data,shots:source,
    merges:[{id:'G',shots:[{id:'EP01-002'}],video:'v'}],tasks:[{id:'img'},{id:'frame',inputs:[{taskId:'img'}]},
      {id:'v',inputs:[{taskId:'frame'}],shotId:'EP01-002'}]};
  const edited=structuredClone(old);
  edited.directorSupervision.blueprint[0].text='重看全片';
  assert.ok(compareDirection(old,edited).wholeEpisode);
  assert.deepEqual(compareDirection(old,edited).tasks,[]);
  edited.tasks[0].sourceFile='changed';
  const out=compareDirection(old,edited);
  assert.deepEqual(out.shots,['EP01-002']);
  assert.deepEqual(out.neighbors,['EP01-001']);
  assert.deepEqual(out.merges,['G']);
  assert.deepEqual(out.tasks,['img','frame','v']);
  edited.directorSupervision.beats[0].focus='公車';
  assert.ok(compareDirection(old,edited).shots.includes('EP01-001'));
  assert.throws(()=>compareDirection(old,{...edited,episode:'EP02'}));
});
test('只換合併影片也要追到成員影片的可選參考、脈絡和下游任務',()=>{
  const first=source[0].id,second=source[1].id;
  const old={episode:'EP01',directorSupervision:inspect(base).data,shots:[{...source[0],video:'clip'},source[1]],
    merges:[{id:'G',shots:[{id:first}],video:'group'}],tasks:[
      {id:'last',priorGate:'frame'},{id:'use',context:[{taskId:'last'}],shotId:second},
      {id:'frame',optionalReferences:[{taskId:'clip'}]},{id:'clip'},{id:'group'}]};
  const next=structuredClone(old);
  next.tasks[4].prompts={zh:'新版'};
  const out=compareDirection(old,next);
  assert.deepEqual(out.shots.sort(),[first,second]);
  assert.deepEqual(out.tasks,['group','clip','frame','last','use']);
  assert.deepEqual(out.merges,['G']);
});
test('簽核摘要只讀，不寫進任務、不儲存使用者原話，內容變動如實回報',t=>{
  const cwd=temp(t),p=path.join(cwd,'plan.json');
  const plan={directorSupervision:base};
  fs.writeFileSync(p,JSON.stringify(plan));
  assert.equal(reviewSnapshot(p,plan),undefined);
  reviewCommand(p,'init',['board']);
  assert.equal(reviewSnapshot(p,plan).state,'draft');
  const batch=reviewCommand(p,'submit',['board','plan='+p]);
  assert.equal(reviewSnapshot(p,plan).pending,1);
  reviewCommand(p,'approve',['board',batch.current.version,'fixture only','plan']);
  assert.equal(reviewSnapshot(p,plan).state,'complete');
  assert.ok(!JSON.stringify(reviewSnapshot(p,plan)).includes('fixture'));
  assert.equal(reviewSnapshot(p,{...plan,models:{video_tool:'other'}}).state,'changed');
  fs.appendFileSync(p,'\n');
  assert.equal(reviewSnapshot(p,plan).stale,1);
  fs.writeFileSync(p+'.review.json','???');
  assert.equal(reviewSnapshot(p,plan).state,'unavailable');
});
test('正式表、最終稿、工作台、清單同源。舊案任務、提示詞及依賴完全不變',t=>{
  const cwd=temp(t),file=name=>path.join(cwd,name),raw=readJson(path.join(examples,'EP01.json'));
  for(const f of ['bible.json','director-plan.md','EP01-director-treatment.md','EP01-performance.md'])
    fs.copyFileSync(path.join(examples,f),file(f));
  const run=(script,...args)=>spawnSync(process.execPath,[path.join(dir,script+'.mjs'),...args],{cwd,encoding:'utf8'});
  const build=extra=>{
    fs.writeFileSync(file('EP01.json'),JSON.stringify({...raw,...extra}));
    const r=run('build_storyboard','bible.json','EP01.json','--workbench','--production-plan','plan.json');
    assert.equal(r.status,0,r.stdout+r.stderr);
    return readJson(file('plan.json'));
  };
  const before=build({});
  assert.ok(!before.directorSupervision);
  reviewCommand(file('plan.json'),'init',['board']);
  const after=build({director_supervision:{...base,verdict:'藝評 </script> 私下決定'}});
  assert.deepEqual({...after,directorSupervision:undefined},{...before,directorSupervision:undefined});
  const doc=name=>fs.readFileSync(file('out/'+name),'utf8');
  for(const name of ['EP01-storyboard.md','EP01-storyboard_final.md'])
    assert.match(doc(name),/導演總覽[\s\S]*藝評 &lt;\/script&gt;/);
  const w=JSON.parse(doc('EP01-workbench.html').split('id="data">')[1].split('</script>')[0]);
  const ep=w.episodes?.[0]??w;
  assert.equal(ep.directorReview.state,'draft');
  assert.deepEqual(ep.directorSupervision,after.directorSupervision);
  const audience=run('export_director_review','plan.json','--view','audience');
  assert.equal(audience.status,0,audience.stderr);
  assert.match(audience.stdout,/那封信/);
  assert.doesNotMatch(audience.stdout,/藝評|導演|私下決定|保留未知|EP01-/);
  const page=file('out/EP01-workbench.html');
  const final=file('out/EP01-storyboard_final.md');
  const batch=reviewCommand(file('plan.json'),'submit',['board','page='+page,'final='+final]);
  reviewCommand(file('plan.json'),'approve',['board',batch.current.version,'fixture only','page','final']);
  const saved=doc('EP01-workbench.html');
  const revised=build({director_supervision:{...base,verdict:'修正稿'}});
  assert.equal(doc('EP01-workbench.html'),saved);
  const preview=JSON.parse(doc('EP01-workbench.preview.html').split('id="data">')[1].split('</script>')[0]);
  assert.equal((preview.episodes?.[0]??preview).directorReview.state,'changed');
  assert.deepEqual(reviewCommand(file('plan.json'),'status').current.stale,['final']);
  fs.writeFileSync(file('EP01.json'),JSON.stringify({...raw,director_supervision:{...base,beats:[]}}));
  const fail=run('build_storyboard','bible.json','EP01.json','--check-only');
  assert.notEqual(fail.status,0);
  assert.match(fail.stdout+fail.stderr,/director_supervision/);
  assert.deepEqual(readJson(file('plan.json')),revised);
});

test('情緒另列，保留刻意平穩的選擇，未評估不補分',()=>{
  const beats=[0,.5,1].map((at,i)=>({...base.beats[0],at,emotion:[null,1,5][i]}));
  const x=inspect({...base,beats});
  assert.equal(x.data.beats[0].emotion,null);
  assert.match(x.hints.join(''),/強度完全相同/);
  assert.doesNotMatch(inspect({...base,beats,blueprint:{...base.blueprint,steady:'等待同一句話'}}).hints.join(''),/強度完全相同/);
  assert.match(inspect({...base,beats:[{...beats[0],emotion:6}]}).errors.join(''),/emotion/);
});

test('合併共用聲畫、附件順序、雙模板一齊變仍要退回，分鏡用途不牽連鄰鏡',async()=>{
 const {screenDependencies}=await import('../plugin/shared/scripts/director_supervision.mjs');
 const text='1. 圖1 角色\n   A · 眉眼\n   B · 衣料\n聲音：船槳。\n0–2s | A | 收回。\n2–5s | B | 遞出。\n5–6s | 續留。';
 const p={languages:['zh'],aspect:'16:9',shots:[{id:'A',video:'u'},{id:'B',video:'v'},{id:'C',video:'w'}],
 tasks:[...['u','v','w','x','y'].map(id=>({id})),{id:'m',prompts:{zh:text},referenceTemplates:{zh:text},inputs:[{role:'reference',taskId:'x',use:{zh:'A 眉眼，B 衣料'}},{role:'reference',taskId:'y'}]}],
 referenceTemplates:{m:{inputs:['x','y'],prompts:{zh:text}}},
 merges:[{video:'m',shots:[{id:'A',start:0,end:2},{id:'B',start:2,end:5}],duration:5,generatedDuration:6}]};
 const actual=change=>{
  const q=structuredClone(p);
  change(q.tasks.at(-1),q.referenceTemplates.m);
  const before=screenDependencies(p),after=screenDependencies(q);
  return ['A','B','C'].filter(id=>before(id)!==after(id)).join('');
 };
 const replace=(k,v)=>t=>{t.prompts.zh=t.prompts.zh.replace(k,v)};
 const cases=[[replace('船槳','鞭響'),'AB'],[replace('衣料','眼神'),'B'],[replace('收回','放下'),'A'],[replace('續留','續長'),''],
 [t=>t.inputs.reverse(),'AB'],[(_,r)=>r.inputs.reverse(),'AB'],[(t,r)=>{t.referenceTemplates.zh='晨。'+text;r.prompts.zh='晨。'+text},'AB'],
 [t=>t.inputs[0].use.zh='A 手背，B 衣料','A'],[t=>t.inputs[1].ignore={zh:'背景'},'AB'],[()=>{},'']];
 assert.deepEqual(cases.map(([change])=>actual(change)),cases.map(([,expect])=>expect));
});
