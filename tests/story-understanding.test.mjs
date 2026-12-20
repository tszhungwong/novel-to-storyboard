import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {storyChoices,connectStory} from '../plugin/shared/scripts/story_choices.mjs';
import {filmReview} from '../plugin/shared/scripts/film_review.mjs';
import {prepare,freeze,checkReading} from '../plugin/shared/scripts/audience_check.mjs';
import {reviewCommand} from '../plugin/shared/scripts/review_stages.mjs';
import {examples,readJson} from './fixtures/seed.mjs';
import {pawn,banquet} from './fixtures/story-understanding.mjs';

const root=path.join(examples,'pawnshop');
const read=f=>fs.readFileSync(f,'utf8');
const save=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
function workspace(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'readback-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return f=>path.join(dir,f);
}

test('宴會：分開可發生的條件、看見的事、錯誤預期及反轉',()=>{
  const {source,doc}=banquet();
  const order=storyChoices(doc,source).timeline[1].motive;
  assert.equal(order.beliefs[0].observed,'走近');
  assert.equal(order.beliefs[0].belief,'可使喚的人');
  assert.equal(order.result,'bow');
  const invalid=(mutate,re)=>{
    const {doc:x}=banquet();
    mutate(x.events,x.decisions[1].motive,x.decisions);
    assert.throws(()=>storyChoices(x,source),re);
  };
  invalid(e=>e[2].requires.來客位置='已出門',/缺實際條件/);
  invalid(e=>e[6].changes[0].from='已離開',/接續錯誤/);
  invalid(e=>e[4].changes.push({key:'經理',to:'飛走'}),/同拍狀態/);
  invalid((e,m)=>m.basis[0].event='bow',/尚未得知|未發生/);
  invalid((e,m)=>m.basis[0].event='order',/自身/);
  invalid((e,m)=>delete m.basis[0].why,/另作解讀/);
  invalid((e,m)=>m.goal='已經認輸',/當前目標/);
  invalid((e,m)=>m.open='待續',/擇一/);
  invalid((e,m)=>m.result='stay',/後續事件/);
  invalid((e,m)=>m.cost=m.expect,/代價/);
  invalid((e,m,d)=>delete d[0].motive,/行動動機/);
  invalid(e=>[e[4],e[5]]=[e[5],e[4]],/同拍請先列/);
});

test('當鋪：看不見的變化可以誤判，看見的變化不能當作沒有發生',()=>{
  const source=read(path.join(root,'script/EP01-script.md')),x=pawn();
  const ask=x.decisions.at(-1).motive;
  ask.basis.push({key:'箱蓋',event:'press'});
  assert.throws(()=>storyChoices(x,source),/最後得知於 lift/);
  ask.basis.pop();
  ask.goal=x.goals.沈小禾;
  assert.throws(()=>storyChoices(x,source),/上次轉向/);
  const {source:text,doc}=banquet();
  const e=doc.events;
  e[3].changes=[{key:'前襟',from:'沾酒',to:'滴酒'}];
  e[3].seenBy=[];
  const basis=doc.decisions[1].motive.basis;
  basis.push({key:'前襟',event:'splash'});
  assert.equal(storyChoices(doc,text).timeline[1].motive.beliefs[1].unseen,'look');
  basis[1].event='look';
  assert.throws(()=>storyChoices(doc,text),/最後得知/);
  e[3].seenBy=['許曼'];
  assert.equal(storyChoices(doc,text).timeline[1].motive.beliefs[1].observed,'滴酒');
});

test('渡輪：遮後文、保存未提及與意外疑問，知情自查、錯引、過期及事後改判均不能冒充獨立初讀',t=>{
  const f=workspace(t),source=f('cut.txt'),forecast=f('notes.json'),reply=f('raw'),map=f('map');
  save(source,{secret:true});
  save(forecast,[]);
  assert.throws(()=>prepare(source,forecast,f('leak')),/純文字摘錄/);
  fs.writeFileSync(source,read(path.resolve(examples,'../story-to-script/ferry-film/02_crossing.md')).replace(/^第 .*\r?\n+/gm,''));
  const note={id:'carry',kind:'fact',claim:'女兒自行拉車',by:1,evidence:[{part:2,quote:'廚房'}]};
  save(forecast,[note]);
  assert.throws(()=>prepare(source,forecast,f('draft')),/借用後文/);
  note.evidence=[{part:1,quote:'倒著把車拖上船'}];
  save(forecast,[note]);
  fs.writeFileSync(reply,'我猜女兒自己拉車。窗簾怎麼了？');
  const row={id:'carry',reading:'certain',at:1,quote:'女兒自己拉車',reason:'測試引文'};
  const judge=(r,extra=[],dir='trial')=>{
    save(map,{items:[r],surprises:extra});
    return checkReading(source,forecast,f(dir+'/private.json'),f(dir+'/response.json'),map);
  };
  for(const [dir,method] of [['trial','model'],['self','self'],['bad','human']]) {
    prepare(source,forecast,f(dir));
    const excerpt=f(dir+'/reader.txt');
    assert.doesNotMatch(read(excerpt),/廚房|女兒自行拉車|carry/);
    if(dir==='bad'){
      fs.appendFileSync(excerpt,'提示');
      assert.throws(()=>freeze(f(dir),reply,method),/正文已變動|正文改變/);
    }else freeze(f(dir),reply,method);
  }
  assert.throws(()=>freeze(f('trial'),reply,'human'),/EEXIST/);
  assert.equal(judge(row,[],'self').status,'pending');
  assert.equal(judge({id:'carry',reading:'absent',reason:'未提'}).status,'pending');
  assert.equal(judge({...row,at:null}).status,'pending');
  assert.equal(judge({...row,reading:'inferred'}).status,'review');
  assert.equal(judge(row,[{at:1,domain:'world',quote:'窗簾怎麼了？',reason:'來源不明'}]).first,'?1');
  assert.throws(()=>judge({...row,quote:'不存在'}),/引文/);
  assert.throws(()=>judge({...row,reading:'alternative'}),/事先/);
  assert.throws(()=>judge({...row,at:2}),/超出/);
  fs.appendFileSync(forecast,' ');
  assert.throws(()=>judge(row),/版本/);
  save(forecast,[note]);
  fs.appendFileSync(source,' ');
  assert.throws(()=>judge(row),/版本/);
  fs.writeFileSync(source,read(source).slice(0,-1));
  const response=readJson(f('trial/response.json'));
  save(f('trial/response.json'),{...response,answer:'代答'});
  assert.throws(()=>judge(row),/原答不符/);
});

test('暫信、允許另一解、留白、提前揭示和過遲才明白分流',t=>{
  const f=workspace(t),source=f('reader.txt'),forecast=f('notes'),dir=f('take');
  fs.writeFileSync(source,banquet().source.split('\n').filter(s=>s.trim()&&!s.startsWith('#')).join('\n\n'));
  const notes=['guess','open','motive','fact','fact'].map((kind,i)=>({
    id:'p'+i,kind,claim:['經理會照辦','兩人舊怨','許曼要賓客看見','當眾行禮','潑酒'][i],
    by:i===4?5:8,evidence:[{part:i===4?5:8,quote:i===4?'香檳':'彎腰'}],
    ...(i===2?{alternative:'許曼想趕人'}:{})
  }));
  save(forecast,notes);
  prepare(source,forecast,dir);
  fs.writeFileSync(f('reply'),'以為會趕人。不知道舊怨。彎腰。潑酒。');
  freeze(dir,f('reply'),'model');
  const items=['certain','unclear','alternative','certain','certain'].map((reading,i)=>({
    id:'p'+i,reading,at:i===3?7:8,quote:['以為會趕人','不知道舊怨','趕人','彎腰','潑酒'][i],reason:'模擬判讀'
  }));
  save(f('map'),{items,surprises:[]});
  const r=checkReading(source,forecast,f('take/private.json'),f('take/response.json'),f('map'));
  assert.equal(r.first,'p3');
  const item=id=>r.results.find(i=>i.id===id);
  assert.equal(item('p1').status,'open');
  assert.equal(item('p2').status,'allowed');
  assert.match(item('p0').repair,/提前/);
  assert.match(item('p4').repair,/偏晚/);
});

test('分段後逐次對回同一句話；未登記的原有台詞不借用別鏡時窗',t=>{
  const f=workspace(t), actor='站長', line='等等。';
  const signal={id:'signal',actor,anchor:'紅旗升起',at:1/24,until:2/24,changes:[{key:'旗',to:'升起'}]};
  const say={id:'say',actor,anchor:'站長：等等。',line,at:1/24,until:2/24,turn:true};
  const action={id:'arm',actor,anchor:'舉手',at:1/24,until:2/24};
  const replay={id:'replay',actor,anchor:'站長：等等。',line,at:3/24,until:5/24};
  const cue={id:'recall',actor,anchor:'另一邊望去',at:3/24,until:5/24};
  const motive={basis:[{event:'signal',key:'旗'}],cost:'延誤發車',expect:'司機停車',open:'是否聽見'};
  const decision={alternative:'讓車先走',reason:'有人還沒上車',intent:'叫司機等'};
  const data={duration:5/24,goals:{站長:'發車'},events:[signal,say,action,cue,replay],
    decisions:[{...decision,cue:'signal',act:'say',newGoal:'攔車',motive:{...motive,goal:'發車'}},
      {...decision,cue:'recall',act:'replay',motive:{...motive,goal:'攔車'}}]};
  fs.writeFileSync(f('story'),'紅旗升起。站長：等等。舉手。另一邊望去，站長：等等。');
  save(f('choices'),data);
  const shots=['old','first','again'].map((id,i)=>({id,duration:(i===2?3:1)/24,line:{who:actor,text:line}}));
  const row=(story_id,shot,track='dialogue')=>({id:story_id,story_id,shot,track,cue:line,purpose:'攔車'});
  const rows=[row('replay','again'),row('arm','first','performance'),{...row('say','first'),at:0,until:.041667}];
  const link=rs=>connectStory({story:'story',choices:'choices'},rs,path.dirname(f('story')),shots,
    {speaker:s=>s.line.who,words:l=>l.text});
  const linked=link(rows);
  assert.equal(linked.speech.has('old'),false);
  assert.equal(linked.speech.get('first').until,.041667);
  assert.equal(linked.speech.get('again').at,.041667);
  assert.deepEqual(linked.people.map(p=>[p.id,p.goal]),[['say','發車'],['arm','攔車'],['replay','攔車']]);
  assert.equal(linked.people[0].motive.beliefs[0].shot,'first');
  const paper=shots.map((s,i)=>({shot:s.id,start:[0,.041667,.083333][i],end:[.041667,.083333,.208333][i]}));
  const review=filmReview(linked.rows,shots,{shots,tasks:[],directorSupervision:{paper,beats:[],choices:[]}},
    {issue:(id,message)=>assert.fail(id+message)});
  assert.deepEqual(review.rows.filter(r=>r.track==='dialogue').map(r=>[r.shot,r.start,r.end,r.at,r.until]),
    [['first',.041667,.083333,0,.041667],['again',.125,.208333,.041667,.125]]);
  assert.throws(()=>link(rows.slice(0,2)),/未關聯故事選擇 say/);
  assert.throws(()=>link([row('replay','first'),...rows.slice(1)]),/事件時間/);
  assert.throws(()=>link([{...rows[0],until:2/24},...rows.slice(1)]),/事件時間/);
  shots[1].line.text='等。';
  assert.throws(()=>link(rows),/台詞原文/);
});

test('標準目錄重建後選擇可回到結果鏡，預測不進正文與生成詞；送審不能繞過重讀',t=>{
  const f=workspace(t);
  fs.cpSync(root,f('case'),{recursive:true,filter:s=>path.basename(s)!=='out'});
  const choice=f('case/script/choices.json'),story=f('case/script/EP01-script.md');
  const episode=f('case/storyboard/episodes/EP01'),plan=path.join(episode,'out/production/EP01.json');
  const treatment=spawnSync(process.execPath,[fileURLToPath(new URL('../plugin/shared/scripts/write_director_treatment.mjs',import.meta.url)),path.join(episode,'source/EP01-director-treatment.json')],{encoding:'utf8'});
  assert.equal(treatment.status,0,treatment.stdout+treatment.stderr);
  const run=()=>spawnSync(process.execPath,[fileURLToPath(new URL('../plugin/shared/scripts/build_storyboard.mjs',import.meta.url)),
    f('case/storyboard/shared/bible.json'),path.join(episode,'source/EP01.json'),'--workbench'],{encoding:'utf8'});
  const data=pawn();
  data.decisions[0].motive.result='ready';
  save(choice,data);
  const bad=run();
  assert.notEqual(bad.status,0);
  assert.match(bad.stdout+bad.stderr,/缺結果鏡頭/);
  save(choice,pawn());
  const good=run();
  assert.equal(good.status,0,good.stdout+good.stderr);
  const built=readJson(plan);
  const people=built.directorSupervision.people.filter(p=>p.motive);
  assert.equal(people.length,4);
  assert.equal(people[0].motive.resultShot,'EP01-002');
  assert.equal(people[1].motive.beliefs[0].shot,'EP01-001');
  assert.doesNotMatch(JSON.stringify(built.tasks),/讓她發現自己能說話/);
  assert.match(read(path.join(episode,'out/EP01-storyboard.md')),/讓她發現自己能說話/);
  const forecast=f('forecast'),dir=f('take'),reply=f('raw'),reading=f('map');
  const notes=people.map((p,i)=>({id:p.id,kind:'motive',claim:p.motive.expect,act:p.id,
    by:4,evidence:[{part:[1,2,2,4][i],quote:['債就清了','新掌櫃','她一抬眼','貓說話了'][i]}]}));
  save(forecast,notes);
  prepare(plan,forecast,dir);
  assert.doesNotMatch(read(f('take/reader.txt')),/讓她發現自己能說話|沈小禾|motive|EP01-/);
  const answers=['賣店清債','叫她接班','想看聲音從哪來','求證貓會說話'];
  fs.writeFileSync(reply,answers.join('。'));
  freeze(dir,reply,'model');
  const items=notes.map((p,i)=>({id:p.id,reading:'inferred',at:p.evidence[0].part,quote:answers[i],reason:'測試對照'}));
  save(reading,{items,surprises:[]});
  const call=(cmd,...args)=>reviewCommand(plan,cmd,args);
  call('init','board');
  const files=['plan='+plan,'story='+story,'choices='+choice,'forecast='+forecast,'receipt='+f('take/private.json'),'response='+f('take/response.json'),'reading='+reading];
  const batch=call('submit','board','--check-audience',...files);
  assert.equal(batch.current.state,'pending');
  const record=read(batch.record);
  items[1].reading='contrary';
  save(reading,{items,surprises:[]});
  assert.throws(()=>call('submit','board',...files),/待複核/);
  assert.equal(read(batch.record),record);
  assert.equal(call('status').current.state,'changed');
  const other=f('story-plan');
  reviewCommand(other,'init',['story']);
  const submit=()=>reviewCommand(other,'submit',['story','--check-choices','story='+story,'choices='+choice]);
  submit();
  const untraced=pawn();
  for(const e of untraced.events){delete e.changes;delete e.requires;}
  for(const d of untraced.decisions)delete d.motive;
  save(choice,untraced);
  assert.throws(submit,/省略原有動機/);
});
