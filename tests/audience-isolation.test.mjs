import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {directorSupervision} from '../plugin/shared/scripts/director_supervision.mjs';
import {reviewText,compareDirection} from '../plugin/shared/scripts/export_director_review.mjs';

const cli=fileURLToPath(new URL('../plugin/shared/scripts/export_director_review.mjs',import.meta.url));
const runCLI=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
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

test('動作接點並排比較前後摘錄與實際落點，手上沒有的結果不洩漏給讀者',()=>{
  const rows=structuredClone(source);
  rows[0].video_beats=[{at:0,text:'起始'},{at:1.7,text:'紙袋停住'}];
  rows[1].video_beats=[{at:0,text:'手滑過袋邊'},{at:.3,text:'食指先鉤緊'},{at:1,text:'袋子抬起'}];
  const clean=audit(build(edited,rows).plan);
  const seen=edited.map((p,i)=>({...p,reviewed:clean[i].screen.fingerprint}));
  const {plan}=build(seen,rows);
  plan.actionDirection={rounds:[{from:'A',to:'B',shots:[{id:'A'},{id:'B'}]}]};
  const [first,second,third]=audit(plan);
  assert.ok(!first.actionCut);
  assert.deepEqual(second.actionCut,{
    from:'A',to:'B',before:edited[0].picture,after:edited[1].picture,
    outgoing:'私下落幅',incoming:'私下起幅',
    last:{time:1.7,text:'紙袋停住'},resume:[{time:2,text:'手滑過袋邊'},{time:2.3,text:'食指先鉤緊'}]
  });
  assert.ok(third.actionCut);
  assert.ok(!audit(plan)[3].actionCut);
  assert.equal(second.screen.status,'reviewed');
  for(const view of ['reader','reader-picture','reader-sound'])
    assert.doesNotMatch(reviewText(plan,view),/鉤緊|袋邊|私下|actionCut/);
  plan.actionDirection=undefined;
  assert.ok(!audit(plan).some(r=>r.actionCut));
});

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

test('卡字核對窗隨動作按全片時鐘排列，無關事件及審片資料不混入初讀',()=>{
  const plan=build(signed).plan;
  const views=['reader','reader-picture','reader-sound','audience','picture','sound'];
  const baseline=views.map(view=>reviewText(plan,view));
  const row=plan.directorSupervision.paper[3];
  plan.filmReview={rows:[
    {id:'later',shot:'D',cue_after:'待會兒',anchor:'手指展開',start:7.6,end:7.9,status:'review'},
    {id:'loose',shot:'D',anchor:'內部注釋',start:6.1,end:6.9,status:'review'},
    {id:'sooner',shot:'D',cue_after:'先聽',anchor:'開始撤手',start:6.2,end:7.2,status:'review'},
  ]};
  const old=structuredClone(plan);
  const display=audit(plan);
  assert.deepEqual(display[3].cueWindows,[
    {id:'sooner',start:6.2,end:7.2,after:'先聽',action:'開始撤手',status:'review'},
    {id:'later',start:7.6,end:7.9,after:'待會兒',action:'手指展開',status:'review'},
  ]);
  assert.equal(display[3].screen.status,'reviewed');
  assert.ok(!display[2].cueWindows);
  assert.deepEqual(views.map(view=>reviewText(plan,view)),baseline);
  assert.deepEqual(plan,old);
  row.beats=[{time:6,text:'拿穩'},{time:7.2,text:'收到胸前'}];
  const text=reviewText(plan,'continuous');
  assert.match(text,/6s 拿穩\n6\.2–7\.2s 卡字核對窗「先聽」後 開始撤手\n7\.2s 收到胸前\n7\.6–7\.9s 卡字核對窗「待會兒」後 手指展開/);
  assert.doesNotMatch(text,/內部注釋/);
  assert.equal(text.split('開始撤手').length,2);
  plan.filmReview.rows[2].stale=true;
  assert.match(reviewText(plan,'continuous'),/開始撤手.*過期/);
  assert.equal(audit(plan)[3].cueWindows[0].status,'stale');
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
  const run=view=>runCLI(file,'--view',view);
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

function cut(rows) {
  const shots=rows.map(([id,duration,action,sound])=>({id,duration,action,sound,frame:'私下起幅'}));
  const excerpts=shots.map(({id,action,sound})=>({shot:id,picture:action,sound}));
  const make=screen=>build(screen,shots,false,{...base,screen,beats:[{...base.beats[0],shot:shots[0].id}]}).plan;
  const paper=audit(make(excerpts));
  return make(excerpts.map((row,i)=>({...row,reviewed:paper[i].screen.fingerprint})));
}
const original=cut([['A',2,'櫃檯','叫號'],['B',2,'推開的手','叫號'],['C',2,'抬頭','靜默']]);
const alternate=cut([['X',2.25,'櫃檯','叫號'],['Y',0.75,'推開的手','叫號'],
  ['Z',1.5,'推開的手','鐘響'],['W',1.5,'抬頭','靜默']]);

function trialFiles(t) {
  const dir=mkdtempSync(join(tmpdir(),'trial-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=join(dir,'a.json'),b=join(dir,'b.json'),out=join(dir,'round');
  writeFileSync(a,'\uFEFF'+JSON.stringify(original)+'\r\n');
  const run=plan=>{
    writeFileSync(b,JSON.stringify(plan));
    return runCLI(a,'--trial',b,out);
  };
  return {dir,a,b,out,run};
}

test('雙版分開初讀，換號及移切仍只列實際相異的區間與軌道，原答綁定當輪資料',t=>{
  const {dir,a,b,out,run}=trialFiles(t);
  const result=run(alternate);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout,'');
  const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
  const report=join(out,'private.json');
  const {A,B,changes}=JSON.parse(readFileSync(report,'utf8'));
  assert.ok(result.stderr.includes(hash(report)));
  assert.notEqual(A.code,B.code);
  assert.deepEqual(changes,[
    {start:2,end:2.25,shots:{A:'B',B:'X'},picture:{A:'推開的手',B:'櫃檯'}},
    {start:3,end:4,shots:{A:'B',B:'Z'},sound:{A:'叫號',B:'鐘響'}},
    {start:4,end:4.5,shots:{A:'C',B:'Z'},picture:{A:'抬頭',B:'推開的手'},sound:{A:'靜默',B:'鐘響'}},
  ]);
  for(const [key,file,plan] of [[A,a,original],[B,b,alternate]]){
    const folder=join(out,key.code),reader=join(folder,'reader.txt');
    assert.deepEqual(readdirSync(folder),['reader.txt']);
    assert.equal(readFileSync(reader,'utf8'),reviewText(plan,'reader')+'\n');
    assert.equal(key.planSHA256,hash(file));
    assert.equal(key.readerSHA256,hash(reader));
  }
  const input=join(dir,'answer.txt'),answer='\uFEFF我只記得有人抬頭。\r\n';
  const freeze=code=>runCLI(out,'--freeze',code,input);
  writeFileSync(input,answer);
  const frozen=freeze(A.code),receipt=join(out,A.code+'.json');
  assert.equal(frozen.status,0,frozen.stderr);
  assert.equal(frozen.stdout,'');
  assert.ok(frozen.stderr.includes(hash(receipt)));
  assert.deepEqual(JSON.parse(readFileSync(receipt,'utf8')),{
    code:A.code,privateSHA256:hash(report),readerSHA256:A.readerSHA256,answerSHA256:hash(input),answer,
  });
  writeFileSync(input,'聽到鐘響。');
  assert.equal(freeze(A.code).status,1);
  assert.equal(JSON.parse(readFileSync(receipt,'utf8')).answer,answer);
  writeFileSync(join(out,B.code,'reader.txt'),'已換稿');
  assert.match(freeze(B.code).stderr,/正文已變動/);
  assert.equal(existsSync(join(out,B.code+'.json')),false);
});

test('盲讀對照拒絕不等長、不同底稿、失效和只有拆鏡或換號的版本，兩份正文均不落地',t=>{
  const {run,out}=trialFiles(t);
  const stale=structuredClone(alternate);
  stale.directorSupervision.paper[3].sound='臨時改稿';
  const partial=structuredClone(alternate);
  partial.directorSupervision.partial=true;
  const linked=structuredClone(alternate);
  linked.directorSupervision.storyHashes=['不同故事','時序'];
  for(const [plan,reason] of [
    [stale,/初讀/],[partial,/初讀/],[linked,/故事原文/],
    [{...alternate,episode:'EP02'},/同一集/],
    [{...alternate,languages:['en']},/語言/],
    [cut([['短',5.99,'櫃檯','鐘響']]),/等長/],
    [original,/可區分/],
    [cut([['甲',1,'櫃檯','叫號'],['乙',1,'櫃檯','叫號'],['丙',2,'推開的手','叫號'],['丁',2,'抬頭','靜默']]),/可區分/],
  ]){
    const result=run(plan);
    assert.equal(result.status,1);
    assert.match(result.stderr,reason);
    assert.equal(result.stdout,'');
    assert.equal(existsSync(out),false);
  }
});

test('局部時鐘的指紋差異合成一則待核，保留每鏡狀態與完整初讀封鎖',()=>{
  const short=structuredClone(source);
  short[0].duration=1;
  const excerpt=build(signed,short,true);
  assert.ok(audit(excerpt.plan).every(x=>x.screen.status==='stale'));
  const note=excerpt.hints.map(x=>x[1]).join('\n');
  assert.match(note,/分批.*聲畫.*整集/);
  assert.doesNotMatch(note,/聲畫來源、時碼或摘錄已變動/);
  assert.throws(()=>reviewText(excerpt.plan,'reader'),/初讀/);
  assert.ok(build(signed,short).hints.some(x=>x[1].includes('已變動')));
});
