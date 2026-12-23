import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {storyChoices} from '../plugin/shared/scripts/story_choices.mjs';
import {reviewCommand} from '../plugin/shared/scripts/review_stages.mjs';

const text='車長打開車門。旅客抱起孩子。旅客跨進車廂。車長說「抓緊」。警鈴響。旅客回頭。';
const doc=fs.readFileSync(new URL('../plugin/skills/story-to-script/references/development.md',import.meta.url),'utf8');
const fixture=()=>JSON.parse(doc.split('```json')[1].split('```')[0]);
test('僅有否定、引用、回憶或假設的截句需要回查，保留原定反話和另有肯定依據',()=>{
  const doc=fixture();
  doc.events.push({id:'bell',actor:'旅客',at:doc.duration-0.25,until:doc.duration,anchor:'警鈴響'});
  for(const context of ['並沒有警鈴響','没有警鈴響','若警鈴響','「警鈴響」','回憶裡警鈴響']) {
    const r=storyChoices(doc,text.replace('警鈴響',context));
    assert.ok(r.hints?.some(h=>h.event===doc.events.find(e=>e.anchor==='警鈴響').id && h.context.includes(context)),context);
  }
  for(const source of [text,'沒有警鈴響。'+text,'「警鈴響」'+text]) assert.deepEqual(storyChoices(doc,source).hints??[],[]);
  const changed=structuredClone(doc);
  changed.events.find(e=>e.anchor==='警鈴響').anchor='沒有警鈴響';
  assert.deepEqual(storyChoices(changed,text.replace('警鈴響','沒有警鈴響')).hints??[],[]);
});

test('機會尚未到期但狀態已改，指出兩個事件，不把角色錯信當成實際條件',()=>{
  const data={duration:4,goals:{甲:'取水',乙:'看守'},events:[
    {id:'flow',actor:'乙',at:0,until:3,anchor:'水流出來',changes:[{key:'供水',to:'開'}],seenBy:['甲']},
    {id:'cup',actor:'甲',at:0,until:2,anchor:'甲伸杯'},
    {id:'shut',actor:'乙',at:1,until:1.5,anchor:'乙關水',changes:[{key:'供水',from:'開',to:'關'}]},
    {id:'catch',actor:'甲',at:2,until:3,anchor:'杯口移到水管下'}
  ],decisions:[{cue:'flow',act:'catch',window:'flow',during:['cup'],alternative:'收回杯子',reason:'想給孩子留一口',
    motive:{goal:'取水',basis:[{key:'供水',event:'flow'}],cost:'離開隊伍',expect:'盛滿杯子',open:'會否再開水'}}]};
  const source=data.events.map(x=>x.anchor).join('。');
  const r=storyChoices(data,source);
  assert.equal(r.timeline[0].motive.beliefs[0].unseen,'shut');
  assert.ok(r.hints?.some(h=>h.event==='catch' && /flow.*供水.*shut/.test(h.message)));
  // Check the full interval of the decision, not just the first instant.
  const mid=structuredClone(data);
  const [stop]=mid.events.splice(2,1);
  stop.at=2.3; stop.until=2.7; mid.events.push(stop);
  mid.events[2].requires={供水:'開'};
  const midReport=storyChoices(mid,source);
  assert.ok(midReport.hints?.some(h=>h.event==='catch' && /flow.*供水.*shut.*2\.3/.test(h.message)));
  assert.equal(midReport.timeline[0].motive.beliefs[0].unseen,undefined);
  stop.at=3; stop.until=3.3;
  assert.deepEqual(storyChoices(mid,source).hints??[],[]);
  mid.events.pop(); mid.events[2].changes=stop.changes;
  assert.deepEqual(storyChoices(mid,source).hints??[],[]);
  data.events[2].seenBy=['甲'];
  data.decisions[0].motive.basis[0].event='shut';
  assert.equal(storyChoices(data,source).hints.length,1);
  data.events[3].requires={供水:'開'};
  assert.throws(()=>storyChoices(data,source),/缺實際條件/);
  data.events[3].requires={供水:'關'};
  assert.deepEqual(storyChoices(data,source).hints??[],[]);
  delete data.events[3].requires;
  delete data.decisions[0].window;
  assert.deepEqual(storyChoices(data,source).hints??[],[]);
});

function reject(fn,re){
  const data=fixture();
  fn(data,data.events,data.decisions[0]);
  assert.throws(()=>storyChoices(data,text),re);
}

test('故事例子可執行，搶時容許同拍、連續及重疊反應',()=>{
  const x=fixture();
  assert.equal(storyChoices(x,text).timeline[0].actor,'旅客');
  x.events[1].until=1.25;
  x.events[2].until=3;
  assert.equal(storyChoices(x,text).timeline[0].at,1);
  x.events[2].at=0;
  delete x.decisions[0].during;
  assert.equal(storyChoices(x,text).timeline[0].at,0);
});

test('未啟用動機回放也要先知情；同拍可接招，不能倒用稍後的訊號和機會',()=>{
  const x=fixture(), [open,lift,enter]=x.events, d=x.decisions[0];
  enter.at=0;
  delete d.during;
  x.events=[lift,enter,open];
  assert.throws(()=>storyChoices(x,text),/同拍請先列線索 open/);
  d.cue='lift';
  assert.throws(()=>storyChoices(x,text),/機會時段 open/);
  x.events=[open,lift,enter];
  assert.equal(storyChoices(x,text).timeline[0].at,0);
});

test('整格估秒轉成六位小數不製造等待缺口，也不多借下一格',()=>{
  const x=fixture(), [open,lift,enter]=x.events;
  lift.until=.083333;
  enter.at=2/24;
  enter.until=5/24;
  open.until=.208333;
  assert.equal(storyChoices(x,text).timeline[0].at,.083333);
  enter.until=6/24;
  assert.throws(()=>storyChoices(x,text),/機會時段/);
});

test('觀眾知情、別人的動作、插鏡空白與過期機會不得代替選擇',()=>{
  reject((x,e)=>delete e[0].seenBy,/知情/);
  reject((x,e,d)=>d.during=['open'],/其他人/);
  reject((x,e)=>e[1].until=.75,/0.75–1/);
  reject((x,e)=>e[1].at=.25,/0–0.25/);
  reject((x,e)=>e[0].until=1.75,/機會/);
  reject((x,e,d)=>d.cue='enter',/循環/);
  reject((x,e)=>e[0].anchor='虛構補丁',/原文/);
  reject((x,e)=>e[1].id='open',/重複/);
  reject((x,e,d)=>d.reason=' ',/選擇理由/);
  reject((x,e,d)=>d.durring=[],/未知欄位/);
  reject((x,e)=>e[2].until=4.01,/超出/);
});

test('發言先有目的，失效後轉向須有當事人知道的觸發事件',()=>{
  const x=fixture();
  x.events.push({id:'call',actor:'車長',at:2,until:2.5,anchor:'車長說「抓緊」',line:'抓緊',seenBy:['旅客']});
  assert.throws(()=>storyChoices(x,text),/說話目的/);
  x.events[2].seenBy=['車長'];
  x.decisions.push({cue:'enter',act:'call',during:['open'],alternative:'關門',reason:'乘客尚未站穩',intent:'請旅客抓緊扶手'});
  x.events.push({id:'alarm',actor:'車長',at:3,until:4,anchor:'警鈴響',seenBy:['旅客']},
    {id:'turn',actor:'旅客',at:3,until:4,anchor:'旅客回頭'});
  x.decisions.unshift({cue:'alarm',act:'turn',alternative:'走向座位',reason:'警鈴響了',newGoal:'確認出事位置'});
  assert.equal(storyChoices(x,text).goals['旅客'],'確認出事位置');
  x.decisions[1].cue='alarm';
  assert.throws(()=>storyChoices(x,text),/早於/);
  x.decisions[1].cue='open';
  x.events[4].seenBy=[];
  assert.throws(()=>storyChoices(x,text),/知情/);
});

test('故事階段選用檢查可重送，失敗時保留批次，舊案不受影響',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'story-choice-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const story=path.join(dir,'story.md'),choices=path.join(dir,'choices.json'),plan=path.join(dir,'P.json');
  const call=(action,...args)=>reviewCommand(plan,action,args);
  fs.writeFileSync(story,text);fs.writeFileSync(choices,JSON.stringify(fixture()));
  call('init','story','script');
  assert.equal(call('submit','story','story='+story).current.state,'pending');
  assert.throws(()=>call('submit','story','--check-choices','story='+story),/同時提交/);
  const files=['story='+story,'choices='+choices];
  const first=call('submit','story','--check-choices',...files);
  assert.equal(first.current.state,'pending');
  const record=fs.readFileSync(first.record,'utf8');
  const broken=fixture();broken.events[1].until=.5;
  fs.writeFileSync(choices,JSON.stringify(broken));
  assert.throws(()=>call('submit','story',...files),/待交代/);
  assert.equal(fs.readFileSync(first.record,'utf8'),record);
  assert.equal(call('status').current.stale.length,1);
  fs.writeFileSync(choices,JSON.stringify(fixture()));
  assert.notEqual(call('submit','story',...files).current.version,first.current.version);
});

test('看見細微表情才動的人若在身後，回查線索途徑；允許聲音、鏡面及非反應者',()=>{
  function review(anchor,position,who='旅客') {
    const x=fixture(),[cue,first]=x.events;
    cue.anchor=anchor;
    first.position=position;
    if(who!=='旅客'){cue.actor='旅客';delete cue.seenBy;}
    return storyChoices(x,text.replace('車長打開車門',anchor)).hints??[];
  }
  for (const [a,p] of [['車長悄悄眨眼','緊靠車長背後'],['车长忽然张开嘴','离开他的正后方']]){
    const notes=review(a,p);
    assert.ok(notes.some(h=>h.event==='enter'&&/open.*旅客.*視線/.test(h.message)));
    assert.deepEqual(review(a,'在車長正前方'),[]);
    assert.deepEqual(review(a,p+'，從鏡中看見'),[]);
    assert.deepEqual(review(a,p,'同人'),[]);
  }
  assert.deepEqual(review('车长张开嘴，吸气声响起','背後'),[]);
  assert.deepEqual(review('車長轉身露出肩背','背後'),[]);
});
