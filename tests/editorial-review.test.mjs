import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editorialHints, reviewDelivery, reviewPoints} from '../plugin/shared/scripts/editorial_review.mjs';
import {landmarkDistance} from '../plugin/shared/scripts/landmark_distance.mjs';

test('簽定畫面與聲音不可只寫在摘要，鏡內時點及語言各自核對',()=>{
  const s={id:'a',action:'望向車窗',motion:'望向車窗',sound:{zh:'鐘聲',en:'bell'},video_beats:[{at:1,text:{zh:'抬眼',en:'looks up'}}]};
  const check=(point,partial=false)=>{
    const errors=[];
    reviewPoints(point,[s],{languages:['zh','en'],partial,err:(k,m)=>errors.push(m)});
    return errors;
  };
  const p={shot:'a',why:'在出發前看見家人',see:'望向車窗',hear:'嘆氣',at:1};
  s.frame={zh:'門內是月台',en:'platform'};s.end='車廂遮住月台';
  const view={shot:'a',why:'離別',frame:'門內是月台',end:'遮住月台'};
  assert.deepEqual(check([view]),[]);
  assert.deepEqual(check([{...view,frame:'platform',lang:'en'}]),[]);
  assert.equal(check([{...view,frame:view.end,end:view.frame}]).length,2);
  assert.equal(check([{...view,frame:'抬眼'}]).length,1);
  assert.equal(check([{...view,at:0}]).length,1);
  assert.equal(check([{...view,end:' '}]).length,1);
  assert.deepEqual(check(undefined),[]);
  for(const x of [null,{},[],[null],[{...p,typo:true}],[{...p,lang:'de'}],[{...p,at:-1}],[{...p,see:undefined}],[{...p,why:''}]])assert.equal(check(x).length,1);
  assert.equal(check([p]).length,2);
  assert.equal(check([{...p,shot:'b'}]).length,1);
  assert.deepEqual(check([{...p,shot:'b'}],true),[]);
  assert.deepEqual(check([{...p,see:'抬 眼',hear:'鐘聲'}]),[]);
  assert.deepEqual(check([{...p,lang:'en',see:'looks up',hear:'bell'}]),[]);
  assert.equal(check([{...p,at:0,see:'抬眼',hear:'鐘聲'}]).length,1);
  delete s.video_beats;
  assert.deepEqual(check([{...p,at:undefined,hear:'鐘聲'}]),[]);
});
test('送件鎖定只接受本鏡及其合併段落，模板、語言與生成尾量分開查',()=>{
  const line='she looks up';
  const points=[{shot:'a',lang:'en',prompt:line,why:'辨認聲源'}];
  const group=body=>`${line}\n0–1.5s | a ${body}\n1.5–3s | b｜${line}\n3–4s | ${line}`;
  const plan={languages:['zh','en'],shots:[{id:'a',video:'va'}],
    tasks:[{id:'va',prompts:{en:line}},{id:'group',prompts:{en:group(line)}}],
    merges:[{video:'group',shots:[{id:'a',start:0,end:1.5},{id:'b',start:1.5,end:3}]}],
    referenceTemplates:{group:{prompts:{zh:group(line),en:group(line)}}}};
  const check=()=>{
    const errors=[];
    reviewDelivery(points,plan,{err:(_,message)=>errors.push(message)});
    return errors;
  };
  assert.deepEqual(check(),[]);
  plan.referenceTemplates.group.prompts.en=group('she waits');
  assert.match(check().join(),/a group en.*辨認聲源/);
  plan.referenceTemplates.group.prompts.en=group(line);
  plan.tasks[1].prompts.en=group('she waits');
  assert.equal(check().length,1);
  plan.tasks[0].prompts.en='she waits';
  assert.equal(check().length,2);
  plan.shots=[];
  reviewDelivery(points,plan,{partial:true,err:assert.fail});
});

test('相同比例的節奏提示按實際相鄰場次、呼應和計時重設',()=>{
  const shots=['a','b','c','d'].map(id=>({id,scene:'s',video_beats:[{at:0,text:'等待'},{at:0.5,text:'追出一步'}]}));
  const direction={rounds:shots.map((s,i)=>({from:s.id,shots:[s],start:i,end:i+1}))};
  const group={id:'G',members:shots,duration:4,generatedDuration:4};
  function check(){
    const hits=[];
    editorialHints(shots,[group],direction,{sceneId:s=>s.scene,lang:'zh',hint:(k,m)=>hits.push(k+' '+m)});
    return hits;
  }
  assert.equal(check().length,2);
  assert.match(check()[0],/a、b、c、d.*0.5/);
  group.generatedDuration=5;
  const r=direction.rounds[1];
  r.start=1.2;
  assert.match(check()[0],/^b、c、d /);
  r.start=1;
  for (const [obj,k,v] of [[r,'echo','重複倒數'],[direction.rounds[2],'start',2.2],[shots[1],'scene','new'],[shots[1].video_beats[1],'at',undefined]]){
    const old=obj[k];obj[k]=v;assert.deepEqual(check(),[]);obj[k]=old;
  }
  shots[1].video_beats[1].at=0.7;
  shots[0].size='中全景';
  Object.assign(shots[1],{size:'特寫',camera:'推近',end:'近景停住'});
  shots[2].video_beats[1].text='她呼气';
  assert.equal(check().length,3);
  shots[2].sound='呼气';shots[1].end='特寫停住';shots[0].size='全景';
  assert.deepEqual(check(),[]);
});
test('白模按平面外接矩形取距離下限，未知地標不推測',()=>{
  const face=(tag,x,y)=>[[[x,y,0],[x+1,y,0],[x,y+1,10]],[],tag];
  const m={faces:[face('stage',0,0),face('lamp',4,5),face('floor',0,0)]};
  assert.equal(landmarkDistance(m,'stage','lamp').minimumXY,5);
  assert.equal(landmarkDistance(m,'stage','floor').minimumXY,0);
  assert.throws(()=>landmarkDistance(m,'missing','stage'));
  assert.throws(()=>landmarkDistance(m,'lamp','lamp'));
  m.faces[0][0][0][1]=null;
  assert.throws(()=>landmarkDistance(m,'lamp','stage'));
});
