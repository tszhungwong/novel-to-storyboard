import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { examples, readJson } from './fixtures/seed.mjs';
import { sceneDirection, sceneMarkdown } from '../plugin/shared/scripts/scene_direction.mjs';

const sharedDir = fileURLToPath(new URL('../plugin/shared/',import.meta.url));
const read = f => fs.readFileSync(f, 'utf8');
const choice = {decision:'保住信封滑過桌面的那一拍。',camera:'先留雙人景',cut:'手離開後才切',
  risk:'前景遮住信封',fallback:'退開半步',_internal:'私注'};
function inspect(input, {skip=false,partial=false}={}) {
  const errors=[],warnings=[];
  const cards = sceneDirection([{director_choice:input}],[],{
    planId:()=> 'c', omitted:()=>skip, peakIndex:()=>0, partial,
    err:(at,msg)=>errors.push(at+msg), warn:(at,msg)=>warnings.push(at+msg),
  });
  return {errors,warnings,cards};
}

test('場次拍板為選填，略場、空稿、錯鍵和缺半邊的備案不可靜默匯出',()=>{
  assert.deepEqual(inspect(undefined),{errors:[],warnings:[],cards:undefined});
  for(const invalid of [null,[],true,{},'文字',{decision:' '},{...choice,edit:'錯字'},
    {...choice,camera:[]},{...choice,light:' '},{decision:'a',risk:'b'},{decision:'a',fallback:'b'}]){
    const result=inspect(invalid);
    assert.match(result.errors[0],/director_choice/);
    assert.equal(result.cards,undefined);
  }
  assert.equal(inspect(choice,{skip:true}).errors.length,1);
  assert.equal(inspect(choice,{partial:true}).warnings.length,0);
  assert.equal(inspect(choice).warnings.length,1);
  assert.ok(!JSON.stringify(inspect(choice).cards).includes('私注'));
});

test('空間取捨按需成組，無法以美術描述代替通行條件或視線',()=>{
  const world={boundary:'碼頭通往船艙',access:'唯一舷梯，水面結冰不通航',sightline:'船離岸才看見對岸'};
  for (const key of Object.keys(world)) {
    const fragment={decision:'送行',...world};
    delete fragment[key];
    assert.match(inspect(fragment).errors[0],/boundary、access、sightline/);
  }
  assert.match(sceneMarkdown(inspect({decision:'送行',...world}).cards,'en'),/Boundary.*碼頭[\s\S]*Access.*舷梯[\s\S]*Sightlines.*對岸/);
});

test('同地不同場按節拍分組，保留交叉剪輯順序及多個高點鏡號',()=>{
  const plans=['a','b'].map(id=>({id,scene:'S01',director_choice:{decision:id}}));
  const shots=['b','a','a','b'].map((pid,i)=>({pid,id:String(i)}));
  const cards=sceneDirection(plans,shots,{planId:p=>p.id,omitted:()=>false,peakIndex:()=>0,
    beatOf:s=>({pid:s.pid,idx:0}),err:assert.fail,warn:assert.fail});
  assert.deepEqual(cards.map(c=>c.shots.map(s=>s.id)),[['1','2'],['0','3']]);
  assert.match(sceneMarkdown(cards,'en'),/Scene b[\s\S]*0 \(peak\) \/ 3 \(peak\)/);
});

test('拍板與高點同源，返修重建四處更新，舊專案和實際任務不受影響',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'film-choice-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const get=f=>read(path.join(dir,f));
  const ep=readJson(path.join(examples,'EP01.json'));
  fs.copyFileSync(path.join(examples,'bible.json'),path.join(dir,'bible.json'));
  function run(...args){
    fs.writeFileSync(path.join(dir,'EP01.json'),JSON.stringify(ep));
    return spawnSync(process.execPath,[path.join(sharedDir,'scripts/build_storyboard.mjs'),'bible.json','EP01.json',...args],{cwd:dir,encoding:'utf8'});
  }
  function build(){
    const r=run('--workbench','--production-plan','plan.json');
    assert.equal(r.status,0,r.stdout+r.stderr);
    const plan=JSON.parse(get('plan.json'));
    const html=get('out/EP01-workbench.html');
    const data=JSON.parse(html.split('id="data">')[1].split('</script>')[0]);
    assert.deepEqual(data.sceneDirection,plan.sceneDirection);
    for(const f of ['out/EP01-storyboard.md','out/EP01-storyboard_final.md']){
      const text=get(f);
      assert.equal(text.includes('## 場次拍板'),!!ep.plan[0].director_choice);
      if(plan.sceneDirection){
        for(const row of plan.sceneDirection[0].notes)assert.ok(text.includes(row.text.replaceAll('<','&lt;').replaceAll('>','&gt;')));
        assert.ok(!text.includes('私注'));
      }
    }
    return plan;
  }
  const old=build();
  assert.equal(old.sceneDirection,undefined);
  ep.plan[0].director_choice={...choice,art:'紙張厚度',sound:'紙面摩擦',light:'窗邊暗下來',effects:'<遮光></script>'};
  ep.shots.at(-1).beat=' 1 ． 4 ';
  const plan=build();
  assert.deepEqual(plan.tasks,old.tasks);
  assert.deepEqual(plan.merges,old.merges);
  assert.deepEqual(plan.sceneDirection[0].shots.filter(s=>s.peak).map(s=>s.id),['EP01-008']);
  assert.equal(plan.sceneDirection[0].notes.length,9);
  assert.ok(!JSON.stringify(plan.sceneDirection).includes('私注'));
  ep.plan[0].peak=2;
  ep.plan[0].director_choice={decision:'先看門口',boundary:'大堂與街道',access:'走側門',sightline:'從側窗看街'};
  const revised=build();
  assert.deepEqual(revised.sceneDirection[0].shots.filter(s=>s.peak).map(s=>s.id),['EP01-004','EP01-005']);
  assert.doesNotMatch(get('out/EP01-workbench.html'),/保住信封滑過桌面/);
  const last=get('plan.json');
  ep.review_points=[{shot:ep.shots[0].id,frame:'未交代的窗外空間',end:'未交代的遮擋變化',why:'觀眾須看清方向'}];
  for(const args of [['--check-only'],['--production-plan','plan.json']]){
    const r=run(...args);
    assert.notEqual(r.status,0);
    assert.match(r.stdout+r.stderr,/起幅缺少[\s\S]*落幅缺少/);
    assert.equal(get('plan.json'),last);
  }
  delete ep.review_points;
  ep.plan[0].director_choice={decision:'採用',risk:'遮住門'};
  for(const args of [['--check-only'],['--production-plan','plan.json']]){
    const r=run(...args);
    assert.notEqual(r.status,0);
    assert.match(r.stdout+r.stderr,/fallback/);
    assert.equal(get('plan.json'),last);
  }
});

test('五個技能都能找到完整交接規則，故事開發保留四種推演',()=>{
  const doc=read(path.join(sharedDir,'workflow/film-workflow.md'));
  for(const step of ['故事開發','劇本創作','導演與前期','分鏡與跨專業審稿','圖片、影片與後期'])assert.ok(doc.includes(step));
  for(const name of fs.readdirSync(path.resolve(sharedDir, '../skills'))){
    const file=path.resolve(sharedDir,'../skills',name,'SKILL.md');
    if(fs.existsSync(file))assert.match(read(file),/shared\/workflow\/film-workflow\.md/);
  }
  const development=read(path.resolve(sharedDir,'../skills/story-to-script/references/development.md'));
  for(const check of ['刪除','替代','無解說','倒推'])assert.ok(development.includes(check));
});
