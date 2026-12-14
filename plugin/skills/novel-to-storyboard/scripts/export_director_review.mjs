#!/usr/bin/env node
// Offline text projections only. Do not pass production manifests or notes to a blind reader.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';
import {screenFingerprint} from './director_supervision.mjs';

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

function reviewed(row) {
  const s=row.screen;
  return s?.status==='reviewed' && s.explicit===true && s.reviewed===s.fingerprint &&
    [row.picture,row.sound,s.source].every(v=>typeof v==='string' && v.trim()) &&
    s.fingerprint===screenFingerprint(row);
}

const readerViews=new Map([['reader','audience'],['reader-picture','picture'],['reader-sound','sound']]);

export function reviewText(plan, view) {
  const paper=projection(plan);
  if(view==='screen-check'){
    if(paper.some(row=>!row.screen)) throw new Error('舊清單缺少聲畫依據，請用來源重建');
    return JSON.stringify(paper,null,2);
  }
  if(readerViews.has(view)){
    if(plan.directorSupervision.partial || !paper.every(reviewed))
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
      lines.push(row.opening,row.picture,...row.beats.map(b=>[b.time!=null?b.time+'s':'',b.text].join(' ').trim()),row.closing,row.sound);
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
  const staleScreen=b.filter(row=>row.screen?.status==='stale' ||
    (row.screen?.status==='reviewed' && !reviewed(row))).map(row=>row.shot);
  return {episode:after.episode,from:old.version,to:next.version,decisions,global,filmReview,recheckFilmReview,staleScreen,
    wholeEpisode:global.length>0 || decisions.some(k=>['blueprint','arcs'].includes(k)),
    shots:[...shots],neighbors:[...neighbors],merges:[...merges],tasks:[...tasks]};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const [file,flag,value,...extra]=process.argv.slice(2);
    if(!file || !value || extra.length || !['--view','--compare'].includes(flag))
      throw new Error('用法：node export_director_review.mjs <plan.json> --view audience|picture|sound|continuous|feasibility|screen-check|reader|reader-picture|reader-sound 或 --compare <old-plan.json>');
    const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
    const plan=read(file);
    if(flag==='--view' && !readerViews.has(value))
      console.error('內部預演，可能含未核對的內容或導演解釋。獨立初讀請用 reader。');
    console.log(flag==='--compare'?JSON.stringify(compareDirection(read(value),plan),null,2):reviewText(plan,value));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
