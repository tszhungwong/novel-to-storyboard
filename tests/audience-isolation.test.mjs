import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {directorSupervision} from '../plugin/skills/novel-to-storyboard/scripts/director_supervision.mjs';
import {reviewText,compareDirection} from '../plugin/skills/novel-to-storyboard/scripts/export_director_review.mjs';

const base={version:'測試',blueprint:{theme:'私下命題',priority:'私下次序'},
  beats:[{shot:'A',focus:'寄修單',purpose:'私下意圖'}],audience:'私下回饋'};
const source=[
  {action:'取件日是明天',props:'周　3/12',line:{text:'三月十二日，是明天。'}},
  {action:'只聽得到自己的呼吸',sound:'輕輕呼吸'},
  {action:'二十年前，外公拿出錶',music:'回憶段：音樂盒'},
  {action:'他說完「先聽它哪裡不對」才遞錶',line:{text:'先聽它哪裡不對。'}},
  {action:'聽出卡住的地方',motion:'拿起錶',sound:'一聲短響'},
].map((s,i)=>({...s,id:'ABCDE'[i],duration:2,frame:'私下起幅',end:'私下落幅'}));
const edited=['紙上寫著「周　3/12」','錶貼在耳邊','老人拿出錶','他遞出錶','她拿起錶']
  .map((picture,i)=>({shot:source[i].id,picture,sound:['三月十二日，是明天。','呼吸聲','音樂盒旋律','先聽它哪裡不對。','一聲短響'][i]}));
function build(screen=[],shots=source,partial=false,input={...base,screen}) {
  const errors=[],hints=[];
  const directorSupervisionData=directorSupervision(input,shots,{partial,value:x=>x||'',audio:s=>s.sound,
    err:(k,m)=>errors.push([k,m]),hint:(k,m)=>hints.push([k,m])});
  return {plan:{episode:'EP01',shots:shots.map(({id,duration})=>({id,duration})),tasks:[],
    directorSupervision:directorSupervisionData},errors,hints};
}
const audit=plan=>JSON.parse(reviewText(plan,'screen-check'));
const checks=audit(build(edited).plan);
const signed=edited.map((s,i)=>({...s,reviewed:checks[i].screen.fingerprint}));

test('舊清單及任一未審、漏軌或分批草稿都不能匯出獨立初讀，內部仍可追查原文',()=>{
  const draft=build().plan;
  const paper=audit(draft);
  assert.ok(paper.every(r=>r.screen.status==='draft' && r.screen.flags.length));
  assert.equal(paper[0].screen.evidence.props,'周　3/12');
  assert.equal(checks[4].screen.evidence.motion,'拿起錶');
  assert.match(checks[3].screen.evidence.sound,/先聽/);
  const old=structuredClone(draft);
  for(const row of old.directorSupervision.paper) delete row.screen;
  assert.throws(()=>audit(old),/重建/);
  for(const view of ['audience','picture','sound','continuous','feasibility'])
    assert.equal(reviewText(old,view),reviewText(draft,view));
  for(const plan of [draft,old,build(edited).plan,build(signed.slice(0,-1)).plan,build(signed,source,true).plan])
    for(const view of ['reader','reader-picture','reader-sound']) assert.throws(()=>reviewText(plan,view),/初讀/);
  assert.ok(build([],source,false,{}).errors.length);
  for(const bad of [{...signed[0],reviewed:'yes'},{shot:'A',picture:'紙',reviewed:signed[0].reviewed}])
    assert.ok(build([bad]).errors.length);
});

test('核對後按聲畫分軌，保留畫內字、旁白和原句，排除幕後資訊與證據欄',()=>{
  const {plan,errors}=build(signed);
  assert.deepEqual(errors,[]);
  const picture=reviewText(plan,'reader-picture'),sound=reviewText(plan,'reader-sound');
  assert.match(picture,/周　3\/12/);
  assert.doesNotMatch(picture,/明天|呼吸|先聽|卡住|年前|外公/);
  assert.match(sound,/明天[\s\S]*呼吸[\s\S]*先聽它哪裡不對/);
  assert.doesNotMatch(sound,/紙上|遞出|周|回憶段/);
  assert.equal(reviewText(plan,'reader'),edited.map((s,i)=>[2*i+'–'+(2*i+2)+'s',s.picture,s.sound].join('\n')).join('\n\n'));
});

test('即使覆寫字句未改，原鏡、聲音或時碼變動後也需人工複核；改清單無法繞過',()=>{
  const before=build(signed).plan;
  for(const change of [{props:'周 3/13'},{action:'拿信'},{sound:'敲門'},{line:{text:'改天'}},{duration:3}]){
    const shots=structuredClone(source);
    Object.assign(shots[0],change);
    const {plan,hints}=build(signed,shots);
    assert.ok(hints.length);
    assert.equal(audit(plan)[0].screen.status,'stale');
    assert.throws(()=>reviewText(plan,'reader'));
    assert.ok(compareDirection(before,plan).staleScreen.includes('A'));
  }
  for(const k of ['picture','sound']){
    assert.throws(()=>reviewText(build([{...signed[0],[k]:'新的字句'},...signed.slice(1)]).plan,'reader'));
    const tampered=structuredClone(before);
    tampered.directorSupervision.paper[0][k]='私下旁註';
    assert.throws(()=>reviewText(tampered,'reader'));
  }
});

test('全片判讀依編號比較，保留新舊範圍及衝突、過期和受波及的決定',()=>{
  const old=build(signed).plan;
  old.filmReview={rows:[{id:'move',shot:'A',end_shot:'C'},{id:'same',shot:'B'},
    {id:'old',shot:'A',stale:true},{id:'clash',shot:'E',status:'conflict'}]};
  const next=structuredClone(old);
  next.filmReview.rows[0].shot='D';
  next.filmReview.rows[0].end_shot='E';
  const out=compareDirection(old,next);
  assert.deepEqual(out.filmReview,['move']);
  assert.deepEqual(out.shots.sort(),['A','B','C','D','E']);
  assert.deepEqual(out.recheckFilmReview,['same','old','clash']);
  assert.deepEqual(out.tasks,[]);
});

test('命令列將內部警告置於 stderr，未通過時 stdout 不留下任何早先合格的鏡頭',t=>{
  const dir=mkdtempSync(join(tmpdir(),'reader-test-')),file=join(dir,'plan.json');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/scripts/export_director_review.mjs',import.meta.url));
  const run=view=>spawnSync(process.execPath,[cli,file,'--view',view],{encoding:'utf8'});
  writeFileSync(file,JSON.stringify(build(signed.slice(0,-1)).plan));
  assert.match(run('audience').stderr,/內部預演/);
  const failed=run('reader');
  assert.equal(failed.status,1);
  assert.equal(failed.stdout,'');
  writeFileSync(file,JSON.stringify(build(signed).plan));
  const ok=run('reader');
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(ok.stderr,'');
  assert.doesNotMatch(ok.stdout,/私下|screen|fingerprint/);
});
