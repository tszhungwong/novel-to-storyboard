#!/usr/bin/env node
// Offline text projections only. Do not pass production manifests or notes to a blind reader.
import fs from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';
import {screenDependencies,screenFingerprint} from './director_supervision.mjs';

function projection(plan) {
  const paper=plan?.directorSupervision?.paper;
  if(!paper?.length || !Array.isArray(paper) || paper.length!==plan.shots?.length)
    throw new Error('需要含 director_supervision 的完整製作清單，請先重建');
  let cursor=0;
  for(const [i,s] of plan.shots.entries()){
    const row=paper[i], start=cursor;
    cursor+=Number(s.duration);
    if(row.shot!==s.id || row.start!==Math.round(start*1e6)/1e6 || row.end!==Math.round(cursor*1e6)/1e6 || !(row.end>row.start))
      throw new Error('鏡頭時間不符，請用同一版來源重建 '+s.id);
  }
  return paper;
}

function reviewed(row,dependencies) {
  const s=row.screen;
  return s?.status==='reviewed' && s.explicit===true && s.reviewed===s.fingerprint &&
    [row.picture,row.sound,s.source].every(v=>typeof v==='string' && v.trim()) &&
    s.dependencies===dependencies(row.shot) && s.fingerprint===screenFingerprint(row);
}

const readerViews=new Map([['reader','audience'],['reader-picture','picture'],['reader-sound','sound']]);

// Timed dialogue actions are locked in film review, not repeated as video beats.
// Keep the review windows separate from the screened paper and all three reader tracks.
function cueWindows(plan,row) {
  return (plan.filmReview?.rows??[]).filter(r=>r.shot===row.shot && r.cue_after && r.anchor)
    .map(r=>({id:r.id,start:r.start,end:r.end,after:r.cue_after,action:r.anchor,status:r.stale?'stale':r.status}))
    .sort((a,b)=>a.start-b.start);
}

export function reviewText(plan, view) {
  const paper=projection(plan);
  if(view==='screen-check'){
    if(paper.some(row=>!row.screen)) throw new Error('舊清單缺少聲畫依據，請用來源重建');
    const dependencies=screenDependencies(plan);
    const inAction=new Set((plan.actionDirection?.rounds??[]).flatMap(r=>r.shots.map(s=>s.id)));
    return JSON.stringify(paper.map((row,i)=>{
      const cues=cueWindows(plan,row);
      const prev=paper[i-1];
      // Cross-cut contact can disappear when an accurate action description
      // is shortened. Only editors may see this side-by-side evidence.
      const actionCut=prev&&(inAction.has(prev.shot)||inAction.has(row.shot))?{
        from:prev.shot,to:row.shot,before:prev.picture,after:row.picture,
        outgoing:prev.closing,incoming:row.opening,
        last:prev.beats?.at(-1),resume:row.beats?.slice(0,2)??[]
      }:null;
      const screen=row.screen.status==='reviewed' && !reviewed(row,dependencies)
        ? {...row.screen,status:'stale'} : row.screen;
      return {...row,screen,...(cues.length?{cueWindows:cues}:{}),...(actionCut?{actionCut}:{})};
    }),null,2);
  }
  if(readerViews.has(view)){
    const dependencies=screenDependencies(plan);
    if(plan.directorSupervision.partial || !paper.every(row=>reviewed(row,dependencies)))
      throw new Error('初讀需完整且逐鏡核對的聲畫。請用 screen-check 檢查草稿、過期或缺漏的摘錄，再重建');
    view=readerViews.get(view);
  }
  if(view==='feasibility'){
    const critical=plan.directorSupervision.beats.filter(b=>b.risk);
    const local=v=>typeof v==='string'?v:v?.[plan.languages?.[0]]??v?.zh??v?.en;
    const rows=(plan.tasks||[]).filter(t=>t.kind?.startsWith('video')).map(t=>{
      let n=0;
      const refs=t.inputs.map(r=>[r.role,r.role==='reference'?++n:null,r.taskId,local(r.use),local(r.ignore)].filter(Boolean).join(' '));
      return [[t.id,t.model||t.videoTool||plan.models?.video_tool,t.duration+'s'].filter(Boolean).join(' · '),...refs].join('\n');
    });
    return [plan.models?.video_tool,...(plan.merges||[]).map(g=>g.id+' · '+g.duration+'s / '+g.generatedDuration+'s'),
      ...critical.map(b=>[b.shot,b.start+'s',b.risk,b.fallback].join(' · ')),...rows].filter(Boolean).join('\n\n');
  }
  if(!['picture','sound','audience','continuous'].includes(view)) throw new Error('未知的預演方式');
  return paper.map(row=>{
    const time=row.start+'–'+row.end+'s';
    const lines=[view==='continuous' ? time+' '+row.shot : time];
    if(view==='continuous'){
      const events=row.beats.map(b=>({time:b.time,line:[b.time!=null?b.time+'s':'',b.text].join(' ').trim()}));
      for(const cue of cueWindows(plan,row)){
        const line=cue.start+'–'+cue.end+'s 卡字核對窗「'+cue.after+'」後 '+cue.action+(cue.status==='stale'?'（過期）':'');
        const next=events.findIndex(e=>e.time!=null && e.time>cue.start);
        events.splice(next===-1?events.length:next,0,{time:cue.start,line});
      }
      lines.push(row.opening,row.picture,...events.map(e=>e.line),row.closing,row.sound);
    }else{
      if(view!=='sound') lines.push(row.picture);
      if(view!=='picture') lines.push(row.sound);
    }
    return lines.filter(Boolean).join('\n');
  }).join('\n\n');
}

function coveredShots(plan,row) {
  if(!row) return [];
  const start=plan.shots.findIndex(s=>s.id===row.shot);
  const end=row.end_shot ? plan.shots.findIndex(s=>s.id===row.end_shot) : start;
  return plan.shots.slice(start,end+1).map(s=>s.id);
}

// Compare exported content, including downstream tasks that still use a changed source.
export function compareDirection(before, after){
  if(!before?.episode || before.episode!==after?.episode) throw new Error('請比較同一集的清單');
  const old=before.directorSupervision, next=after.directorSupervision;
  const a=projection(before), b=projection(after);
  const changed=(list1,list2,key)=>{
    const x=new Map(list1.map(t=>[t[key],t])), y=new Map(list2.map(t=>[t[key],t]));
    return [...new Set([...x.keys(),...y.keys()])].filter(id=>!same(x.get(id),y.get(id)));
  };
  const shots=new Set([...changed(a,b,'shot'),...changed(before.shots,after.shots,'id')]);
  const leftRows=before.filmReview?.rows||[], rightRows=after.filmReview?.rows||[];
  const filmReview=changed(leftRows,rightRows,'id');
  for(const [plan,rows] of [[before,leftRows],[after,rightRows]]){
    for(const row of rows) if(filmReview.includes(row.id))
      for(const shot of coveredShots(plan,row)) shots.add(shot);
  }
  const decisions=['blueprint','arcs','beats','choices','reviews','audience','verdict','version','people','storyHashes']
    .filter(k=>!same(old[k],next[k]));
  const global=['sceneDirection','actionDirection','assetUsage','models','languages','aspect','mode','assetAliases']
    .filter(k=>!same(before[k],after[k]));
  for(const k of ['beats','choices','reviews','people']){
    if(!decisions.includes(k)) continue;
    const byShot=(xs=[])=>xs.reduce((map,x)=>{
      if(!map.has(x.shot)) map.set(x.shot,[]);
      map.get(x.shot).push(x);
      return map;
    },new Map());
    const left=byShot(old[k]),right=byShot(next[k]);
    for(const id of new Set([...left.keys(),...right.keys()])) if(!same(left.get(id),right.get(id))) shots.add(id);
  }
  const merges=new Set(changed(before.merges||[],after.merges||[],'id'));
  const tasks=new Set(changed(before.tasks,after.tasks,'id'));
  for (const key of new Set([...Object.keys(before.referenceTemplates||{}),...Object.keys(after.referenceTemplates||{})]))
    if (!same(before.referenceTemplates?.[key],after.referenceTemplates?.[key])) tasks.add(key);
  const consumers=new Map();
  function connect(input,id){
    if(!input || !id) return;
    if(!consumers.has(input)) consumers.set(input,new Set());
    consumers.get(input).add(id);
  }
  for(const plan of [before,after]){
    const video=new Map(plan.shots.map(s=>[s.id,s.video]));
    for(const t of plan.tasks){
      for(const refs of [t.inputs,t.optionalReferences,t.context]) for(const r of refs||[]) connect(r.taskId,t.id);
      connect(t.priorGate,t.id);
    }
    for(const g of plan.merges||[]){
      if(merges.has(g.id)) tasks.add(g.video);
      for(const s of g.shots) connect(g.video,video.get(s.id));
    }
  }
  // Set iterators include newly added consumers and each task is visited once.
  for(const id of tasks) for(const t of consumers.get(id)||[]) tasks.add(t);
  for(const plan of [before,after]){
    for(const t of plan.tasks) if(tasks.has(t.id) && t.shotId) shots.add(t.shotId);
    for(const s of plan.shots) if(s.video && tasks.has(s.video)) shots.add(s.id);
    for(const g of plan.merges||[]){
      if(tasks.has(g.video)) for(const s of g.shots) shots.add(s.id);
      if(g.shots.some(s=>shots.has(s.id))) merges.add(g.id);
    }
  }
  const neighbors=new Set();
  for(const sheet of [a,b]) sheet.forEach((row,i)=>{
    if(shots.has(row.shot)) for(const adj of [sheet[i-1],sheet[i+1]]) if(adj && !shots.has(adj.shot)) neighbors.add(adj.shot);
  });
  const recheckFilmReview=rightRows.filter(row=>row.stale===true || row.status==='conflict' ||
    (!filmReview.includes(row.id) && coveredShots(after,row).some(id=>shots.has(id)))).map(row=>row.id);
  const dependencies=screenDependencies(after);
  const staleScreen=b.filter(row=>row.screen?.status==='stale' ||
    (row.screen?.status==='reviewed' && !reviewed(row,dependencies))).map(row=>row.shot);
  return {episode:after.episode,from:old.version,to:next.version,decisions,global,filmReview,recheckFilmReview,staleScreen,
    wholeEpisode:global.length>0 || decisions.some(k=>['blueprint','arcs'].includes(k)),
    shots:[...shots],neighbors:[...neighbors],merges:[...merges],tasks:[...tasks]};
}

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));

function trialCut(file) {
  const bytes=fs.readFileSync(file), plan=parse(bytes);
  const paper=projection(plan);
  const {version,storyHashes}=plan.directorSupervision;
  return {plan,paper,episode:plan.episode,languages:plan.languages,aspect:plan.aspect,story:storyHashes?.[0],
    duration:paper[paper.length-1].end,
    key:{code:randomBytes(8).toString('hex'),version,planSHA256:sha256(bytes)}};
}

// A row only locates the excerpt within its shot. Split on either cut, not on matching shot IDs.
function trialChanges(a,b) {
  const changes=[];
  for(let i=0,j=0;i<a.length;){
    const x=a[i],y=b[j],end=Math.min(x.end,y.end);
    if(x.picture!==y.picture || x.sound!==y.sound){
      const interval={start:Math.max(x.start,y.start),end,shots:{A:x.shot,B:y.shot}};
      for(const track of ['picture','sound']){
        if(x[track]!==y[track]) interval[track]={A:x[track],B:y[track]};
      }
      changes.push(interval);
    }
    if(x.end===end) i++;
    if(y.end===end) j++;
  }
  return changes;
}

function savePrivate(file,record) {
  const text=JSON.stringify(record,null,2)+'\n';
  fs.writeFileSync(file,text,{flag:'wx',mode:0o600});
  console.error('內部留存 SHA-256：'+sha256(text));
}

function trial(first,second,dir) {
  const a=trialCut(first),b=trialCut(second);
  if(!a.episode || a.episode!==b.episode || a.duration!==b.duration ||
      !same(a.languages,b.languages) || !same(a.aspect,b.aspect) || a.story!==b.story)
    throw new Error('試剪需同一集、等長、同語言與畫幅，已連結的故事原文須相同');
  for (const cut of [a,b]) {
    cut.reader=reviewText(cut.plan,'reader')+'\n';
    cut.key.readerSHA256=sha256(cut.reader);
  }
  const changes=trialChanges(a.paper,b.paper);
  if(!changes.length || a.reader===b.reader) throw new Error('試剪需有可區分的聲畫摘錄，請重查兩版');
  // Never mix the two readings or print the key alongside a reader projection.
  fs.mkdirSync(dir,{mode:0o700});
  for(const {key,reader} of [a,b]){
    const folder=join(dir,key.code);
    fs.mkdirSync(folder,{mode:0o700});
    fs.writeFileSync(join(folder,'reader.txt'),reader,{flag:'wx',mode:0o600});
  }
  savePrivate(join(dir,'private.json'),{episode:a.episode,duration:a.duration,A:a.key,B:b.key,changes});
}

function freeze(dir,code,file) {
  const bytes=fs.readFileSync(join(dir,'private.json')), {A,B}=parse(bytes);
  const key=[A,B].find(k=>k.code===code);
  if(!key || !/^[a-f0-9]{16}$/.test(code)) throw new Error('請使用本輪初讀代碼');
  if(sha256(fs.readFileSync(join(dir,code,'reader.txt')))!==key.readerSHA256)
    throw new Error('初讀正文已變動，不能沿用本輪回覆');
  const raw=fs.readFileSync(file);
  const answer=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
  if(!answer.trim()) throw new Error('請提供非空的 UTF-8 初讀原答');
  savePrivate(join(dir,code+'.json'),{code,privateSHA256:sha256(bytes),readerSHA256:key.readerSHA256,
    answerSHA256:sha256(raw),answer});
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const [file,flag,value,other,...extra]=process.argv.slice(2);
    const paired=flag==='--trial' || flag==='--freeze';
    if(!file || !value || extra.length || (paired ? !other : other!==undefined || !['--view','--compare'].includes(flag)))
      throw new Error('用法：node export_director_review.mjs <plan.json> --view audience|picture|sound|continuous|feasibility|screen-check|reader|reader-picture|reader-sound 或 --compare <old-plan.json> 或 --trial <B.json> <新目錄>；收回答覆：<目錄> --freeze <代碼> <原答.txt>');
    if(flag==='--trial') trial(file,value,other);
    else if(flag==='--freeze') freeze(file,value,other);
    else {
      const plan=parse(fs.readFileSync(file));
      if(flag==='--view' && !readerViews.has(value))
        console.error('內部預演，可能含未核對的內容或導演解釋。獨立初讀請用 reader。');
      console.log(flag==='--compare'?JSON.stringify(compareDirection(parse(fs.readFileSync(value)),plan),null,2):reviewText(plan,value));
    }
  }catch(e){console.error(e.message);process.exitCode=1;}
}
