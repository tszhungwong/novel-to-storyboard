// Explicit annotations only. The writer still judges motivation and performance.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const word = s => typeof s === 'string' && !!s.trim();
const meaningful = v => word(v) && !/^(?:待定|待補|待补|略|同上|未定|待填|tbd|todo|n\/a|[-—…]+)[。.!！ ]*$/i.test(v.trim());
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const list = xs => Array.isArray(xs) && xs.length > 0;
function check(condition, message) {
  if (!condition) throw new Error(message);
}
function fields(value, allowed, where) {
  check(object(value), where+' 需要物件');
  for (const key of Object.keys(value)) check(allowed.includes(key),where+' 未知欄位 '+key);
}
function names(values, where) {
  check(Array.isArray(values) && values.every(word) && new Set(values).size===values.length,
    where+' 應列出不重複的非空名稱');
  return values;
}

// The start of a cue is the earliest perceptible instant, not the beginning of a scene.
export function storyChoices(data, source) {
  fields(data,['duration','goals','events','decisions'],'storyChoices');
  check(Number.isFinite(data.duration) && data.duration>0 && word(source),'請提供成片秒數及故事原文');
  check(object(data.goals) && Object.keys(data.goals).length &&
    Object.entries(data.goals).every(([key,value])=>word(key) && word(value)),'請列人物及各自目標');
  check(list(data.events) && list(data.decisions),'請列事件及關鍵選擇');
  const goals=new Map(Object.entries(data.goals)), events=new Map(), choices=new Map();
  let last=0;
  for (const e of data.events) {
    fields(e,['id','actor','at','until','anchor','seenBy','line','turn','emotion','position','state'],'event');
    check(word(e.id) && !events.has(e.id),'事件編號缺失或重複 '+e.id);
    check(goals.has(e.actor),e.id+' 人物未定義');
    check(Number.isFinite(e.at) && Number.isFinite(e.until) && e.at>=last &&
      e.at<e.until && e.until<=data.duration,e.id+' 事件倒序或超出成片時間');
    last=e.at;
    check(word(e.anchor) && source.includes(e.anchor),e.id+' 找不到原文依據');
    for (const name of names(e.seenBy===undefined?[]:e.seenBy,e.id))
      check(goals.has(name),e.id+' 未定義的知情者 '+name);
    if ('line' in e) check(word(e.line) && e.anchor.includes(e.line),e.id+' 台詞須在原文依據內');
    for (const key of ['emotion','position','state']) if(key in e)
      check(meaningful(e[key]),e.id+' '+key+' 不可填佔位字');
    if ('turn' in e) check(typeof e.turn==='boolean',e.id+' turn 須為布林值');
    // Only infer the speaker from explicit stage labels, never from dialogue content.
    if(e.line) {
      const label=e.anchor.replaceAll('**','').trim()
        .match(/^([^：:「\n（）]{1,50}?)(?:（[^）]*）)?(?:[：:]\s*|\s+「|說「|说「)/u);
      const actor=label?.[1].trim();
      if(actor && goals.has(actor)) check(e.actor===actor,e.id+' 台詞說話者與原文不符');
    }
    events.set(e.id,e);
  }
  for (const d of data.decisions) {
    fields(d,['cue','act','during','window','alternative','reason','newGoal','intent'],'decision');
    check(events.has(d.act) && !choices.has(d.act),'行動缺失或重複 '+d.act);
    choices.set(d.act,d);
  }
  const read=(id,actor)=>{
    const e=events.get(id);
    check(e && (e.actor===actor || e.seenBy?.includes(actor)),actor+' 尚無知情依據 '+id);
    return e;
  };
  // Simultaneous reactions are fine, but they cannot be one another's only cause.
  const complete=new Set();
  for (const start of choices.keys()) {
    const path=new Set();
    let id=start;
    while (choices.has(id) && !complete.has(id)) {
      check(!path.has(id),id+' 形成循環因果');
      path.add(id);
      id=choices.get(id).cue;
    }
    for (const key of path) complete.add(key);
  }
  const timeline=[];
  // The order of events, never the order in which editorial notes were written, drives the goals.
  for (const [id,e] of events) {
    const d=choices.get(id);
    if (e.turn) check(meaningful(d?.newGoal) && d.newGoal.trim()!==goals.get(e.actor).trim(),id+' 轉向缺少不同的新目標');
    if (e.line) check(meaningful(d?.intent),id+' 台詞缺說話目的與對方反應');
    if (!d) continue;
    const cue=read(d.cue,e.actor);
    check(cue.at<=e.at && cue!==e,id+' 行動早於線索或自我引用');
    check(meaningful(d.alternative) && meaningful(d.reason),id+' 缺少可行替代或選擇理由');
    if ('newGoal' in d) check(meaningful(d.newGoal),id+' 新目標不可為空');
    if ('intent' in d) check(e.line && meaningful(d.intent),id+' 說話目的須對應台詞');
    let cursor=cue.at;
    const bridge=names(d.during===undefined?[]:d.during,id).map(key=>read(key,e.actor));
    // Only the actor's own visible activity can account for their waiting time.
    for (const b of bridge.sort((a,b)=>a.at-b.at)) {
      check(b.actor===e.actor && b.at<e.at && b.until>cue.at,id+' 不能用其他人的動作或區間外事件代替反應 '+b.id);
      check(b.at<=cursor,id+' 待交代 '+cursor+'–'+b.at+' 秒');
      cursor=Math.max(cursor,b.until);
    }
    check(cursor>=e.at,id+' 待交代 '+cursor+'–'+e.at+' 秒');
    if ('window' in d) {
      const w=read(d.window,e.actor);
      check(w!==e && w.at<=e.at && e.until<=w.until,id+' 行動沒有落在機會時段 '+d.window);
    }
    timeline.push({actor:e.actor,goal:goals.get(e.actor),cue:d.cue,act:id,at:e.at,
      outcome:d.newGoal??goals.get(e.actor)});
    if (d.newGoal) goals.set(e.actor,d.newGoal);
  }
  return {duration:data.duration,events:events.size,timeline,goals:Object.fromEntries(goals)};
}

// Resolve authored story IDs once, before any model instructions or derived files.
// Keep absolute paths, story prose and unselected events out of the production plan.
export function connectStory(link, rows, base, shots, {partial, speaker, words}) {
  fields(link,['story','choices'],'story_link');
  check(word(link.story) && word(link.choices) && list(rows),'story_link 需指定 story、choices 及 film_review 事件');
  const read=file=>fs.readFileSync(path.resolve(base,file),'utf8');
  const source=read(link.story), raw=read(link.choices), data=JSON.parse(raw.replace(/^\uFEFF/,''));
  const report=storyChoices(data,source);
  const events=new Map(data.events.map(e=>[e.id,e]));
  const decisions=new Map(report.timeline.map(d=>[d.act,d]));
  const byShot=new Map(), speech=new Map(), used=new Set(), people=[];
  const sec=n=>Math.round(n*1e6)/1e6;
  let clock=0;
  for(const s of shots) {
    byShot.set(s.id,{s,start:sec(clock)});
    clock+=Number(s.duration);
  }
  if(!partial) check(sec(clock)===sec(data.duration),'故事與分鏡總秒數不符');
  const linked=rows.map(row=>{
    check(object(row),'film_review 事件需要物件');
    if(!row.story_id) {
      check(row.track!=='dialogue','啟用 story_link 後台詞軌須填 story_id');
      return row;
    }
    const id=row.story_id, e=events.get(id);
    check(e && !used.has(id), '未知或重複的故事事件 '+id);
    used.add(id);
    const first=byShot.get(row.shot), last=byShot.get(row.end_shot??row.shot);
    if(partial) return {...row,subject:row.subject??e.actor}; // local excerpts have no trustworthy absolute clock
    check(first && last,id+' 找不到事件所在鏡頭');
    const at=sec(e.at-first.start),until=sec(e.until-last.start);
    check(at>=0 && at<first.s.duration && until>0 && until<=last.s.duration &&
      (row.at===undefined || row.at===at) && (row.until===undefined || row.until===until),
      id+' 事件時間與故事不符，請回查鏡號及起訖秒');
    check(!row.subject || row.subject===e.actor,id+' 人物不符');
    check(!!e.line===(row.track==='dialogue'),id+' 台詞與軌道不符');
    if(e.line) {
      const s=first.s;
      check(first===last && !speech.has(s.id),id+' 一句須對上一鏡，跨鏡請分事件');
      check(s.line && speaker(s)===e.actor && words(s.line)===e.line,id+' 說話人或台詞原文不符');
      speech.set(s.id,{at,until,start:e.at,end:e.until});
    }
    const decision=decisions.get(id);
    const latest=report.timeline.filter(t=>t.actor===e.actor && t.at<e.at).at(-1);
    const goal=decision?.goal??latest?.outcome??data.goals[e.actor];
    people.push({id,shot:row.shot,actor:e.actor,start:e.at,end:e.until,goal,
      outcome:decision?.outcome??goal,cue:decision?.cue,emotion:e.emotion,position:e.position,state:e.state});
    return {...row,at,until,subject:e.actor};
  });
  if(!partial) {
    for(const d of data.decisions) check(used.has(d.act),'未關聯故事選擇 '+d.act);
    check(people.length,'請在 film_review 填 story_id');
  }
  return {rows:linked,speech,people:people.sort((a,b)=>a.start-b.start),inputs:[source,raw]};
}

export function checkChoiceFiles(story,choices) {
  const readFile=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  return storyChoices(JSON.parse(readFile(choices)),readFile(story));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length===4,'用法：node story_choices.mjs 故事.md 選擇.json');
    console.log(JSON.stringify(checkChoiceFiles(...process.argv.slice(2)),null,2));
  } catch (e) { console.error(e.message); process.exitCode=1; }
}
