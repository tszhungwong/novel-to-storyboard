import test from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { actionDirection } from '../plugin/shared/scripts/action_direction.mjs';
import { editorialHints, reviewPoints } from '../plugin/shared/scripts/editorial_review.mjs';
import { evaluateTake, takeReviewError } from '../plugin/shared/scripts/take_review.mjs';

test('改寫回合名、微移秒數仍比較逐拍原文，呼應只提醒，不跨場', () => {
  const shots = ['a','b','c'].map((id,i) => ({
    id, scene:'hall', duration:1, cast:[{char:'c'}],
    video_beats:[{at:0,text:'回望'}, {at:.5 + i*.01,text:i === 1 ? '站定' : '微 笑。'}],
  }));
  const rounds = shots.map(({id},i) => ({from:id,to:id,lead:'c',
    pattern:['轉頭','停腳','回首'][i],result:['放心','等候','釋然'][i]}));
  const sceneId = s => s.scene;
  function check() {
    const warnings = [], hints = [];
    const data = actionDirection({styles:{c:'慢'},rounds}, shots, {
      characters:new Map([['c',{c:{id:'c'}}]]), effects:new Map(), sceneId, language:'zh',
      err:assert.fail, warn:(k,m)=>warnings.push(m),
    });
    editorialHints(shots,[],data,{sceneId,lang:'zh',hint:(k,m)=>hints.push(k+' '+m)});
    return {warnings,hints,pairs:data.comparisons};
  }
  const result = check();
  assert.match(result.warnings.join(), /a → c.*2 拍/);
  assert.match(result.hints.join(), /a、b、c.*0.5–0.52/);
  assert.deepEqual(result.pairs.map(({from,to})=>[from,to]), [['a','c']]);
  rounds[2].echo = '同一回望，這次放心了';
  assert.deepEqual(check().warnings, []);
  assert.match(check().hints.join(), /a → c.*核對呼應.*放心/);
  shots[2].scene = 'outside';
  assert.equal(check().pairs,undefined);
  shots[2].scene = 'hall';
  shots[2].video_beats[1].text = '含淚';
  assert.equal(check().pairs,undefined);
});

test('逐拍也換詞時比較可辨的動勢，不混淆方向、單一停步或否定',()=>{
  const motions=['甲往右跨一步，乙停住。甲回原位','甲向左移，乙停下。甲回到原地',
    '甲側身向右一步，乙止步。甲退回起點','甲沒有向右跨，乙停步。甲回原位','停步','止步'];
  const shots=motions.map((motion,i)=>({id:'s'+i,scene:'hall',duration:2,cast:[{char:'c'}],motion}));
  const rounds=shots.map(({id})=>({from:id,to:id,pattern:id,result:id,lead:'c'}));
  const data=actionDirection({styles:{c:'慢'},rounds},shots,{characters:new Map([['c',{c:{id:'c'}}]]),
    sceneId:s=>s.scene,effects:new Map(),language:'zh',err:assert.fail,warn:()=>{}});
  assert.deepEqual(data.comparisons.map(p=>[p.from,p.to]),[['s0','s2']]);
});

test('明確否定不滿足正向檢查點，仍接受肯定實例和原定的否定句', () => {
  function check(source,phrase) {
    const errors = [];
    reviewPoints([{shot:'a',why:'回應',see:phrase}],[{id:'a',motion:source}],{
      languages:['zh'],err:(k,m)=>errors.push(m),
    });
    return errors;
  }
  for (const [source,phrase] of [['她沒有抬眼','抬眼'],['她不再 抬眼','抬眼'],['沒有出現鐘聲','鐘聲'],
    ['No bell rings','bell'],['does not look up','look up']]) assert.equal(check(source,phrase).length,1);
  for (const [source,phrase] of [['沒有抬眼','沒有抬眼'],['先沒抬眼，再抬 眼','抬眼'],
    ['piano bell','bell'],['No bell, then a bell','bell']]) assert.deepEqual(check(source,phrase),[]);
});

test('聲畫窗含端點，最短時間只量至指定動作結束或實際剪點', () => {
  const lift = {id:'lift',at:.2,frame:'舉手',window:[.1,.3],min_duration:.3,until:'rest'};
  const rest = {id:'rest',at:.6,frame:'回穩',min_duration:.2};
  const spec = {events:[lift,rest]};
  assert.equal(takeReviewError(spec,2,.8),'');
  for (const patch of [{window:[.21,.3]},{window:[.2,.9]},{window:['0',.2]},{window:[]},
    {until:'lift'},{until:'unknown'},{min_duration:undefined},{min_duration:0},{min_duration:.41}]) {
    assert.match(takeReviewError({events:[{...lift,...patch},rest]},2,.8),/window|min_duration/);
  }
  assert.match(takeReviewError(spec,2,.7),/min_duration/);
  const audit = (a,b) => evaluateTake(spec,2,{lift:a,rest:b},.8);
  for (const a of [.1,.3]) assert.equal(audit(a,.6).status,'pass');
  assert.equal(audit(.09,.6).events[0].inWindow,false);
  assert.equal(audit(.31,.6).status,'fail');
  assert.equal(audit(.3,.5).events[0].durationMet,false);
  assert.equal(audit(.2,.61).events[1].observedDuration,.19);
  assert.equal(audit(.2,.61).status,'fail');
  assert.equal(audit(.2,.8).events[1].afterCut,true);
  assert.equal(audit(.2,.9).events[1].observedDuration,0);
  assert.equal(audit(.2,.9).status,'fail');
  assert.equal(audit(.2,.1).events[0].observedDuration,0);
  assert.equal(audit(.2,.1).status,'fail');
  assert.equal(evaluateTake(spec,.74,{lift:.2,rest:.6},.8).status,'fail');
  assert.equal(evaluateTake(spec,2,{lift:.2},.8).status,'unreviewed');
});

test('先後顛倒會退回，同拍不排序，明列因果時允許其餘事件交疊', () => {
  const events = [{id:'a',at:.1,frame:'起身'},{id:'b',at:.1,audio:'風聲'},{id:'c',at:.3,frame:'站穩'}];
  const result = (observed,before) => evaluateTake({events,before},1,observed).status;
  assert.equal(result({a:.4,b:.1,c:.3}),'fail');
  assert.equal(result({a:.2,b:.1,c:.2}),'pass');
  assert.equal(result({a:.2,b:.4,c:.3},[['a','c']]),'pass');
  assert.equal(result({a:.2,b:.1,c:.2},[['a','c']]),'fail');
});

mediaTest('驗收單和執行器都以採用長度重算，不能靠樣片尾量湊足停留時間', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'motion-cut-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const fixture = fileURLToPath(new URL('./fixtures/one-frame.mp4',import.meta.url));
  const scripts = fileURLToPath(new URL('../plugin/shared/scripts/',import.meta.url));
  const save = (file,data) => fs.writeFileSync(path.join(dir,file),JSON.stringify(data));
  const read = file => JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
  const run = (name,...args) => spawnSync(process.execPath,[path.join(scripts,name+'.mjs'),...args],{cwd:dir,encoding:'utf8'});
  function ok(...args) {
    const result = run(...args);
    assert.equal(result.status,0,result.stderr);
    return result.stdout;
  }
  const takeReview = {events:[{id:'pose',at:.2,frame:'站穩',min_duration:.2}]};
  const task = {id:'A:video',kind:'video_i2v',inputs:[],aspect:'1:1',duration:1};
  save('plan.json',{schemaVersion:1,episode:'EP01',tasks:[task],shots:[{id:'A',video:task.id,duration:.5,takeReview}]});
  const args = ['plan.json','A','proof',fixture];
  ok('take_review','sample',...args);
  const {clipSha256} = read('proof/media-evidence.json');
  save('notes.json',{clipSha256,observed:{pose:.4}});
  ok('take_review','audit',...args,'notes.json');
  const audit = read('proof/audit.json');
  assert.equal(audit.status,'fail');
  assert.equal(audit.events[0].observedDuration,.1);
  save('audit.json',{...audit,status:'pass',events:[{id:'pose',observed:.4,status:'seen'}]});
  const {clipReviewSignature} = JSON.parse(ok('run_production','plan.json','bind',task.id,fixture));
  const review = ['run_production','plan.json','review-clip',task.id,clipReviewSignature,'accept','--audit','audit.json'];
  assert.match(run(...review).stderr,/實測時間未達/);
  save('notes.json',{clipSha256,observed:{pose:.3}});
  ok('take_review','audit',...args,'notes.json');
  review[review.length-1] = 'proof/audit.json';
  assert.equal(JSON.parse(ok(...review)).status,'done');
});
