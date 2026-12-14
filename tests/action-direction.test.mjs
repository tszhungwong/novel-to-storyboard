import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { actionDirection } from '../plugin/skills/novel-to-storyboard/scripts/action_direction.mjs';

const round = (from, to=from, pattern='轉身', result='抵達入口') => ({ from,to,lead:'C01',pattern,result });
const styles = {C01:'短步急停'};
const shots = ['a','b','c'].map((id,i)=>({
  id, scene:'S01',beat:'1.'+(i+1),duration:[1.1,2.2,4][i], cast:[{char:'C01-v'}],
  video_beats:[{text:{zh:'回頭',en:'turn'}}],
}));
function check(input, members=shots){
  const errors=[],warnings=[];
  const actor={c:{id:'C01',name:'小凜'}};
  const data=actionDirection(input,members,{
    language:'en',sceneId:s=>s.beat[0],characters:new Map([['C01',actor],['C01-v',actor],['C02',{c:{id:'C02'}}]]),
    effects:new Map([['F01',{name:{en:'light'}}],['F02',{name:'dust'}]]),
    err:(k,m)=>errors.push(k+' '+m),warn:(k,m)=>warnings.push(k+' '+m),
  });
  return {data,errors,warnings};
}
test('動作編排選用，檢查空值、拼錯、角色、跨場和重疊範圍',()=>{
  assert.deepEqual(check(undefined),{data:undefined,errors:[],warnings:[]});
  for(const invalid of [null,[],{}, {styles,rounds:[]},{styles:{},rounds:[round('a')]},
    {styles,rounds:[round('a')],times:[0]}, {styles:{'C01-v':'快'},rounds:[round('a')]},
    {styles:{C01:' '},rounds:[round('a')]}]) assert.ok(check(invalid).errors.length);
  for (const bad of [null,{}, {...round('a'),note:1},{...round('a'),echo:' '},{...round('a'),duration:3},
    {...round('a'),lead:'C03'},{...round('a'),lead:'C02'},round('b','a'),round('a','z'),round('z','c')]){
    assert.match(check({styles:{...styles,C02:'慢'},rounds:[bad]}).errors[0],/rounds\[0\]/);
  }
  assert.match(check({styles,rounds:[round('a','b'),round('b','c')]}).errors[0],/重疊/);
  for(const change of [{beat:'2.1'},{scene:'S02'}]){
    assert.match(check({styles,rounds:[round('a','b')]},[shots[0],{...shots[1],...change}]).errors[0],/跨場/);
  }
});
test('回合用成片秒，保留鏡內秒、無時間動作、變體和參考特效',()=>{
  const members=structuredClone(shots);
  members[1].video_beats.push({at:1.5,text:{en:'stop',zh:'停步'}});
  members[1].fx=[{id:'F01'}];
  members[1].video_inputs={references:[{asset:'F01 特效參考圖'},{asset:'F02 特效參考圖'},{asset:'C01 設定圖'}]};
  delete members[2].video_beats;
  members[2].motion='lean';
  const {data,errors,warnings}=check({styles:{...styles,_note:'private'},rounds:[round('b','c')]},members);
  assert.equal(data.styles.length,1);
  assert.deepEqual([errors,warnings],[[],[]]);
  const r=data.rounds[0];
  assert.deepEqual([r.start,r.end,r.shots[1].start],[1.1,7.3,3.3]);
  assert.deepEqual(r.shots[0].fx,['F01 light','F02 dust']);
  assert.deepEqual(r.shots[0].beats.map(b=>[b.at,b.text]),[[undefined,'turn'],[1.5,'stop']]);
  assert.deepEqual(r.shots[1].beats,[{text:'lean'}]);
});
test('動勢、結果和切點重演只提示，呼應不豁免結構錯誤，不跨場誤報',()=>{
  const r=round('b','b','轉 身！');
  const input={styles,rounds:[round('a'),r]};
  const before=check(input);
  assert.equal(before.warnings.length,3);assert.equal(before.data.rounds[1].warnings.length,3);
  assert.equal(check(input,[shots[0],{...shots[1],beat:'2.1'}]).warnings.length,0);
  r.echo='回想上一幕';assert.equal(check(input).warnings.length,0);
  r.to='z';assert.equal(check(input).errors.length,1);
});

const skill=fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/',import.meta.url));
test('同一動作表貫穿分鏡、最終稿、製作清單與工作台，審稿文字不入合併提示詞', t=>{
  const dst=fs.mkdtempSync(path.join(os.tmpdir(),'action-direction-'));
  t.after(()=>fs.rmSync(dst,{recursive:true,force:true}));
  const fromExample=file=>JSON.parse(fs.readFileSync(path.join(exampleRoot,file),'utf8'));
  const bible=fromExample('bible.json'),ep=fromExample('EP01.json');
  bible.project.tool_limits.multi_shot_reference=true;
  bible.project.ref_max=12;
  ep.merges=[{id:'G01',from:'EP01-002',to:'EP01-003',why:'接視線'}];
  const read=file=>fs.readFileSync(path.join(dst,file),'utf8');
  fs.writeFileSync(path.join(dst,'bible.json'),JSON.stringify(bible));
  function run(...flags){
    fs.writeFileSync(path.join(dst,'EP01.json'),JSON.stringify(ep));
    const job=spawnSync(process.execPath,[path.join(skill,'scripts/build_storyboard.mjs'),'bible.json','EP01.json',...flags],{cwd:dst,encoding:'utf8'});
    return {status:job.status,log:job.stdout+job.stderr};
  }
  const build=()=>{
    const r=run('--workbench','--production-plan','plan.json');
    assert.equal(r.status,0,r.log);
    return JSON.parse(read('plan.json'));
  };
  const plain=build();
  assert.equal(plain.actionDirection,undefined);
  ep.shots[1].beat='1．1';
  ep.shots[2].beat=' 1 . 1 ';
  ep.action_direction={styles,rounds:[round('EP01-002','EP01-003')]};
  assert.equal(build().actionDirection.rounds[0].shots.length,2);
  const a=round('EP01-002'),b=round('EP01-003');
  b.note='重看落點 </script>';ep.action_direction={styles,rounds:[a,b]};
  const plan=build();
  assert.deepEqual(plan.tasks,plain.tasks);
  assert.equal(plan.actionDirection.rounds[1].warnings.length,2);
  const html=read('out/EP01-workbench.html');
  assert.deepEqual(JSON.parse(html.split('id="data">')[1].split('</script>')[0]).actionDirection,plan.actionDirection);
  for(const file of ['out/EP01-storyboard.md','out/EP01-storyboard_final.md']){
    assert.match(read(file),/動作編排/);assert.match(read(file),/重看落點 &lt;\/script&gt;/);
  }
  ep.shots[0].duration+=0.5;
  b.echo='前後照應';
  const changed=build();
  assert.equal(changed.actionDirection.rounds[1].warnings.length,0);
  assert.equal(changed.actionDirection.rounds[0].start,ep.shots[0].duration);
  const last=read('plan.json');
  b.to='missing';
  for(const flags of [['--check-only'],['--production-plan','plan.json']]){
    const check=run(...flags);assert.notEqual(check.status,0);assert.match(check.log,/action_direction\.rounds/);
    assert.equal(read('plan.json'),last);
  }
});

test('身體表演獨立於招式名稱，五項要完整，相同編排保留並排複查',()=>{
  const body={pose:'低身',travel:'後移',tempo:'快慢',response:'停步',emotion:'驚疑'};
  const two=[{...round('a'),body},{...round('b','b','抬頭','錯過'),body}];
  assert.match(check({styles,rounds:[{...two[0],body:{pose:'低身'}}]}).errors[0],/body/);
  assert.match(check({styles,rounds:two}).data.comparisons[0].reason,/姿態/);
  assert.doesNotMatch(JSON.stringify(check({styles,rounds:two},[shots[0],{...shots[1],scene:'S02'}]).data.comparisons??[]),/姿態/);
});
