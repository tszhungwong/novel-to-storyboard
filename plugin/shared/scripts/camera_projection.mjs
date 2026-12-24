// Finite perspective projection for declared staging points. The working frame
// is right handed, X east, Y north, Z up. A Y-down plan must negate its Y axis.
// Results are paper checks only. Only the supplied opaque boxes block direct sightlines.
import {parseAspect} from './aspect_ratio.mjs';

const fail = message => { throw new Error(message); };
const eps = 1e-9;
const finite = Number.isFinite;
const positive = x => finite(x) && x > 0;
const text = x => typeof x === 'string' && x.trim().length;
const vector = (v,n) => Array.isArray(v) && v.length === n && v.every(finite);
const delta = (a,b) => a.map((v,i)=>v-b[i]);
const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0);
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x];
function unit(a,label) {
  const n=Math.hypot(...a);
  if (!finite(n) || n<=eps) fail(label+' 方向長度為零、平行或超界');
  return a.map(v=>v/n);
}
function fields(o,allowed,label) {
  if (!o || typeof o!=='object' || Array.isArray(o)) fail(label+' 要填物件');
  for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(label+' 無此欄位 '+k);
}
function axes(direction,up=[0,0,1]) {
  if (!vector(up,3)) fail('up 要填三個有限數字');
  const forward=unit(direction,'視向或鏡面法線');
  const right=unit(cross(forward,unit(up,'up')),'up 與視向或法線');
  return {forward,right,top:cross(right,forward)};
}
function camera(c,mm,width,ratio) {
  const {forward,right,top}=axes(delta(c.look,c.eye),c.up);
  return xyz=>{
    const ray=delta(xyz,c.eye), depth=dot(ray,forward);
    if (!finite(depth)) fail('深度超界');
    if (depth<=eps) return {inFrame:false,reason:'在機位平面或後方'};
    const x=.5+mm/width*dot(ray,right)/depth;
    const y=.5-mm/width*ratio*dot(ray,top)/depth;
    if (!finite(x)||!finite(y)) fail('投影超界');
    return {x,y,inFrame:x>=-eps&&x<=1+eps&&y>=-eps&&y<=1+eps};
  };
}
function glass(m,eye,project) {
  fields(m,['id','center','normal','size','up','mask'],'mirrors');
  if (!text(m.id)||!vector(m.center,3)||!vector(m.normal,3)||!vector(m.size,2)||!m.size.every(positive))
    fail('鏡面要有 id、中心 center、朝鏡頭這側的 normal 與正的寬高 size');
  if (m.mask!==undefined && !text(m.mask)) fail('mask 要寫可執行的遮除方式');
  const {forward:n,right,top}=axes(m.normal,m.up);
  const side=p=>dot(n,delta(p,m.center)), a=side(eye);
  if (!finite(a)||a<=eps) fail(m.id+' 機位在鏡背或貼在鏡上，請核對法線');
  const reflected=p=>{
    const b=side(p);
    if (!finite(b)||!finite(a+b)) fail(m.id+' 鏡面距離超界');
    if (b<=eps) return {inFrame:false,reason:'目標在鏡背或鏡面上'};
    const virtual=p.map((v,i)=>v-2*b*n[i]);
    const hit=eye.map((v,i)=>v+(virtual[i]-v)*(a/(a+b)));
    const offset=delta(hit,m.center);
    const margin=Math.min(m.size[0]/2-Math.abs(dot(offset,right)),m.size[1]/2-Math.abs(dot(offset,top)));
    if (!finite(margin)) fail(m.id+' 鏡面交點超界');
    if (margin < -eps) return {hit,margin,inFrame:false,reason:'光路錯過有限鏡面'};
    return {hit,margin,...project(hit)};
  };
  const self=reflected(eye).inFrame;
  if (self&&!m.mask) fail(m.id+' 照到鏡頭自身。移機、改鏡面或填 mask 明列遮除與實拍覆核');
  return {reflected,record:{id:m.id,self,...(m.mask?{mask:m.mask}:{})}};
}
function target(p,project,mirrors,names) {
  fields(p,['name','xyz','expect','via','box'],'points');
  if (!text(p.name)||names.has(p.name)||!vector(p.xyz,3)) fail('每點要有不重複的 name 與三維 xyz');
  names.add(p.name);
  const {name,expect='in',via,box}=p;
  if (!['in','out'].includes(expect)) fail(name+' expect 限 in 或 out');
  if (via!==undefined&&!mirrors.has(via)) fail(name+' 未定義鏡面 '+via);
  if (box!==undefined && (expect!=='in'||!vector(box,4)||box.some(x=>x<0||x>1)||box[0]>=box[2]||box[1]>=box[3]))
    fail(name+' box 限入框點的左、上、右、下，範圍 0 至 1');
  const r=via===undefined?project(p.xyz):mirrors.get(via).reflected(p.xyz);
  const position=r.reason??('x='+r.x.toFixed(4)+' y='+r.y.toFixed(4));
  if (r.inFrame!==(expect==='in')) fail(name+(r.inFrame?' 意外入框 ':' 出框 ')+position);
  if (box&&(r.x<box[0]-eps||r.y<box[1]-eps||r.x>box[2]+eps||r.y>box[3]+eps)) fail(name+' 超出指定區域 '+position);
  return {name,expect,...(via?{via}:{}),...r};
}

export function heightMeters(height) {
  const match=/^(\d+(?:\.\d+)?)\s*(cm|m)$/i.exec(height);
  if (!match||!finite(Number(match[1]))) return null;
  return Number(match[1])/(match[2].toLowerCase()==='cm'?100:1);
}

// Positive projection onto the requested body side. A fixed floor heading
// belongs to this interval alone, independent of camera and gaze.
function lateralAxis(rule) {
  const {side,facing_xy:heading,min_m:lo}=rule;
  if (side===undefined && heading===undefined) return null;
  if (!['left','right'].includes(side) || !vector(heading,2) || !positive(lo) ||
      rule.prev!==undefined || rule.plane!==undefined || rule.segment_end!==undefined)
    fail('左右距離需 side、facing_xy 和正的 min_m，只限同格兩個實體點，不能併用 plane、segment_end 或 prev');
  const [x,y]=unit(heading,'側向量距的朝向');
  return side==='left' ? [-y,x] : [y,-x];
}

// Distances are between physical points, even if one is seen through glass.
// The director chooses the interval and tolerances, never inferred from a label.
function sampleDistances(checks, reports, prev, partial) {
  const at=new Map(checks.map((c,i)=>[c.at,i]));
  const point=(c,name,solid=false)=>{
    const p=c?.points?.find?.(q=>q?.name===name);
    if (!vector(p?.xyz,3)) fail('距離找不到有效取樣點 '+name+'，請核實名稱與時點');
    if (solid && p.via!==undefined) fail(c.at+' 秒 '+(solid==='side'?'側向':'線段')+'量距只用實體取樣點，請另標 '+name);
    return p.xyz;
  };
  for (const [i,c] of checks.entries()) {
    if (c.distances===undefined) continue;
    if (!Array.isArray(c.distances)||!c.distances.length) fail('距離 distances 應為非空陣列');
    for (const rule of c.distances) {
      fields(rule,['a','b','segment_end','plane','min_m','max_m','until','prev','side','facing_xy'],'距離');
      const {a,b,segment_end:tip,min_m:lo,max_m:hi,until,prev:id}=rule;
      const lateral=lateralAxis(rule);
      const line=tip!==undefined, flat=rule.plane!==undefined;
      if(flat&&(rule.plane!=='xy'||line)) fail('距離 plane 只限兩點量水平投影 xy，線段接觸另量三維距離');
      if (line && (!text(tip)||tip===a||tip===b||a===b||id!==undefined))
        fail('線段需同格三個不同的實體取樣點，不能跨切');
      if (!text(a)||!text(b)||(id===undefined&&a===b)) fail('距離需兩個不同的實體取樣點');
      if ((lo===undefined&&hi===undefined)||[lo,hi].some(m=>m!==undefined&&(!finite(m)||m<0))||hi<lo)
        fail('距離上下限須非負、順序正確，至少一項');
      const end=until===undefined?i:at.get(until);
      if (until!==undefined && !(end>i)) fail('距離 until 要指向後面的確切取樣時點');
      let prior;
      if (id!==undefined) {
        if (!text(id)||c.at!==0||until!==undefined) fail('跨切距離要寫前鏡編號，僅限本鏡起幅，不能延用');
        if (!prev && partial) {
          point(c,a);
          (reports[i].distances??=[]).push({...rule,pending:true});
          continue;
        }
        prior=prev?.frame_checks?.at?.(-1);
        if (prev?.id!==id||!prior||prior.at!==Number(prev.duration))
          fail('跨切距離請核對相鄰前鏡 '+id+' 與確切鏡尾取樣');
      }
      for(let j=i;j<=end;j++) {
        const t=checks[j], solid=lateral?'side':line, p=point(t,a,solid), base=point(prior??t,b,solid);
        let closest=base, fraction;
        if (line) {
          const endPoint=point(t,tip,true), axis=delta(endPoint,base), square=dot(axis,axis);
          if (!finite(square)||square<=eps*eps) fail(t.at+' 秒 線段 '+b+' 至 '+tip+' 長度為零或超界');
          // Nearest point on the closed segment, not its infinite extension.
          fraction=Math.min(1,Math.max(0,dot(delta(p,base),axis)/square));
          closest=fraction===1?endPoint:base.map((v,k)=>v+fraction*axis[k]);
        }
        const difference=delta(p,closest);
        const meters=lateral ? dot(lateral,difference) : flat ? Math.hypot(difference[0],difference[1]) : Math.hypot(...difference);
        if (!finite(meters)||(lateral&&meters<=0)||meters+eps<lo||meters-eps>hi) {
          const kind=lateral?(rule.side==='left'?'左側':'右側'):(flat?'水平':'');
          fail(t.at+' 秒 '+kind+'距離 '+a+' 至 '+(id?id+' ':'')+b+(line?' 至 '+tip+' 線段':'')+' 為 '+meters.toFixed(4)+'m，需 '+(lo??0)+' 至 '+(hi??'不限')+'m');
        }
        (reports[j].distances??=[]).push(line?{...rule,meters,fraction}:{...rule,meters});
      }
    }
  }
}

// Measure separation in the actual frame. This measures the labelled edges,
// not an object's physical length or whether the region is resolved in focus.
function screenSpans(checks,reports) {
  const index=new Map(checks.map((c,i)=>[c.at,i]));
  const measured=reports.map(r=>new Map(r.points.map(p=>[p.name,p])));
  for(const [i,c] of checks.entries()){
    if (c.screen_spans===undefined) continue;
    if (!Array.isArray(c.screen_spans)||!c.screen_spans.length) fail('銀幕間距 screen_spans 應為非空陣列');
    for(const rule of c.screen_spans){
      fields(rule,['a','b','axis','min_ratio','max_ratio','until'],'銀幕間距');
      const {a,b,axis,min_ratio:lo,max_ratio:hi,until}=rule;
      if(!text(a)||!text(b)||a===b||!['x','y'].includes(axis)) fail('銀幕間距需要兩個不同的入框點及 x 或 y 軸');
      if((lo===undefined&&hi===undefined)||[lo,hi].some(m=>m!==undefined&&(!finite(m)||m<0||m>1))||hi<lo)
        fail('銀幕間距的畫幅比例介於 0 和 1，至少填一端且下限不可較大');
      const end=until===undefined?i:index.get(until);
      if(until!==undefined&&!(end>i)) fail('銀幕間距 until 要指向後面的確切取樣時點');
      for(let j=i;j<=end;j++){
        const p=measured[j].get(a),q=measured[j].get(b);
        const subject=checks[j].at+' 秒 銀幕間距 '+a+' 至 '+b+' 沿 '+axis;
        if(!p?.inFrame||!q?.inFrame) fail(subject+' 要兩個入框點');
        const ratio=Math.abs(p[axis]-q[axis]);
        if(!finite(ratio)||ratio+eps<lo||ratio-eps>hi)
          fail(subject+' 為 '+ratio.toFixed(6)+'，需 '+(lo??0)+' 至 '+(hi??1));
        (reports[j].screenSpans??=[]).push({...rule,ratio});
      }
    }
  }
}

// Test only the finite segment between the eye and a real object. Rectangular
// blockers have thickness. A ray running along the edge proves neither state.
function crosses(start,ray,box,pad) {
  let low=0,high=1;
  for (let k=0;k<3;k++) {
    const a=box.min[k]-pad, b=box.max[k]+pad, x=start[k], v=ray[k];
    if (!finite(a)||!finite(b)) fail('視線餘量超界');
    if (a>b) return false;
    if (v===0) {
      if (x<a||x>b) return false;
      continue;
    }
    const p=(a-x)/v, q=(b-x)/v;
    low=Math.max(low,Math.min(p,q));
    high=Math.min(high,Math.max(p,q));
    if (low>high) return false;
  }
  return true;
}
function checkSightlines({occluders, sightlines, eye, points}) {
  if (occluders===undefined && sightlines===undefined) return;
  if (!Array.isArray(occluders)||!occluders.length) fail('遮擋體 occluders 須為非空陣列');
  const seen=new Set();
  for (const box of occluders) {
    fields(box,['id','min','max'],'遮擋體');
    if (!text(box.id)||seen.has(box.id)||!vector(box.min,3)||!vector(box.max,3)||
        box.min.some((v,k)=>box.max[k]-v<=eps*2||!finite(box.max[k]-v)))
      fail('遮擋體要有唯一 id 及各軸有厚度的 min、max');
    seen.add(box.id);
  }
  if (!Array.isArray(sightlines)||!sightlines.length) fail('視線 sightlines 須為非空陣列');
  const world=new Map(points.map(p=>[p.name,p]));
  const resolve=name=>{
    const p=world.get(name);
    if (!text(name)||!p||p.via!==undefined) fail('視線請用本時點直接標記的實體點 '+name);
    return p.xyz;
  };
  return sightlines.map(s=>{
    fields(s,['from','to','expect','margin_m'],'視線');
    const {from,to,expect='clear',margin_m:margin=0}=s;
    if (!['clear','blocked'].includes(expect)||!finite(margin)||margin<0||(margin>0 && expect==='blocked'))
      fail('視線 expect 限 clear 或 blocked，只有 clear 可加非負餘量');
    const start=from===undefined?eye:resolve(from),ray=delta(resolve(to),start),length=Math.hypot(...ray);
    if (!finite(length)||length<=eps) fail('視線起終點重合或超界');
    const label='視線 '+(from??'鏡心')+' 至 '+to;
    const hits=occluders.filter(b=>crosses(start,ray,b,-eps)).map(b=>b.id);
    if (expect==='clear' && hits.length) fail(label+' 被遮住 '+hits.join('、'));
    if (!hits.length) {
      const edge=occluders.find(b=>crosses(start,ray,b,eps));
      if (edge) fail(label+' 掠邊，無法穩定判斷 '+edge.id);
      if (expect==='blocked') fail(label+' 未被遮住');
      if (margin>0) {
        const risk=occluders.find(b=>crosses(start,ray,b,margin));
        if (risk) fail(label+' 餘量不足 '+risk.id);
      }
    }
    return {...s,expect,hits};
  });
}

// Check one or more instants, never extrapolate a whole move from its endpoints.
export function frameChecks(shot,aspect,nominal,height=shot.height,{prev,partial=false}={}) {
  const ratio=parseAspect(aspect)?.ratio, checks=shot.frame_checks;
  if (!ratio||!positive(Number(shot.duration))) fail('先核對畫幅與鏡長');
  if (!Array.isArray(checks)||!checks.length) fail('至少要有一個取景時點');
  let last=-1;
  const reports=checks.map((c,i)=>{
    fields(c,['at','eye','look','up','width_mm','focal_mm','zoom','mirrors','points','distances','screen_spans','occluders','sightlines'],'第 '+(i+1)+' 個時點');
    const {at,eye,look,width_mm:width=36,focal_mm:mm=nominal,mirrors=[],points}=c;
    if (!finite(at)||at<0||at>Number(shot.duration)||at<=last) fail('at 要用遞增的鏡內秒數，不可超出鏡長');
    last=at;
    try {
      if (!vector(eye,3)||!vector(look,3)) fail('eye 與 look 各填三個有限數字');
      const level=heightMeters(height);
      if (at===0 && level!==null && Math.abs(eye[2]-level)>eps) fail('起幅鏡心離地高度與 height 不符');
      if (!positive(mm)||!positive(width)) fail('要有正的焦距與有效成像寬，焦段不明時填 focal_mm');
      if (c.zoom!==undefined&&!text(c.zoom)) fail('zoom 要寫變焦動作');
      if (positive(nominal)&&mm!==nominal&&!(at>0&&text(c.zoom))) fail('焦距與鏡頭不合，變焦後的時點請填 zoom');
      if (!Array.isArray(mirrors)||!Array.isArray(points)||!points.length) fail('mirrors 與 points 要填陣列，至少驗一個點');
      const project=camera(c,mm,width,ratio), planes=new Map(), names=new Set();
      for (const m of mirrors) {
        const mirror=glass(m,eye,project);
        if (planes.has(m.id)) fail('重複鏡面 '+m.id);
        planes.set(m.id,mirror);
      }
      const projected=points.map(p=>target(p,project,planes,names));
      const sightlines=checkSightlines(c);
      return {at,focalMm:mm,widthMm:width,mirrors:[...planes.values()].map(m=>m.record),
        points:projected,...(sightlines?{sightlines}:{})};
    } catch (e) { fail(at+' 秒 '+e.message); }
  });
  sampleDistances(checks,reports,prev,partial);
  if(checks.some(c=>c.screen_spans!==undefined)) screenSpans(checks,reports);
  return reports;
}

// Director's questions, never blocking geometry inferred from a different shot.
// Reproject an unresolved camera occlusion as a counterfactual. Only authored
// lines in the new view can confirm a hold or retire it with a reveal.
export function visibilityReview(shots,aspect,reports){
  const ratio=parseAspect(aspect)?.ratio;
  const carry=[],gaps=[],changes=[],inside=[],cutOffsets=[],hidden=new Map();
  const round=n=>Number(n.toFixed(6));
  let scene,tail;
  for(const s of shots){
    const frames=reports.get(s.id)??[],shot=s.id;
    // A world mark sampled on both sides of an edit has no intervening
    // seconds. List the actual displacement, including shared changes of
    // origin. Matching names alone cannot establish identity or elapsed time.
    if(!s.scene||s.scene!==scene){hidden.clear();tail=null;}
    if(tail && frames[0]?.at===0){
      for(const p of s.frame_checks[0].points){
        const before=tail.points.get(p.name);
        if(!before||p.via!==undefined)continue;
        const shift=delta(p.xyz,before),distance=Math.hypot(...shift);
        if(round(distance)>0)cutOffsets.push({origin:tail.shot,shot,point:p.name,delta:shift.map(round),distance:round(distance)});
      }
    }
    tail=null;
    scene=s.scene;
    const seen=new Map(),overlap=new Map(),warned=new Set();
    if(frames[0]?.at!==0) for(const [point,prior] of hidden)
      gaps.push({shot,point,origin:prior.origin});
    for(const [i,report] of frames.entries()){
      const c=s.frame_checks[i],{at}=report;
      const points=new Map(c.points.filter(p=>p.via===undefined).map(p=>[p.name,p.xyz]));
      if(at===Number(s.duration))tail={shot,points};
      const checked=new Set();
      for(const line of report.sightlines??[]){
        const {to:point,expect}=line,from=line.from??null;
        const key=JSON.stringify([from,point]),prior=seen.get(key);
        if(prior&&prior.expect!==expect)changes.push({shot,from,point,after:prior.at,at,expect});
        seen.set(key,{expect,at});
        if(from!==null)continue;
        checked.add(point);
        if(expect==='clear')hidden.delete(point);
        else if(at===Number(s.duration))
          hidden.set(point,{origin:shot,xyz:points.get(point),previousHits:line.hits});
      }
      if(hidden.size){
        const project=camera(c,report.focalMm,report.widthMm,ratio);
        for(const [point,prior] of hidden){
          if(checked.has(point)||warned.has(point))continue;
          const xyz=points.get(point)??prior.xyz;
          let r;
          try { r=project(xyz); }
          catch { gaps.push({shot,point,origin:prior.origin,at});warned.add(point);continue; }
          if(!r.inFrame)continue;
          carry.push({origin:prior.origin,shot,point,at,position:points.has(point)?'sample':'prior',
            x:round(r.x),y:round(r.y),previousHits:prior.previousHits});
          warned.add(point);
        }
      }
      // A point inside a box may belong to that same object. Do not equate
      // coarse bounding boxes with solid bodies or assume an unmodelled recess.
      for(const [point,xyz] of points) for(const b of c.occluders??[]){
        const depth=Math.min(...xyz.flatMap((x,k)=>[x-b.min[k],b.max[k]-x]));
        if(depth<=eps)continue;
        const key=JSON.stringify([point,b.id]);
        let row=overlap.get(key);
        if(!row){
          row={shot,point,box:b.id,first:at,last:at,maxInset:0};
          overlap.set(key,row);inside.push(row);
        }
        row.last=at;
        row.maxInset=Math.max(row.maxInset,round(depth));
      }
    }
  }
  return {carry,gaps,changes,inside,cutOffsets};
}
