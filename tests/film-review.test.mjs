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
  for (const t of p.tasks) t.prompts.zh=text+stop.anchor;
  assert.equal(build([stop],p,options).rows[0].status,'review');
  assert.throws(()=>build([{...stop,at:1}],p,options),/整句台詞/);
  assert.throws(()=>build([{...stop,cue_after:'等我'}],p,options),/line.cues/);
  context.speech.end=26/24;
  assert.equal(build([{...stop,at:26/24}],p,options).rows[0].start,1.083333);
  assert.throws(()=>build([{...stop,at:25/24}],p,options),/整句台詞/);
  p.tasks[2].prompts.zh=stop.anchor+text;
  assert.throws(()=>build([stop],p,options),/g 送件詞/);
  for (const part of context.parts) part.quote='';
  for (const t of p.tasks) t.prompts.zh='她繼續走。'+stop.anchor;
  assert.equal(build([stop],p,options).rows[0].status,'review');
});

test('可辨秒數扣掉遮蔽時間，不把整鏡當成閱讀時間',()=>{
  const x={...event,at:1,until:3,obscured:1.5,mask:'背影',minimum:1};
  const r=build([x]).rows[0];
  assert.equal(r.visibleSeconds,.5);
  assert.match(r.problems.join(' '),/可辨/);
  assert.throws(()=>build([{...x,obscured:3}]),/遮擋/);
});
