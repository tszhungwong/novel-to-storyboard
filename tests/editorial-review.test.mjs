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
test('一般戲的膝上取景核對起幅、實際節拍與落幅，不把提到鞋腳都當成落點',()=>{
  const hints = (shot,lang='zh')=>{
    const hits=[];
    editorialHints([{id:'a',size:'中全景',camera:'固定',...shot}],[],null,{lang,hint:(id,m)=>hits.push(id+' '+m)});
    return hits;
  };
  for (const s of [
    {frame:'右鞋尖抵住門檻',camera:'下搖'},
    {motion:'右腳尖把球向前推，抬起左腳'},
    {video_beats:[{at:0,text:'望向門外'},{at:1,text:'鞋底踩上紅線'}]},
    {motion:'推門出去',end:'她赤腳踏過石階'},
    {motion:'畫外有人敲門，左腳踩住紙條'},
  ]) assert.match(hints(s).join(),/^a 膝上取景.*落點/u);
  assert.match(hints({motion:{en:'Her boot lands on the line.'}},'en').join(),/膝上取景/u);
  const motion='右腳踩住紙條';
  for (const s of [
    {size:'全景',motion},{type:'插入',motion},{camera:'緩慢下搖',motion},
    {motion:'鏡頭移到腳尖，右腳踩住紙條'},{motion,end:'腳底入畫'},
    {motion:'右腳踩住紙條，腳部留在畫外'},{motion:'她手裡的鞋落在桌上'},
    {motion:'畫外右腳踩住紙條'},{motion:'只聽鞋底踩地的聲音'},
    {motion:'倒退一步，鞋盒從椅背落地，椅腳停穩，低頭看鞋'},
    {motion:'穿著皮鞋走兩步',frame:'左腳後方露出一袋書'},
    {motion,video_beats:[{at:0,text:'抬眼'}]},{action:motion,sound:'鞋底踩地',motion:'她呼氣'},
  ]) assert.deepEqual(hints(s),[],JSON.stringify(s));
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

function cropHints(patch,lang='zh',bodySize){
  const out=[];
  editorialHints([{id:'a',size:'中全景',camera:'固定',...patch}],[],null,
    {lang,bodySize,hint:(id,m)=>out.push(id+' '+m)});
  return out;
}

test('膝上起幅明寫全身不能靠後來的運鏡消解，關鍵是看見，並非演員用了全身',()=>{
  for(const s of [
    {frame:'兩人全身入鏡，從舞池後方開始',camera:'拉遠'},
    {video_beats:[{at:0,text:'镜头横移，保持看清两人全身'},{at:1,text:'她轉頭'}]},
    {size:'近景',motion:'畫面保持她的全身入鏡'},
    {size:'中景',frame:'全身清楚可見'},
    {size:'特寫',camera:'固定',end:'人物全身入畫'}
  ])assert.match(cropHints(s).join(),/取景.*全身.*起幅/u,JSON.stringify(s));
  assert.match(cropHints({frame:{en:'Both dancers are visible, full body in frame.'}},'en').join(),/取景.*全身/u);
  assert.match(cropHints({size:'中遠景',frame:'起幅全身入鏡'},'zh',()=> '中全景').join(),/取景.*全身/u);
});

test('分腳跟作為落點證據，畫外聲與口令不要求膝下入畫',()=>{
  for(const s of [{motion:'兩人屈膝，腳跟向外分開'}, {video_beats:[{at:1.5,text:'屈膝开脚跟，沿弧线停下'}]}])
    assert.match(cropHints(s).join(),/膝上取景.*落點/u);
  assert.match(cropHints({motion:{en:'The heels spread apart.'}},'en').join(),/膝上取景/u);
  for(const motion of ['只聽畫外腳跟分開的摩擦聲','前脚跟着后脚走','腳跟在畫外，右肩往下壓','镜头移到鞋底，她打开脚跟'])
    assert.deepEqual(cropHints({motion}),[],motion);
});

test('全身證據容許拉遠後才出現、背景投影、否定、物件和不拍人物的鏡頭',()=>{
  for(const s of [
    {size:'全景',frame:'全身入鏡'}, {type:'插入',frame:'全身入鏡'},
    {camera:'拉遠',frame:'兩張臉',end:'全身入鏡'},
    {camera:'拉遠',video_beats:[{at:0,text:'镜头拉远到两人全身入画'}]},
    {motion:'她全身發抖，他使出全身的力氣'}, {frame:'畫中孩子全身入鏡'},
    {frame:'身後的鏡中倒影全身入鏡'}, {frame:'只收上半身，不讓全身入畫'},
    {motion:'聽到窗外有人說要全身入鏡'}, {motion:'她看著全身鏡，背後一張全身照'},
    {motion:'全身入鏡',video_beats:[{at:0,text:'手抬到眉心'}]}
  ])assert.deepEqual(cropHints(s),[],JSON.stringify(s));
  assert.deepEqual(cropHints({frame:'全身入鏡'},'zh',()=>''),[]);
  assert.deepEqual(cropHints({frame:{en:'No full body in frame.'}},'en'),[]);
});

const projection=()=>import('../plugin/shared/scripts/camera_projection.mjs');
function layout(){
  return {at:0,eye:[0,-2.45,1.45],look:[0,0,1.45],
    points:[{name:'臉',xyz:[0,0,1.65]},{name:'台沿',xyz:[0,-.3,.85]}]};
}
test('取景實算，深度影響垂直裁切，留白按橫豎畫幅分開驗',async()=>{
  const {frameChecks}=await projection();
  const c=layout(), shot={duration:4,frame_checks:[c]};
  const run=(aspect='16:9')=>frameChecks(shot,aspect,50);
  assert.throws(()=>run(),/台沿.*出框/);
  c.points[1].expect='out';
  const p=run()[0].points;
  assert.ok(Math.abs(p[1].y-(.5+50*.6/(20.25*2.15)))<1e-8);
  assert.equal(p[0].x,.5);
  assert.throws(()=>run('9:16'),/台沿.*入框/);
  delete c.points[1].expect;
  c.eye=[0,-2.85,1.45]; c.look=[0,0,1.23];
  assert.ok(run()[0].points.every(p=>p.inFrame));
  c.points[1].box=[.1,.1,.9,.6];
  assert.throws(()=>run(),/台沿.*區域/);
  c.points[1].box=[.1,.5,.9,.98];
  c.points.push({name:'後方',xyz:[0,-4,1.3],expect:'out'});
  assert.equal(run()[0].points[2].inFrame,false);
});
test('取景實算，鏡內取景要驗有限鏡邊與鏡頭自身，鏡背不算',async()=>{
  const {frameChecks}=await projection();
  const pane={id:'窗',center:[0,0,1],normal:[0,-1,0],size:[1,2]};
  const point={name:'倒影',xyz:[0,-1,1],via:'窗'};
  const c={at:0,eye:[0,-3,1],look:[0,0,1],mirrors:[pane],points:[point]};
  const run=()=>frameChecks({duration:1,frame_checks:[c]},'16:9',35);
  assert.throws(run,/窗.*鏡頭自身/);
  pane.mask='同機淨板局部合成';
  const result=run()[0];
  assert.deepEqual(result.points[0].hit,[0,0,1]);
  assert.equal(result.mirrors[0].self,true);
  assert.equal(result.mirrors[0].mask,pane.mask);
  point.xyz=[.8,-1,1];
  assert.throws(run,/倒影.*鏡面/);
  point.expect='out';assert.equal(run()[0].points[0].inFrame,false);
  point.xyz=[0,1,1];delete point.expect;
  assert.throws(run,/倒影.*背/);
  c.eye=[.65,-3,1]; point.xyz=[0,-1,1];delete pane.mask;
  assert.equal(run()[0].mirrors[0].self,false);
  point.via='別面';assert.throws(run,/別面/);
});
test('取景實算，不把缺資料、錯時點與奇異座標算成可見',async()=>{
  const {frameChecks}=await projection();
  const c={at:0,eye:[0,0,2],look:[0,0,0],up:[0,1,0],points:[{name:'右上',xyz:[.1,.1,.1]}]};
  const run=(list=[c],lens=35,ar='1:1')=>frameChecks({duration:1,frame_checks:list},ar,lens);
  const result=run()[0].points[0];
  assert.ok(result.x>.5&&result.y<.5);
  for(const bad of [{at:2},{at:-1},{at:'0'},{up:[0,0,1]},{look:c.eye},{points:[]},{width_mm:0},
    {focal_mm:45},{widht:35},{eye:[null,0,0]},{points:[{name:'a',xyz:[Infinity,0,0]}]},
    {points:[...c.points,...c.points]},{points:[{...c.points[0],expect:'left'}]},
    {points:[{...c.points[0],box:[0,0,1,2]}]},{mirrors:[{}]}])assert.throws(()=>run([{...c,...bad}]));
  assert.throws(()=>run([c,c]));assert.throws(()=>run([]));assert.throws(()=>run([c],null));
  assert.throws(()=>run([c],35,'未知'));
  assert.equal(run([{...c,focal_mm:50}],null)[0].focalMm,50);
  assert.equal(run([c,{...c,at:1,focal_mm:40,zoom:'往長端變焦'}])[1].focalMm,40);
});

test('同框兩掌不能重疊，頭耳間距要到末次取樣，切到新機位仍須握在同一處',async()=>{
  const {frameChecks}=await projection();
  const c={at:0,eye:[0,-3,1],look:[0,0,1],points:[{name:'甲',xyz:[0,0,.8]},{name:'乙',xyz:[.03,0,.8]}]};
  const last={...structuredClone(c),at:1};
  const shot={duration:1,frame_checks:[c,last]};
  const run=(prev,partial=false)=>frameChecks(shot,'16:9',35,null,{prev,partial});
  const rule={a:'甲',b:'乙',min_m:.08,max_m:.09,until:1};
  c.distances=[rule];
  assert.throws(()=>run(),/0 秒 .*甲.*乙.*0\.030/);
  c.points[1].xyz[0]=.08;
  last.points[1].xyz[0]=.12;
  assert.throws(()=>run(),/1 秒 .*甲.*乙.*0\.120/);
  last.points[1].xyz=[0,.09,.8];
  assert.deepEqual(run().map(x=>x.distances[0].meters),[.08,.09]);
  for (const patch of [{until:0},{until:.5},{min_m:1},{max_m:Infinity},{min_m:-.1},{b:'甲'},{b:'手'},{meters:1}]) {
    c.distances=[{...rule,...patch}];
    assert.throws(()=>run(),/距離/);
  }
  c.distances=[{a:'甲',b:'柄',prev:'A',max_m:.003}];
  const prev={id:'A',duration:2,frame_checks:[{at:2,points:[{name:'柄',xyz:[0,0,.887]}]}]};
  assert.throws(()=>run(prev),/甲.*柄.*0\.087/);
  prev.frame_checks[0].points[0].xyz[2]=.8;
  assert.equal(run(prev)[0].distances[0].meters,0);
  assert.throws(()=>run(),/前鏡/);
  assert.equal(run(undefined,true)[0].distances[0].pending,true);
  assert.throws(()=>run({...prev,id:'B'}),/前鏡/);
  assert.throws(()=>run({...prev,duration:2.01}),/前鏡/);
  last.distances=c.distances;
  assert.throws(()=>run(prev),/起幅/);
});

test('同座標查角色與鏡頭兩條視線，分開真正遮擋和掠邊',async()=>{
  const {frameChecks}=await projection();
  const person={name:'視點',xyz:[-1,0,1.5]}, target={name:'鞋面',xyz:[1,0,.1]};
  const rail={id:'橫架',min:[-.5,-.25,.78],max:[.5,.25,.83]};
  const view={from:'視點',to:'鞋面',expect:'blocked'};
  const c={at:0,eye:[0,-4,2],look:[0,0,.8],points:[person,target],occluders:[rail],
    sightlines:[{to:'鞋面'},view]};
  const run=()=>frameChecks({duration:2,frame_checks:[c]},'16:9',26)[0].sightlines;
  assert.deepEqual(run().map(s=>s.hits),[[],['橫架']]);
  view.expect='clear';
  assert.throws(()=>run(),/視點.*鞋面.*橫架/);
  for(const p of c.points) p.xyz[1]=.27;
  assert.deepEqual(run()[1].hits,[]);
  view.margin_m=.03;
  assert.throws(()=>run(),/餘量.*橫架/);
  view.margin_m=.01;
  assert.deepEqual(run()[1].hits,[]);
  delete view.margin_m;
  for(const p of c.points) p.xyz[1]=.25;
  for(const expect of ['clear','blocked']) {
    view.expect=expect;
    assert.throws(()=>run(),/掠邊/);
  }
  for(const p of c.points) p.xyz[1]=.27;
  assert.throws(()=>run(),/未被遮住/);
  view.expect='clear';
  const valid=structuredClone(c);
  for(const patch of [{from:'無名'},{to:'視點'},{margin_m:-.1},{expect:'guess'},{expect:'blocked',margin_m:.1},{m:12}]) {
    c.sightlines=[{...view,...patch}];assert.throws(()=>run(),/視線/);
  }
  Object.assign(c,structuredClone(valid));
  for (const occluders of [undefined,[],[rail,rail],[{...rail,min:[.5,0,.78]}],[{...rail,max:[0,NaN,0]}]]) {
    c.occluders=occluders;assert.throws(()=>run(),/遮擋/);
  }
  Object.assign(c,structuredClone(valid));
  delete c.sightlines;
  assert.throws(()=>run(),/視線/);
});

test('水平距離和實際手到物的直線分開，移動中仍驗各個樣本',async()=>{
  const {frameChecks}=await projection();
  const f=(at,y)=>({at,eye:[0,-8,1],look:[0,0,1],points:[
    {name:'足中',xyz:[0,0,.4]},{name:'扣眼',xyz:[.18,y,2.35]}]});
  const checks=[f(0,.10),f(.5,.46),f(1,.1)];
  const rule={a:'足中',b:'扣眼',plane:'xy',min_m:.20,max_m:.25,until:1};
  checks[0].distances=[rule];
  const run=()=>frameChecks({duration:1,frame_checks:checks},'16:9',35);
  assert.throws(run,/0\.5 秒.*足中.*扣眼.*0\.4940/);
  checks[1].points[1].xyz[1]=.1;
  checks[0].distances.push({a:'足中',b:'扣眼',min_m:1.96,max_m:1.962,until:1});
  for(const r of run()){
    assert.ok(Math.abs(r.distances[0].meters-Math.hypot(.18,.10))<1e-7);
    assert.equal(r.distances[0].plane,'xy');
    assert.ok(r.distances[1].meters>1.95);
  }
  for(const plane of [true,null,'XY','xz','']){rule.plane=plane;assert.throws(run,/plane/);}
  rule.plane='xy';rule.segment_end='尾';assert.throws(run,/plane/);
  delete rule.segment_end;
  checks[1].points[1].via='glass';
  assert.throws(run,/鏡面/);
});

test('朝向的左右距離與機位無關，能識別等距的反側及跨步中間一拍',async()=>{
  const {frameChecks}=await projection();
  const f=(at,y,eye=[0,-5,1])=>({at,eye,look:[0,0,1],points:[
    {name:'內扣',xyz:[.31,y,1.2]},{name:'中縫',xyz:[0,0,1]}]});
  const checks=[f(0,.24),f(.4,-.24),f(1,.24,[0,5,1])];
  const rule={a:'內扣',b:'中縫',facing_xy:[2,0],side:'left',min_m:.23,max_m:.25,until:1};
  checks[0].distances=[{a:'內扣',b:'中縫',min_m:.43,max_m:.45,until:1}];
  const run=()=>frameChecks({duration:1,frame_checks:checks},'16:9',35);
  assert.equal(run().length,3);
  checks[0].distances.push(rule);
  assert.throws(run,/0\.4 秒.*左側.*內扣.*中縫.*-0\.2400/);
  checks[1].points[0].xyz[1]=.24;
  for(const r of run())assert.equal(r.distances[1].meters,.24);
  rule.side='right';rule.facing_xy=[-3,0];assert.equal(run()[1].distances[1].meters,.24);
  rule.facing_xy=[0,1];rule.min_m=.30;rule.max_m=.32;assert.equal(run()[0].distances[1].meters,.31);
  rule.facing_xy=[3,4];rule.min_m=.103;rule.max_m=.105;
  assert.ok(Math.abs(run()[0].distances[1].meters-.104)<1e-9);
  rule.side='left';
  assert.throws(run,/左側/);
});

test('朝向的左右距離不接受缺軸、混合量法、無方向或無餘量',async()=>{
  const {frameChecks}=await projection();
  const f={at:0,eye:[0,-4,1],look:[0,0,1],points:[
    {name:'腳尖',xyz:[.2,0,.8]},{name:'髖',xyz:[0,0,1]}]};
  const base={a:'腳尖',b:'髖',facing_xy:[0,1],side:'right',min_m:.1};
  const run=patch=>{
    f.distances=[{...base,...patch}];
    return frameChecks({duration:1,frame_checks:[f]},'16:9',35,null,{partial:true});
  };
  assert.equal(run({})[0].distances[0].meters,.2);
  for(const patch of [{side:undefined},{side:'front'},{side:null},{facing_xy:undefined},{facing_xy:[0,0]},
    {facing_xy:[0,1,0]},{facing_xy:[1,NaN]},{facing_xy:[1,'0']},{plane:'xy'},{segment_end:'第三點'},
    {prev:'EP01-009'},{min_m:0},{min_m:undefined,max_m:.3}])
    assert.throws(()=>run(patch),/側向|左右距離/);
  assert.throws(()=>run({facing_xy:[1,0]}),/右側/);
  assert.throws(()=>run({max_m:.19}),/右側/);
  assert.throws(()=>run({until:2}),/until/);
  f.mirrors=[{id:'玻璃',center:[0,1,1],normal:[0,-1,0],size:[2,2],mask:'移除攝影機'}];
  f.points[0].via='玻璃';
  assert.throws(()=>run({}),/側向量距只用實體/);
});
test('銀幕間距要用投影，邊緣都入框也可能在同一行',async()=>{
  const {frameChecks}=await projection();
  const f=(at,z)=>({at,eye:[0,-4,1],look:[0,0,1],points:[
    {name:'邊緣',xyz:[0,0,1]},{name:'下緣',xyz:[.2,0,z]}]});
  const a=f(0,.99),b=f(.5,.999),c=f(1,.99);
  const rule={a:'邊緣',b:'下緣',axis:'y',min_ratio:.004,max_ratio:.005,until:1};
  a.screen_spans=[rule,{a:'邊緣',b:'下緣',axis:'x',min_ratio:.05,max_ratio:.05}];
  const run=()=>frameChecks({duration:1,frame_checks:[a,b,c]},'16:9',36);
  assert.throws(run,/0\.5 秒.*邊緣.*下緣.*0\.00044/);
  b.points[1].xyz[2]=.99;
  assert.equal(run()[0].screenSpans.length,2);
  for(const r of run())assert.ok(Math.abs(r.screenSpans[0].ratio-1/225)<1e-9);
  b.points[1].xyz[2]=.981;
  assert.throws(run,/0\.5 秒.*0\.00844/);
  b.points[1].xyz[2]=.99;
  delete rule.min_ratio;delete rule.max_ratio;
  assert.throws(run,/間距/);rule.max_ratio=.1;
  for(const patch of [{min_ratio:-.01},{min_ratio:'0'},{min_ratio:.11},{max_ratio:1.1},{axis:'z'},{axis:null},{b:rule.a},{a:'缺點'},{until:.4},{until:0},{min_pixels:2}]){
    a.screen_spans[0]={...rule,...patch};assert.throws(run,/間距/);
  }
  a.screen_spans[0]=rule;b.points[1]={name:'下緣',xyz:[9,0,1],expect:'out'};
  assert.throws(run,/間距.*入框/);a.screen_spans=[];assert.throws(run,/間距/);
});
test('遠處的水平面由近遠邊投影檢查薄度，垂直面另計',async()=>{
  const {frameChecks}=await projection();
  const c={at:0,eye:[0,0,1.2],look:[0,550,5.6],points:[
    {name:'近岸',xyz:[0,550,-8]},{name:'遠岸',xyz:[0,555,-8]},{name:'岸頂',xyz:[0,550,-7]}]};
  const run=()=>frameChecks({duration:1,frame_checks:[c]},'16:9',220);
  assert.ok(run()[0].points.every(x=>x.inFrame));
  c.screen_spans=[{a:'近岸',b:'遠岸',axis:'y',min_ratio:6/720}];
  assert.throws(run,/間距.*近岸.*遠岸/);
  c.screen_spans[0].b='岸頂';
  const px=run()[0].screenSpans[0].ratio*720;
  assert.ok(px>14.1&&px<14.4);
});

test('有限線段量距逐拍投到實物，兩端外的延長線不算接觸',async()=>{
  const {frameChecks}=await projection();
  const f=(at,x,z)=>({at,eye:[0,-5,1],look:[0,0,1],points:[
    {name:'手背',xyz:[x,.4,z]},{name:'木柄尾',xyz:[-.4,-.4,1]},{name:'木柄尖',xyz:[.2,.4,1]}]});
  const frames=[f(0,.2,1.015),f(.4,.2,1.015),f(1,.2,1.015)];
  const rule={a:'手背',b:'木柄尾',segment_end:'木柄尖',min_m:.014,max_m:.016,until:1};
  frames[0].distances=[rule,{a:'木柄尾',b:'木柄尖',min_m:.999,max_m:1.001,until:1}];
  const run=()=>frameChecks({duration:1,frame_checks:frames},'16:9',35);
  for(const row of run()){
    const [edge,length]=row.distances;
    assert.ok(Math.abs(edge.meters-.015)<1e-7);
    assert.equal(edge.fraction,1);assert.ok(Math.abs(length.meters-1)<1e-7);
    assert.equal(length.fraction,undefined);
  }
  // Same line, 20 cm past the far end.
  frames[1].points[0].xyz=[.32,.56,1];
  assert.throws(run,/0.4 秒.*手背.*木柄尾.*木柄尖.*0\.2000/);
  frames[1].points[0].xyz=[-.52,-.56,1];
  assert.throws(run,/0.4 秒.*0\.2000/);
  frames[1].points[0].xyz=[-.1,0,1.015];
  assert.ok(Math.abs(run()[1].distances[0].fraction-.5)<1e-7);
  frames[1].points[0].xyz=[-.1,0,1.001];
  assert.throws(run,/0.4 秒.*0\.0010/);
  frames[1].points[0].xyz=[-.1,0,1.6];
  assert.throws(run,/0.4 秒.*0\.6000/);
});
test('有限線段量距保留三維、換向及移動支承，拒絕缺名、重點、零長和跨切拼湊',async()=>{
  const {frameChecks}=await projection();
  const f=(at,x)=>({at,eye:[0,-4,1],look:[0,0,1],points:[
    {name:'結',xyz:[x,.015,.8]},{name:'下',xyz:[x,0,.5]},{name:'上',xyz:[x,0,1.7]}]});
  const c=f(0,-.3),d=f(.6,.3),rule={a:'結',b:'下',segment_end:'上',max_m:.016,until:.6};
  const run=(patch={})=>{
    c.distances=[{...rule,...patch}];
    return frameChecks({duration:1,frame_checks:[c,d]},'16:9',35,null,{partial:true});
  };
  for(const row of run())assert.ok(Math.abs(row.distances[0].fraction-.25)<1e-7);
  assert.ok(Math.abs(run({b:'上',segment_end:'下'})[1].distances[0].fraction-.75)<1e-7);
  for(const patch of [{segment_end:'結'},{segment_end:'下'},{segment_end:'  '},{segment_end:0},{segment_end:null},{prev:'A',until:undefined}])assert.throws(()=>run(patch),/線段/);
  d.points[2].name='軸頂';assert.throws(()=>run(),/距離.*上/);
  d.points[2].name='上';d.points[2].xyz=[...d.points[1].xyz];
  assert.throws(()=>run(),/0.6 秒.*線段/);
});
test('有限線段量距不得用鏡像充當實物接點',async()=>{
  const {frameChecks}=await projection();
  const c={at:0,eye:[1.1,-3,1],look:[0,0,1],mirrors:[{id:'面',center:[0,0,1],normal:[0,-1,0],size:[2,2]}],
    points:[{name:'指',xyz:[0,-1,1]},{name:'甲',xyz:[-.2,-1,1]},{name:'乙',xyz:[.2,-1,1]}],
    distances:[{a:'指',b:'甲',segment_end:'乙',max_m:.01}]};
  const run=()=>frameChecks({duration:1,frame_checks:[c]},'16:9',35);
  assert.equal(run()[0].distances[0].meters,0);
  for(const p of c.points){
    p.via='面';
    assert.throws(run,/線段.*實體/);delete p.via;
  }
});
