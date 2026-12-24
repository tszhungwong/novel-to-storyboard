// Optional editorial timeline, in cut time. Never mutate prompts or production tasks.
import {editorialDigest as digest,taskClosure} from './director_supervision.mjs';
import {deliveryTexts,negatedPrefix} from './editorial_review.mjs';
import {storyWindow} from './story_choices.mjs';
const sec = n => Math.round(n * 1e6) / 1e6;
const positive = n => Number.isFinite(n) && n > 0;
const word = s => typeof s === 'string' && !!s.trim();
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const owns = (v,k) => Object.prototype.hasOwnProperty.call(v,k);
const audio = ['dialogue','breath','foley','effect','ambience','special','music'];
const tracks = ['performance','movement','camera','read','light','vfx','edit',...audio];
const fields = ['id','shot','end_shot','track','cue','purpose','after','anchor','take','subject','from','to',
  'alternate','cost','check','source','audience','mask','result','proof','basis','story_id','cue_after','sample_point','post_anchor'];
const numbers = ['obscured','at','until','minimum','distance','speed','level'];
const statuses = ['verified','review','trial','conflict','na'];
const levels = ['劇本及表演','文字預演','空間走位','動態試剪','實片'];

// Hash only the task inputs for this passage. An unrelated shot's notes do not invalidate it.
function trace(plan, ids, tasks, mergedByVideo) {
  const clips = plan.shots.filter(s=>ids.has(s.id));
  const groups = (plan.merges || []).filter(g=>g.shots.some(s=>ids.has(s.id)));
  const touched=taskClosure([...clips,...groups].map(item=>item.video),tasks,mergedByVideo);
  const dependencies=(plan.merges||[]).filter(g=>touched.has(g.video));
  const templates=[...touched].filter(id=>plan.referenceTemplates?.[id]).map(id=>[id,plan.referenceTemplates[id]]);
  return {groups,dependencies,tasks:[...touched].map(id=>tasks.get(id)),...(templates.length?{templates}:{})};
}

// Unlike review_points, authored anchors are exact substrings, including spacing.
function hasAnchor(body,anchor) {
  for (let at=body.indexOf(anchor);at>=0;at=body.indexOf(anchor,at+1))
    if (!negatedPrefix(body.slice(0,at))) return true;
  return false;
}

// An optional literal belongs to one shot's post handoff, never to a
// neighbouring clip, a model prompt or the reviewer's own explanation.
function postText(s,lang) {
  return typeof s?.post==='string'?s.post:s?.post?.[lang]??'';
}
export function checkPostDelivery(plan,lang) {
  for (const row of plan.filmReview?.rows??[]) {
    if (!row.post_anchor) continue;
    const body=postText(plan.shots.find(s=>s.id===row.shot),lang);
    if (!word(row.post_anchor) || !word(body) || !hasAnchor(body,row.post_anchor) ||
        row.status==='conflict' || (row.end_shot && row.end_shot!==row.shot))
      throw new Error(row.shot+' '+row.id+' · 請核對後製交付與本鏡依據「'+row.post_anchor+'」 '+(row.problems??[]).join('、'));
  }
}

// Only an explicit cue_after turns a dialogue cue into a delivery constraint.
function lockCue(row, context, prompts, requireRule) {
  const {id,shot,anchor,cue_after} = row;
  const check = (ok,reason) => requireRule(ok,id,shot+' line.cues · '+reason);
  check(anchor && (!row.end_shot || row.end_shot===shot) && context,'cue_after 需單鏡事件和 anchor');
  const {parts,speech} = context;
  const index = parts.findIndex(p=>p.after===cue_after);
  const action = parts[index]?.action;
  const pos = action?.indexOf(anchor);
  check(pos>=0 && pos===action.lastIndexOf(anchor) && hasAnchor(action,anchor) &&
      parts.every((p,i)=>i===index || !p.action.includes(anchor)),
    '「'+anchor+'」須唯一出現在「'+cue_after+'」的動作中，否定動作須連否定詞一起填');
  const quote = parts[index].quote, next = parts[index+1];
  if (speech) check(next ? row.start>=sec(speech.start) && row.end<=sec(speech.end) : row.start>=sec(speech.end),
    '卡字動作與整句台詞的時窗不符');
  check(prompts.length,'缺少影片任務');
  for (const {label:video,whole,body:prompt,invalid} of prompts) {
    check(!invalid,video+' '+invalid);
    const at=prompt.indexOf(anchor);
    const left=prompt.lastIndexOf(quote,at);
    check(at>=0 && hasAnchor(prompt,anchor) && whole.indexOf(anchor)===whole.lastIndexOf(anchor) && (!quote || left>=0 && left+quote.length<=at &&
      (!next || prompt.indexOf(next.quote,left+quote.length)>=at+anchor.length)),
      video+' 送件詞須在「'+cue_after+'」後、下一句前保留唯一的「'+anchor+'」');
  }
  return {index,pos};
}

// Distances are lower bounds in the original 3D coordinates. Never infer
// movement from a projection, a camera cut or a point missing between samples.
export function travelIntervals(frames=[]) {
  const legs=[];
  let previous=null;
  for(const frame of frames){
    const here=new Map(frame.points.map(p=>[p.name,p.xyz]));
    if(previous && frame.at>previous.at) for(const [point,v] of here){
      const u=previous.points.get(point);
      if(!u) continue;
      const distance=Math.hypot(v[0]-u[0],v[1]-u[1],v[2]-u[2]);
      if(distance>0) legs.push({point,from:previous.at,to:frame.at,
        meters:sec(distance),minSpeed:sec(distance/(frame.at-previous.at))});
    }
    previous={at:frame.at,points:here};
  }
  return legs;
}

function checkTravel(row,shot,at,until,flag){
  const point=row.sample_point;
  const frames=(shot.frame_checks??[]).filter(f=>sec(f.at)>=sec(at)&&sec(f.at)<=sec(until));
  if(frames.length<2 || sec(frames[0].at)!==sec(at) || sec(frames.at(-1).at)!==sec(until)){
    flag(row,point+' 的移動缺起訖端點取樣 '+at+'–'+until+'s');
  }
  if(frames.some(f=>!f.points.some(p=>p.name===point))){
    flag(row,point+' 在移動窗內缺同名取樣點');
  }
  const legs=travelIntervals(frames).filter(l=>l.point===point);
  row.sampledMeters=sec(legs.reduce((sum,l)=>sum+l.meters,0));
  row.peakMinSpeed=legs.reduce((v,l)=>Math.max(v,l.minSpeed),0);
  if(row.sampledMeters>row.distance+frames.length*1e-6)
    flag(row,point+' 取樣折線至少 '+row.sampledMeters+'m，超出所填路程 '+row.distance+'m');
  for(const leg of legs) if(leg.minSpeed>row.speed+1e-6)
    flag(row,point+' 在鏡內 '+leg.from+'–'+leg.to+'s 至少 '+leg.minSpeed+'m/s，超出 '+row.speed+'m/s');
}

export function filmReview(input, shots, plan, {partial=false, storyTimes, documents=[], issue, cueContext, visibility}) {
  if (input === undefined) return;
  if (!plan.directorSupervision || !Array.isArray(input) || !input.length)
    throw new Error('film_review 需搭配 director_supervision 和非空事件陣列');
  const ds = plan.directorSupervision;
  const tasks = new Map(plan.tasks.map(t=>[t.id,t]));
  const memberGroup = new Map((plan.merges||[]).flatMap(g=>g.shots.map(s=>[s.id,g.video])));
  const mergedByVideo = new Map(plan.shots.filter(s=>s.video && memberGroup.has(s.id)).map(s=>[s.video,memberGroup.get(s.id)]));
  // Add the local offset before rounding, not to an already rounded paper time.
  let clock=0;
  const index = new Map(shots.map((s,i)=>{
    const start=clock;
    clock+=Number(s.duration);
    return [s.id,{i,start,end:clock,s}];
  }));
  const entries = new Map();
  const locks = new Map();
  const rows = [];
  const common=digest([documents,plan.models,plan.aspect,ds.blueprint,ds.arcs]);
  const flag = (row, message) => {
    if (!row.problems.includes(message)) row.problems.push(message);
  };
  const requireRule = (ok, id, reason) => {
    if (!ok) throw new Error('film_review '+id+' · '+reason);
  };
  for (const [i,raw] of input.entries()) {
    requireRule(object(raw) && Object.keys(raw).every(k=>fields.includes(k)?word(raw[k]):numbers.includes(k)&&Number.isFinite(raw[k])) &&
      ['id','shot','track','cue','purpose'].every(k=>word(raw[k])) && tracks.includes(raw.track),i,'請核對欄名、軌道、文字與秒數');
    const {id,shot,end_shot=shot,at=0} = raw;
    requireRule(!entries.has(id) && id.trim()===id,id,'事件 ID 重複或含邊界空白');
    entries.set(id,null);
    requireRule((!raw.result || statuses.includes(raw.result)) && (!owns(raw,'level') || Number.isInteger(raw.level) && raw.level>=1 && raw.level<=5)
      && (!raw.basis || /^[0-9a-f]{64}$/.test(raw.basis)),id,'結果、驗證級別或指紋無效');
    requireRule(!['verified','na'].includes(raw.result) || raw.proof && raw.basis && (raw.level || raw.result==='na'),id,'已驗證需級別、依據與本版指紋，不適用需原因與指紋');
    requireRule(!!raw.alternate===!!raw.cost && !!raw.from===!!raw.to && (!raw.from || raw.subject),id,'備選和代價需成對，起訖狀態需主體');
    requireRule((!owns(raw,'distance') && !owns(raw,'speed') || positive(raw.distance) && positive(raw.speed)) &&
      (!owns(raw,'minimum') || positive(raw.minimum)),id,'路程與速度須成對，時間下限、路程及速度須為正');
    requireRule(!raw.sample_point || (raw.track==='movement' && raw.speed && shot===end_shot),id,
      'sample_point 僅核對同鏡 movement，需路程及速度上限');
    const first=index.get(shot), last=index.get(end_shot);
    if (partial && (!first || !last)) continue;
    requireRule(first && last && last.i>=first.i,id,'找不到鏡頭或鏡序倒置');
    const a=first.i, b=last.i, duration=Number(shots[b].duration);
    const until=raw.until===undefined || sec(raw.until)===sec(duration) ? duration : raw.until;
    const begin=first.start+at, finish=last.start+until;
    const start=sec(begin), end=sec(finish), elapsed=finish-begin;
    requireRule(at>=0 && sec(at)<sec(shots[a].duration) && positive(until) && until<=duration && end>start,id,'事件超出成片鏡長或沒有可用時間');
    const {proof,basis,result,level,...decision}=raw;
    const row={...raw,start,end,seconds:sec(elapsed),sound:audio.includes(raw.track),problems:[]};
    if (raw.story_id && !partial) {
      row.at=decision.at=sec(at);
      row.until=decision.until=sec(until);
    }
    const span = shots.slice(a,b+1);
    const ids = new Set(span.map(s=>s.id));
    const linked = trace(plan,ids,tasks,mergedByVideo);
    if (raw.post_anchor) {
      requireRule(a===b,id,'post_anchor 需單鏡事件，跨切請分別核對兩側');
      const post=postText(plan.shots[a],plan.languages[0]);
      if (!word(post) || !hasAnchor(post,raw.post_anchor)) flag(row,'後製交付缺原文「'+raw.post_anchor+'」');
      linked.post=post;
    }
    const videos = [...span.map((s,j)=>plan.shots[a+j].video),...linked.groups.map(g=>g.video)];
    row.videos = videos.filter(Boolean);
    if (raw.cue_after || raw.anchor) {
      const prompts = row.videos.flatMap(v => deliveryTexts(plan,tasks.get(v),v,plan.languages[0],
        linked.groups.find(g=>g.video===v),ids));
      if (raw.cue_after) locks.set(id,lockCue(row,cueContext?.(shots[a]),prompts,requireRule));
      else {
        const missing = prompts.filter(x=>x.invalid || !hasAnchor(x.body,raw.anchor))
          .map(x=>x.label+(x.invalid?' '+x.invalid:''));
        if (missing.length || !prompts.length) flag(row,'送件詞缺原文「'+raw.anchor+'」 '+missing.join('、'));
      }
    }
    if (raw.take) {
      const event=shots[a].take_review?.events.find(e=>e.id===raw.take);
      if (!event || sec(event.at)<sec(at) || sec(event.at)>=sec(a===b?until:shots[a].duration)) flag(row,'起鏡缺對應的樣片驗收事件或秒數不符');
      else row.event=event;
    }
    const obscured=raw.obscured??0;
    requireRule(obscured>=0 && sec(obscured)<=row.seconds && (!obscured || raw.mask),id,'遮擋秒數須有 mask 且在事件內');
    if (obscured) row.visibleSeconds=sec(Math.max(0,elapsed-obscured));
    if (obscured && (!raw.minimum || row.visibleSeconds<sec(raw.minimum)))
      flag(row,'扣除遮擋後可辨 '+row.visibleSeconds+'s，請核對最短辨認時間');
    // A beat can outlast a cut. A duration declared on the timeline is an
    // upper bound, not proof that the named action stayed visible.
    if (visibility && a<b && row.minimum && row.subject && ['performance','movement','read'].includes(row.track)) {
      const unavailable=[];
      let lost=0;
      for (const s of span) {
        const reason=visibility(s,row);
        if (!reason) continue;
        const t=index.get(s.id).start, seconds=sec(Math.min(finish,t+Number(s.duration))-Math.max(begin,t));
        if (seconds<=0) continue;
        unavailable.push(s.id+' '+reason+' '+seconds+'s');
        lost+=seconds;
      }
      // A declared occlusion may be the same interval; never subtract it twice.
      if (lost) {
        const upper=sec(Math.max(0,elapsed-Math.max(lost,obscured)));
        row.visibleSeconds=upper;
        if (upper<sec(row.minimum)) flag(row,unavailable.join('、')+'。跨切可見至多 '+upper+'s，低於 '+row.minimum+'s，請重排或拆開聲畫依據');
      }
    }
    if(raw.sample_point && !(partial && raw.story_id)) checkTravel(row,shots[a],at,until,flag);
    const needed=Math.max(raw.minimum||0,raw.speed?raw.distance/raw.speed:0);
    if (needed>row.seconds+1e-6) flag(row,'至少需 '+sec(needed)+'s，僅有 '+row.seconds+'s');
    // Resolve omitted story offsets ONLY for comparing an earlier full-cut basis.
    // Keep the local timing, conflicts and review state of the draft untouched.
    let evidenceStart=start,evidenceEnd=end;
    if (partial && raw.story_id) {
      const window=storyWindow(storyTimes?.get(raw.story_id),first,last);
      if (window) {
        const localAt=raw.at??window.at, localUntil=raw.until??window.until;
        decision.at=sec(localAt);
        decision.until=sec(localUntil);
        evidenceStart=sec(first.start+localAt);
        evidenceEnd=sec(last.start+localUntil);
      } else row.basisDeferred=true;
    }
    const upstream = [common,
      ...[ds.beats,ds.choices,ds.paper].map(list=>list.filter(x=>ids.has(x.shot))),
      plan.actionDirection?.styles,plan.actionDirection?.rounds.filter(r=>r.shots.some(s=>ids.has(s.id))),
      plan.sceneDirection?.filter(s=>s.shots.some(link=>ids.has(link.id))),span,linked,decision,evidenceStart,evidenceEnd];
    row.fingerprint=digest(upstream);
    entries.set(id,row);
    rows.push(row);
  }

  // A draft may have no absolute origin. At a common cut, compare two linked
  // events on their shared story clock. Never replace explicit local bounds.
  const storyOf = row => partial ? storyTimes?.get(row.story_id) : undefined;
  // A story event has a known length even when this excerpt has no absolute
  // origin. Use that length as a bound, not the shot edge as a fabricated cue.
  // null means the two local ranges still allow both orders.
  const endsAfterStart = (a,b) => {
    if (a.end<=b.start) return false;
    if ((a.end_shot??a.shot)!==b.shot || (a.until!==undefined && b.at!==undefined)) return true;
    const before=storyOf(a), after=storyOf(b);
    if (before && after) return sec(before.until)>sec(after.at);
    const minEnd=before && a.until===undefined ? sec(a.start+(before.until-before.at)) : a.end;
    const maxStart=after && b.at===undefined ? sec(b.end-(after.until-after.at)) : b.start;
    if (minEnd>maxStart) return true;
    if (before && a.until===undefined && a.at===undefined ||
        after && b.at===undefined && b.until===undefined) return null;
    return false;
  };
  rows.sort((a,b)=>a.start-b.start || a.end-b.end || (storyOf(a)?.at??0)-(storyOf(b)?.at??0));
  const states=new Map();
  for (const [i,r] of rows.entries()) {
    if (r.after) {
      const prev=entries.get(r.after);
      requireRule(entries.has(r.after) && prev!==r,r.id,'前置事件不存在或引用自己');
      const first=locks.get(r.after), second=locks.get(r.id);
      const late=!prev || endsAfterStart(prev,r);
      if (late===null) r.orderDeferred=true;
      if (prev && (first || second)) {
        requireRule(!late,r.id,'卡字時序衝突，前置 '+r.after+' 尚未完成');
        if (first && second && prev.shot===r.shot)
          requireRule(first.index<second.index || first.index===second.index && first.pos<second.pos,
            r.id,'line.cues 動作須排在 '+r.after+' 之後');
      }
      if (late) flag(r,'前置 '+r.after+' 未完成，請調整先後或明示同步');
    }
    if (r.from) {
      const last=states.get(r.subject);
      if (last && last.to!==r.from) flag(r,r.subject+' 與 '+last.id+' 的末態「'+last.to+'」不連續');
      states.set(r.subject,r);
    }
    for (let j=0;j<i;j++) {
      const prev=rows[j];
      if (!endsAfterStart(prev,r) || !endsAfterStart(r,prev)) continue;
      if (r.sound && prev.sound && r.cue===prev.cue && r.track===prev.track)
        flag(r,'與 '+prev.id+' 同聲重疊，核對重播或聲橋');
      if (r.track==='read' && prev.track==='read' && prev.cue!==r.cue)
        flag(r,'與 '+prev.id+' 同時揭示，確認先看哪裡');
      if ((prev.track==='read' && r.mask) || (r.track==='read' && prev.mask))
        flag(r,'與 '+prev.id+' 有遮擋風險，核對可辨時長');
      if (r.subject && r.subject===prev.subject && r.track==='movement' && prev.track==='movement')
        flag(r,'與 '+prev.id+' 的主體移動重疊');
    }
  }
  const seen=new Set();
  function bind(row,path=new Set()) {
    if (seen.has(row)) return;
    requireRule(!path.has(row),row.id,'先後條件形成循環');
    path.add(row);
    const prev=entries.get(row.after);
    if (prev) {
      bind(prev,path);
      row.fingerprint=digest([row.fingerprint,prev.fingerprint]);
    }
    if (partial && row.after && (!prev || prev.basisDeferred)) row.basisDeferred=true;
    seen.add(row);
    row.stale=row.basis && row.basisDeferred ? null : !!row.basis && row.basis!==row.fingerprint;
    row.status=row.problems.length || row.result==='conflict'?'conflict':row.stale || partial?'review':row.result || 'review';
    if (row.stale) row.problems.push(partial?'分批指紋不同，請在整集區分局部時鐘與內容差異':'來源已改，舊判讀待複核');
    for (const problem of row.problems) issue(row.shot,row.id+' · '+problem);
  }
  for (const r of rows) bind(r);
  return {rows};
}

export function filmMarkdown(review,lang='zh') {
  const en=lang==='en';
  const clean=s=>String(s).replace(/[\r\n]+/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/([\\|*_~\x60\[\]])/g,'\\$1');
  const out=[en?'## Film review · editorial evidence':'## 影片複核 · 時間與依據'];
  const names=en?statuses:['已驗證','待人工複核','待試製','衝突','不適用'];
  for (const r of review.rows) {
    const range=r.shot+(r.end_shot?' → '+r.end_shot:'');
    const level=r.level?'L'+r.level+(en?'':' '+levels[r.level-1]):'';
    out.push('',clean('### '+r.id+' · '+range+' · '+r.start+'–'+r.end+'s · '+r.track+' · '+names[statuses.indexOf(r.status)]),
      ...[r.cue+' ／ '+r.purpose,r.source,r.from && r.subject+' · '+r.from+' → '+r.to,
        r.sample_point && (r.sampledMeters===undefined?(en?'Recheck full edit ':'整集核對 ')+r.sample_point:
          r.sample_point+(en?' · sampled path ≥ ':' · 取樣路程 ≥ ')+r.sampledMeters+'m'+
          (en?' · peak speed ≥ ':' · 峰值速度 ≥ ')+r.peakMinSpeed+'m/s'),
        r.after && (en?'After ':'接續 ')+r.after,r.mask,r.alternate && r.alternate+' ／ '+r.cost,r.check,
        r.story_id, r.visibleSeconds!=null && (en?'Visible ':'可辨 ')+r.visibleSeconds+'s',
        r.cue_after ? (en?'Cue after ':'卡字 ')+r.cue_after+' → '+r.anchor : r.anchor,
        r.post_anchor && (en?'Post · ':'後製 · ')+r.post_anchor,
        r.take,r.audience,...r.problems,r.basisDeferred && (en?'Compare against the full cut':'指紋待整集核對'),
        r.proof && [r.stale||r.basisDeferred?(en?'Previous':'舊記錄'):'',level,r.proof].filter(Boolean).join(' · '),
        r.fingerprint].filter(Boolean).map(t=>'- '+clean(t)));
  }
  return out.join('\n');
}
