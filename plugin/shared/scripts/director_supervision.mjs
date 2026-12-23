// Per-episode editorial projection. Nothing here is interpolated into a generation task.
import {createHash} from 'node:crypto';
import {deliveryTexts} from './editorial_review.mjs';

const headings = {
  steady: ['持續強度的理由','Sustained intensity'], theme: ['核心主题','Theme'], experience: ['观众体验','Experience'], pov: ['视点','POV'],
  question: ['戏剧问题','Dramatic question'], turn: ['转折与代价','Turn and cost'],
  memory: ['视觉记忆','Visual motif'], signature: ['声音记忆','Sound motif'],
  climax: ['高潮','Climax'], ending: ['余韵','Afterimage'], priority: ['保留次序','Priorities'],
  world: ['环境叙事','Environment'], camera: ['摄影演变','Camera strategy'],
  color: ['光色与视效','Light and effects'], score: ['声音与音乐','Sound and score'],
  rhythm: ['剪辑策略','Editing'], motion: ['动作变化','Movement'],
};
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const keys = x => Object.keys(x).filter(k => !k.startsWith('_'));
const clean = x => Object.fromEntries(keys(x).map(k => [k,typeof x[k] === 'string' ? x[k].trim() : x[k]]));
const sec = n => Math.round(n * 1e6) / 1e6;
const sections = {
  arcs: ['character from to turn', 'style residue'],
  beats: ['shot focus purpose', 'known reveal hidden expect guide sound fx risk fallback anchor'],
  choices: ['shot conflict decision reason cost check', ''],
  reviews: ['role shot issue fix status evidence', 'proof'],
  screen: ['shot', 'picture sound reviewed'],
};

// Hash the source separately so the projection need not carry private source notes.
export const editorialDigest = value => createHash('sha256').update(JSON.stringify(value, (_,v) =>
  object(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v)).digest('hex');

// Film review may follow a whole merged task. Screen excerpts use only their own
// delivery and dependencies, so an edit to a neighboring shot does not sign or stale this one.
export function taskClosure(roots,tasks,mergedByVideo) {
  const touched=new Set();
  const visit=id=>{
    if (!tasks.has(id) || touched.has(id)) return;
    touched.add(id);
    const task=tasks.get(id);
    if (mergedByVideo) visit(mergedByVideo.get(id));
    for (const refs of [task.inputs,task.optionalReferences,task.context])
      for (const ref of refs||[]) visit(ref.taskId);
    visit(task.priorGate);
  };
  for (const id of roots) visit(id);
  return touched;
}

// Full group inputs are ordered. The use of a reference may belong to just one
// member. Preserve unscoped text and omit only a named neighbour's instruction.
function mergeEvidence(plan,task,group,shot) {
  const ids=new Set(group.shots.map(s=>s.id));
  const template=plan.referenceTemplates?.[group.video];
  const local=line=>{
    const name=/^\s+(\S+) · /u.exec(line)?.[1];
    return !ids.has(name) || name===shot;
  };
  const field=value=>{
    if(typeof value!=='string')return value;
    let keep=true;
    return value.split(/(?<=[，,])(?=\s*[^，,\s]+\s)/u).filter(part=>{
      const name=/^\s*([^\s，,]+)\s/u.exec(part)?.[1];
      if(ids.has(name))keep=name===shot;
      return keep;
    }).join('');
  };
  const scope=map=>object(map)?Object.fromEntries(Object.entries(map).map(([k,v])=>[k,field(v)])):field(map);
  const attachment=r=>object(r)?{...r,use:scope(r.use),ignore:scope(r.ignore)}:r;
  const attachments=items=>Array.isArray(items)?items.map(attachment):items;
  const languages=[...new Set([...(plan.languages||[]),...Object.keys(task?.prompts||{}),
    ...Object.keys(task?.referenceTemplates||{}),...Object.keys(template?.prompts||{})])];
  const passages=languages.map(lang=>[lang,...deliveryTexts(plan,task,group.video,lang,group,new Set([shot]),true)
    .map(x=>[x.label,x.invalid,x.intro?.split(/\r?\n/u).filter(local).join('\n'),x.body])]);
  return [passages,attachments(task?.inputs),attachments(task?.optionalReferences),task?.context,
    attachments(template?.inputs),task?.negativePrompts,task?.aspect,task?.videoTool,task?.audioPlan,task?.nativeAudio];
}

export function screenDependencies(plan={}) {
  const tasks=new Map((plan.tasks||[]).map(t=>[t.id,t]));
  const clips=new Map((plan.shots||[]).map(s=>[s.id,s]));
  const groups=new Map((plan.merges||[]).flatMap(g=>g.shots.map(s=>[s.id,g])));
  const digests=new Map();
  return shot=>{
    const clip=clips.get(shot), group=groups.get(shot);
    const roots=[clip?.video,clip?.firstFrame,clip?.tailFrame];
    const inputs=[...taskClosure(roots,tasks)].map(id=>{
      if (!digests.has(id)) digests.set(id,editorialDigest([tasks.get(id),plan.referenceTemplates?.[id]]));
      return [id,digests.get(id)];
    });
    const bodies=group && mergeEvidence(plan,tasks.get(group.video),group,shot);
    return editorialDigest([group?'screen-merged-v3':'screen-v2',roots,inputs,bodies,plan.languages,plan.aspect]);
  };
}

export function screenFingerprint({shot,start,end,picture,sound,opening,closing,beats,screen}) {
  return editorialDigest([shot,start,end,picture,sound,opening,closing,beats,screen.source,screen.dependencies,screen.evidence,screen.explicit]);
}

// Prompts for the editor, never a claim that the remaining text is clean.
function screenFlags(picture,sound) {
  const flags=[];
  if(/聽|听|聲|声|說完|说完|「.+」|“.+”|\b(?:heard|hears?|says?|said)\b/i.test(picture))
    flags.push('畫面含聽覺或引文，核對是否確有畫內文字');
  if(/明天|昨天|年前|回憶|回忆|知道|明白|意識到|意识到|聽出|听出|\b(?:tomorrow|ago|realizes?)\b/i.test(picture))
    flags.push('畫面含時間、背景或心理推論，核對可見依據');
  if(/回憶段|回忆段|回到現在|回到现在|這一鏡|这一镜|旁白[:：]|\bflashback\b/i.test(sound))
    flags.push('聲音含段落或製作標記，核對實際可聽內容');
  return flags;
}

// The source contains only local offsets. Derive cut and merge clocks from the same edit.
export function directorSupervision(input, shots, {groups = [], partial = false, value, audio, err, hint, plan, setupEvidence}) {
  if (input === undefined) return;
  const root = 'director_supervision';
  const required = ['version','blueprint','beats','audience','verdict',...Object.keys(sections)];
  if (!object(input) || keys(input).some(k=>!required.includes(k)) || !text(input.version) ||
      !object(input.blueprint) || !text(input.blueprint.theme) || !text(input.blueprint.priority) ||
      keys(input.blueprint).some(k=>!Object.hasOwnProperty.call(headings,k) || !text(input.blueprint[k])) ||
      !Array.isArray(input.beats) || !input.beats.length ||
      ['audience','verdict'].some(k=>k in input && !text(input[k]))) {
    err(root,'請填 version、blueprint.theme、blueprint.priority 與非空 beats。核對欄名和非空文字');
    return;
  }
  const blueprint = Object.entries(headings).filter(([key])=>key in input.blueprint)
    .map(([key,[label,en]])=>({key,label,en,text:input.blueprint[key].trim()}));
  const grouped = new Map();
  for (const g of groups) for (const s of g.segments) grouped.set(s.id,{id:g.id,offset:s.start});
  let time=0;
  const byShot = new Map(shots.map(s=>{
    const start=sec(time);
    time+=Number(s.duration);
    return [s.id,{source:s,start,end:sec(time),group:grouped.get(s.id)}];
  }));
  const result = {version:input.version.trim(),blueprint,arcs:[],beats:[],choices:[],reviews:[],notes:[]};
  for (const k of ['audience','verdict']) if (input[k]) result[k]=input[k].trim();
  const screens = new Map();
  let invalid=false;
  function reject(where,reason) {
    invalid=true;
    err(root+'.'+where,reason);
  }
  const indexed = new Map();
  for (const [name,[must,may]] of Object.entries(sections)) {
    if (!(name in input)) continue;
    if (!Array.isArray(input[name])) {
      reject(name,'請填陣列');
      continue;
    }
    const fields=(must+' '+may).trim().split(' ');
    const extras=name==='beats'?['at','levels','emotion']:[];
    for(const [i,source] of input[name].entries()) {
      const pos=name+'['+i+']';
      if(!object(source) || keys(source).some(k=>![...fields,...extras].includes(k)) ||
          must.split(' ').some(k=>!text(source[k])) || fields.some(k=>k in source && !text(source[k]))) {
        reject(pos,'請核對欄名及非空文字，必填 '+must);
        continue;
      }
      const row=clean(source);
      if(name==='arcs'){
        result.arcs.push(row);
        continue;
      }
      const entry=byShot.get(row.shot);
      if(!entry && !partial) reject(pos,'找不到鏡頭 '+row.shot);
      if(name==='screen'){
        if(!(row.picture||row.sound) || screens.has(row.shot)) reject(pos,'每鏡只覆寫一次觀眾可見或可聽的內容');
        if(row.reviewed && (!row.picture || !row.sound || !/^[a-f0-9]{64}$/.test(row.reviewed)))
          reject(pos,'審閱須明填 picture、sound，並在 reviewed 填入核對後的完整指紋');
        screens.set(row.shot,row);
        continue;
      }
      if(name==='reviews' && (!['open','resolved','accepted'].includes(row.status) ||
          !['text','media'].includes(row.evidence) || (row.evidence==='media' && !row.proof))) {
        reject(pos,'status 用 open／resolved／accepted，evidence 用 text／media，實片判斷須附 proof 定位依據');
        continue;
      }
      if(name!=='beats'){
        if(entry) result[name].push(row);
        continue;
      }
      const at='at' in row?row.at:0;
      if(row.emotion!=null && (!Number.isInteger(row.emotion)||row.emotion<1||row.emotion>5)){
        reject(pos,'emotion 須為 1–5 整數或 null');
        continue;
      }
      const levels='levels' in row?row.levels:[null,null,null,null];
      if(!Array.isArray(levels) || levels.length!==4 || levels.some(n=>n!==null && (!Number.isInteger(n)||n<1||n>5))) {
        reject(pos,'levels 按張力、動作、資訊、聲畫填四項 1–5 整數或 null');
        continue;
      }
      if(Boolean(row.risk)!==Boolean(row.fallback)) reject(pos,'risk 和 fallback 需一起填寫');
      if(!Number.isFinite(at) || at<0 || at!==sec(at) || (entry && at>=entry.source.duration)) {
        reject(pos,'at 須是鏡內秒，含起點不含終點，最多六位小數');
        continue;
      }
      if(!entry) continue;
      if(row.anchor && !(entry.source.video_beats||[]).some(b=>b.at===at && value(b.text).includes(row.anchor)))
        reject(pos,'anchor 與指定鏡內秒的 video_beats 不符，請重查動作與聲音');
      const beat={...row,at,levels,start:sec(entry.start+at),end:entry.end};
      if(entry.group) Object.assign(beat,{group:entry.group.id,groupAt:sec(entry.group.offset+at)});
      if(!indexed.has(row.shot)) indexed.set(row.shot,[]);
      indexed.get(row.shot).push(beat);
    }
  }
  // Sparse direction is intentional. Never extend a rating through an unannotated shot.
  for(const list of indexed.values()){
    list.sort((a,b)=>a.at-b.at);
    for(let i=1;i<list.length;i++){
      if(list[i-1].at===list[i].at) reject('beats',list[i].shot+' 同一時點請合併為一個主要焦點');
      list[i-1].end=list[i].start;
    }
    result.beats.push(...list);
  }
  if(invalid) return;
  result.beats.sort((a,b)=>a.start-b.start);
  const note=(where,msg)=>{
    result.notes.push(where+' · '+msg);
    hint(where,msg);
  };
  const rated=result.beats.filter(b=>b.levels.some(v=>v!==null));
  if (rated.length>=3 && rated.every(b=>String(b.levels)===String(rated[0].levels)) &&
      !input.blueprint.steady?.trim().match(/^(?!(?:待定|待補|待补|todo|tbd)$).+/i))
    note(rated[0].shot,'多拍四項強度完全相同，逐拍複看；刻意保持可在 blueprint.steady 說明');
  for(const b of result.beats){
    const [tension,motion,info,av]=b.levels;
    if ([b.focus,b.purpose,b.guide].some(v=>v && /^(待定|待補|待补|同上|todo|tbd)$/i.test(v)))
      note(b.shot,'焦點、用途或引導仍是佔位字，補一個可觀察的改變');
    if(info>=4 && (motion>=4 || av>=4)) note(b.shot+' '+b.at+'s','信息与动作或声画同时密集，确认能先看清「'+b.focus+'」');
    if(b.reveal && !b.guide && b.end-b.start<1) note(b.shot,'短拍揭示新信息，检查视线、声音提示和停留时间');
    if(tension>=4 && b.risk) note(b.shot,'高张力段优先检验备选拍法能否保住「'+b.purpose+'」');
  }
  for(const r of result.reviews) if(r.status==='open') note(r.shot,r.role+' 待处理 · '+r.issue);
  const dependencies=screenDependencies(plan);
  result.paper = shots.map(s=>{
    const {start,end}=byShot.get(s.id);
    const view=screens.get(s.id);
    // Keep the audience track separate from the detailed continuity read.
    const evidence={action:value(s.action),motion:value(s.motion),props:value(s.props),
      sound:[audio(s),value(s.line?.text),value(s.music)].filter(Boolean).join(' / ')};
    const picture=view?.picture || evidence.action || evidence.motion || value(s.frame);
    const sound=view?.sound || evidence.sound;
    const beats=(s.video_beats||[]).map(b=>({...(b.at===undefined?{}:{time:sec(start+b.at)}),text:value(b.text)}));
    const screen={source:editorialDigest([s,setupEvidence?.(s)]),dependencies:dependencies(s.id),
      evidence,explicit:Boolean(view?.picture && view.sound),
      flags:screenFlags(picture,sound)};
    const row={shot:s.id,start,end,picture,sound,opening:value(s.frame),beats,closing:value(s.end),screen};
    screen.fingerprint=screenFingerprint(row);
    screen.status=!view?.reviewed ? 'draft' : view.reviewed===screen.fingerprint ? 'reviewed' : 'stale';
    if(view?.reviewed) screen.reviewed=view.reviewed;
    if(!partial && screen.status==='stale') note(s.id,'聲畫來源、時碼或摘錄已變動，請重查畫面與聲音後再送初讀');
    return row;
  });
  if(partial) {
    result.partial=true;
    const pending=result.paper.filter(p=>p.screen.status==='stale').map(p=>p.shot);
    if(pending.length) note(root,'分批聲畫指紋不同，局部時鐘或內容差異待整集核對，未核對前不得送初讀。涉及 '+pending.join('、'));
  }
  return result;
}

// Private editorial prose stays in editorial sections, outside every copyable model prompt.
// Group decisions by evidence. A screen digest or a clean build never signs off a film.
export function creativeReview(d, review, direction) {
  const items=[];
  const add=(state,shot,title,detail)=>items.push({state,shot,title,detail});
  for(const r of review?.rows??[]) {
    if(r.status==='na') continue;
    const state=r.status==='conflict'?'conflict':r.status==='verified'?'verified':'pending';
    add(state,r.shot,r.id+' · '+r.cue,r.problems.join(' / ')||
      (state==='verified'?'L'+r.level+' · '+r.proof:r.check||r.purpose));
  }
  for(const r of d.reviews) {
    const kept=r.status==='accepted' && r.proof;
    if(r.status!=='resolved') add(kept?'kept':r.status==='open'?'risk':'pending',
      r.shot,r.role+' · '+r.issue,kept?r.proof:r.fix);
  }
  for(const c of direction?.comparisons??[]) add('pending',c.to,c.from+' → '+c.to,c.reason);
  for(const beat of d.beats) {
    if(beat.risk) add('risk',beat.shot,beat.risk,beat.fallback);
    if(beat.levels.every(n=>n==null) && beat.emotion==null)
      add('unrated',beat.shot,beat.focus,'此拍未評分');
  }
  for(const n of d.notes){
    if(n.includes('待处理 · '))continue;
    const shot=d.paper.find(r=>n.startsWith(r.shot+' '));
    if(shot)add('pending',shot.shot,'導演核對',n);
  }
  for(const cut of d.paper) {
    if(cut.screen.status!=='reviewed') add(cut.screen.status==='stale'?'pending':'unrated',
      cut.shot,'文字聲畫',cut.screen.status==='stale'?'本版已變更':'尚未核對');
  }
  if(!review?.rows?.length && d.paper.length) add('unrated',d.paper[0].shot,'事件驗證','未提供 film_review');
  return items;
}

export function directorMarkdown(d,language='zh') {
  const en=language==='en';
  const label=(zh,english)=>en?english:zh;
  const safe=x=>String(x).replace(/[\r\n]+/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;')
    .replaceAll('>','&gt;').replace(/([\\|*_~\x60\[\]])/g,'\\$1');
  const line=(...values)=>values.filter(v=>v!==undefined && v!=='').map(safe).join(' · ');
  const lines=['## '+label('導演總覽','Director overview')+' · '+safe(d.version),''];
  for(const b of d.blueprint) lines.push('- '+line(en?b.en:b.label,b.text));
  for(const a of d.arcs) lines.push('- '+line(a.character,a.from+' → '+a.turn+' → '+a.to,a.style,a.residue));
  lines.push('',label('成片秒／鏡內秒／合併段秒。四項依次是張力、動作、資訊、聲畫。空項未評估。',
    'Cut / shot / group seconds. Tension, motion, information and audiovisual intensity. Gaps are unrated.'),'');
  const fields={
    known:label('已知','Known'), hidden:label('暫藏','Withhold'), reveal:label('揭示','Reveal'),
    expect:label('期待','Expectation'),guide:label('引導','Cue'), sound:label('聲音','Sound'),
    fx:label('視效','VFX'),risk:label('風險','Risk'), fallback:label('備案','Fallback'),
  };
  for(const b of d.beats){
    lines.push('- '+line(b.start+'–'+b.end+'s',b.shot+' +'+b.at+'s',b.group && b.group+' +'+b.groupAt+'s',
      b.levels.map(v=>v??'–').join('/'),b.emotion && label('情緒 ','Emotion ')+b.emotion,b.focus,b.purpose));
    for(const [key,title] of Object.entries(fields)) if(b[key]) lines.push('  - '+line(title,b[key]));
  }
  for(const c of d.choices) lines.push('- '+line(label('取捨','Decision'),c.shot,c.conflict,c.decision,c.reason,c.cost,c.check));
  for(const p of d.people||[]) {
    lines.push('- '+line(p.id,p.shot,p.start+'–'+p.end+'s',p.actor,p.goal+' → '+p.outcome,p.cue,p.emotion,p.position,p.state));
    const m=p.motive;
    if(!m) continue;
    for(const b of m.beliefs) lines.push('  - '+line(b.shot,b.event,b.key,b.observed,
      b.why?'→ '+b.belief+' ('+b.why+')':'',b.unseen?label('未見變化 ','Unseen ')+b.unseen:''));
    lines.push('  - '+line(label('放棄 ','Forgone ')+m.alternative,m.reason,label('代價 ','Cost ')+m.cost,label('預期 ','Expected ')+m.expect,
      m.result?label('結果 ','Outcome ')+m.resultShot+' '+m.result:label('未決 ','Open ')+m.open));
  }
  if(d.quality?.length){
    const states=en?{}:{conflict:'衝突',risk:'高風險',pending:'待驗證',verified:'已驗證',unrated:'未評估',kept:'創作保留'};
    lines.push('',label('創作複核（按證據範圍）','Creative checks by scope'));
    for(const x of d.quality)lines.push('- '+line(states[x.state]||x.state,x.shot,x.title,x.detail));
  }
  if(d.audience) lines.push('',line(label('觀眾視角回饋','Audience perspective'),d.audience));
  for(const r of d.reviews) lines.push('- '+line(r.role,r.shot,r.status,r.evidence,r.proof,r.issue,r.fix));
  for(const n of d.notes) lines.push('- '+line(label('待核對','Check'),n));
  if(d.verdict) lines.push('',line(label('導演終審','Director review'),d.verdict));
  lines.push('',label('文字預演不代表實片驗收。導演意見不替代使用者簽核。','Paper edit only. Direction does not authorize production.'));
  return lines.join('\n');
}
