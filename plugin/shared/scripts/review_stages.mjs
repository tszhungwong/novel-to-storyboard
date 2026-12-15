/** An editorial record. Explicit human decisions come from the conversation, never from QA. */
import fs from 'node:fs';
import {checkChoiceFiles} from './story_choices.mjs';
import {checkReading} from './audience_check.mjs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const stages = ['story','script','assets','direction','board','trial','final'];
const validKey = key => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(key);
const recordFile = plan => plan + '.review.json';
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };
const version = () => randomUUID();
const stamp = () => new Date().toISOString();
function digest(file) {
  const h=createHash('sha256'), buf=Buffer.alloc(256*1024);
  const fd=fs.openSync(file,'r');
  try {
    let n;
    while ((n=fs.readSync(fd,buf,0,buf.length,null))) h.update(buf.subarray(0,n));
    return h.digest('hex');
  } finally { fs.closeSync(fd); }
}
function validateScope(scope) {
  requireThat(Array.isArray(scope) && scope.length && scope.every((s,i)=>stages.includes(s) &&
    (!i || stages.indexOf(s)>stages.indexOf(scope[i-1]))),'審核範圍須按順序列出，不可重複');
  requireThat(!scope.includes('final') || scope.includes('trial'),'成片前必須審試製樣片');
  requireThat(!scope.includes('trial') || scope.includes('board'),'試製前必須審分鏡與送件範圍');
}
function load(plan) {
  const state=read(recordFile(plan));
  requireThat(state.schema===1 && Array.isArray(state.history) && state.plan===path.basename(plan),'審核記錄不符');
  validateScope(state.scope);
  return state;
}
function fresh(plan,item) {
  try { return item.sha256===digest(path.resolve(path.dirname(plan),item.file)); }
  catch { return false; }
}
export function currentReview(plan,state) {
  for(const stage of state.scope) {
    const batch=state.batches[stage];
    if (!batch) return {stage,state:'draft'};
    requireThat(Array.isArray(batch.items) && batch.items.length && batch.version,'審核項目不完整');
    const stale=batch.items.filter(item=>!fresh(plan,item)).map(item=>item.id);
    const key=stale.length?'changed':batch.items.some(item=>item.state==='revision')?'revision':
      batch.items.every(item=>item.state==='approved')?'approved':'pending';
    if(key!=='approved')return {stage,state:key,version:batch.version,stale,items:batch.items};
  }
  return {stage:null,state:'complete'};
}

// Recompute against the reviewed files, even after a restart or change of --state-dir.
export function productionReview(plan) {
  if(!fs.existsSync(recordFile(plan)))return;
  const state=load(plan), current=currentReview(plan,state);
  const summary={stage:current.stage,state:current.state,scope:state.scope};
  const media=state.scope.includes('trial');
  const board=state.batches.board;
  const bound=board?.items.some(i=>path.resolve(path.dirname(plan),i.file)===path.resolve(plan));
  const sample=media && bound && current.stage==='trial' && current.state==='draft';
  const batch=media && bound && current.stage==='final' && current.state==='draft';
  return {summary, allowed:id=>Boolean(batch || (sample && board.sample.includes(id)))};
}

function submit(plan,state,stage,args) {
  const active=currentReview(plan,state);
  const index=state.scope.indexOf(stage);
  requireThat(index>=0 && (!active.stage || index<=state.scope.indexOf(active.stage)),'不可越過待審階段');
  const previous=state.batches[stage];
  const requested=args[0]==='--check-choices';
  const audience=args[0]==='--check-audience';
  if(requested || audience)args=args.slice(1);
  const checkAudience=audience || (stage==='board' && state.history.some(h=>h.stage==='board' && h.checkAudience));
  if(checkAudience) requireThat(stage==='board','--check-audience 僅限分鏡送審');
  let motives=previous?.motives;
  const checkChoices=requested || previous?.checkChoices;
  if(checkChoices)requireThat(stage==='story','--check-choices 僅限故事送審');
  const items=[], sample=[];
  for(const arg of args) {
    const split=arg.indexOf('='), id=arg.slice(0,split), name=arg.slice(split+1);
    requireThat(split>0 && validKey(id) && name.trim(),'請用 item=檔案 或 sample=任務ID');
    if(id==='sample') { sample.push(name);continue; }
    requireThat(!items.some(i=>i.id===id),'重複審核項目');
    const file=path.resolve(name);
    requireThat(file!==recordFile(plan) && fs.statSync(file).isFile() && fs.statSync(file).size>0,'需要非空的送審檔');
    const item={id,file:path.relative(path.dirname(plan),file),sha256:digest(file),state:'pending'};
    const saved=previous?.items.find(i=>i.id===id);
    if(saved?.state==='approved' && saved.sha256===item.sha256 && saved.file===item.file)item.state='approved';
    items.push(item);
  }
  requireThat(items.length && !previous?.items.some(old=>!items.some(i=>i.id===old.id)),'不可省略已送審的分項');
  if(checkChoices) {
    const locate=id=>items.find(i=>i.id===id)?.file;
    requireThat(locate('story') && locate('choices'),'故事檢查需同時提交 story 及 choices');
    const absolute=id=>path.resolve(path.dirname(plan),locate(id));
    const report=checkChoiceFiles(absolute('story'),absolute('choices'));
    const traced=report.timeline.some(t=>t.motive);
    requireThat(!motives || traced,'重送不可省略原有動機核對');
    motives=traced;
  }
  const bound=stage==='board' && items.some(i=>path.resolve(path.dirname(plan),i.file)===plan);
  const built=bound && read(plan);
  if(checkAudience) {
    requireThat(bound && !/\.txt$/i.test(plan),'初讀須對應實際製作清單');
    const files=['forecast','receipt','response','reading'].map(id=>{
      const item=items.find(i=>i.id===id);
      requireThat(item,'初讀缺少 '+id);
      return path.resolve(path.dirname(plan),item.file);
    });
    const report=checkReading(plan,...files);
    requireThat(report.status==='compared','初讀待複核 '+(report.first??'原答未足或知情自查'));
    requireThat(report.results.some(r=>r.by===built.shots.length),'局部初讀不能代替整集');
    for (const p of built.directorSupervision.people??[]) if(p.motive)
      requireThat(report.results.some(r=>r.act===p.id),'未判讀人物選擇 '+p.id);
    // A different answer or prediction invalidates the earlier editorial decision.
    if(items.some(i=>i.state==='pending')) for(const item of items)item.state='pending';
  }
  if(built?.directorSupervision?.storyHashes) {
    const sources=[...items,...(state.batches.story?.items??[])];
    for(const hash of built.directorSupervision.storyHashes)
      requireThat(sources.some(i=>i.sha256===hash && fresh(plan,i)),'故事或選擇和製作清單不符，請核對來源並重新送審');
  }
  if(stage==='board' && state.scope.includes('trial')) {
    requireThat(bound,'需送審實際製作清單');
    const tasks=built.tasks;
    requireThat(sample.length && new Set(sample).size===sample.length && sample.every(id=>tasks.some(t=>t.id===id)),'請列明有效且不重複的試製任務 ID');
    if(JSON.stringify(sample)!==JSON.stringify(previous?.sample))for(const item of items)item.state='pending';
  } else requireThat(!sample.length,'只有試製前的分鏡審核可列出試製任務');
  requireThat(items.some(i=>i.state==='pending'),'同版已通過，請勿重複提交');
  const invalidated=state.scope.slice(index+1).filter(s=>state.batches[s]);
  for(const s of invalidated)delete state.batches[s];
  const batch={version:version(),items,sample,...(checkChoices?{checkChoices:true}:{}),
    ...(motives?{motives:true}:{}),...(checkAudience?{checkAudience:true}:{})};
  state.batches[stage]=batch;
  state.history.push({action:'submit',stage,at:stamp(),...batch,items:items.map(i=>({...i})),invalidated});
}

function decide(plan,state,action,args) {
  const [stage,token,evidence,...keys]=args;
  const active=currentReview(plan,state);
  requireThat(stage===active.stage && token && token===active.version && ['pending','revision'].includes(active.state),
    '版本未送審、已變更或階段不符，請查看 status 並重新送審');
  requireThat(evidence?.trim() && keys.length && new Set(keys).size===keys.length,'需提供使用者原話及明確分項');
  for(const key of keys) {
    const item=active.items.find(i=>i.id===key);
    requireThat(item && (item.state==='pending' || (action==='revise' && item.state==='approved')),'未送審、已處理或須重送：'+key);
    item.state=action==='approve'?'approved':'revision';
  }
  state.history.push({action,stage,at:stamp(),version:token,keys,evidence});
}

function reopen(plan,state,[stage,token,evidence,...extra]) {
  const index=state.scope.indexOf(stage), active=currentReview(plan,state);
  requireThat(index>=0 && (!active.stage || index<=state.scope.indexOf(active.stage)) &&
    token && token===state.batches[stage]?.version && evidence?.trim() && !extra.length,
    '重開階段需指定可重開的版本和使用者原話');
  const invalidated=state.scope.slice(index).filter(s=>state.batches[s]);
  for(const s of invalidated)delete state.batches[s];
  state.history.push({action:'reopen',stage,at:stamp(),version:token,evidence,invalidated});
}

export function reviewCommand(file,action,args=[]) {
  const plan=path.resolve(file),target=recordFile(plan);
  if(action==='status'){
    const state=load(plan);
    return {current:currentReview(plan,state),...state};
  }
  fs.mkdirSync(path.dirname(plan),{recursive:true});
  const lock=target+'.lock', fd=fs.openSync(lock,'wx');
  const tmp=target+'.'+version()+'.tmp';
  try{
    let state;
    if(action==='init'){
      requireThat(!fs.existsSync(target),'已建審核記錄，請先查看 status');
      const scope=args.length?args:stages;
      validateScope(scope);
      state={schema:1,plan:path.basename(plan),scope,batches:{},history:[]};
    }else{
      state=load(plan);
      if(action==='submit')submit(plan,state,args[0],args.slice(1));
      else if(action==='approve'||action==='revise')decide(plan,state,action,args);
      else if(action==='reopen')reopen(plan,state,args);
      else throw new Error('命令為 init、submit、approve、revise、reopen 或 status');
    }
    const current=currentReview(plan,state);
    fs.writeFileSync(tmp,JSON.stringify(state,null,2)+'\n',{flag:'wx'});
    fs.renameSync(tmp,target);
    return {scope:state.scope,current,record:target};
  }finally{
    fs.closeSync(fd);fs.unlinkSync(lock);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [plan,command,...args]=process.argv.slice(2);
    requireThat(plan && command,'用法：node review_stages.mjs <製作清單路徑> <命令> [參數]');
    console.log(JSON.stringify(reviewCommand(plan,command,args),null,2));
  }catch(e){console.error(e.message);process.exitCode=1}
}
