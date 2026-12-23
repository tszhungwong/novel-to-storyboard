// Explicit annotations only. The writer still judges motivation and performance.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {negatedPrefix} from './editorial_review.mjs';

const word = s => typeof s === 'string' && !!s.trim();
const meaningful = v => word(v) && !/^(?:待定|待補|待补|略|同上|未定|待填|tbd|todo|n\/a|[-—…]+)[。.!！ ]*$/i.test(v.trim());
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const list = xs => Array.isArray(xs) && xs.length > 0;
const sec = n => Math.round(n * 1e6) / 1e6;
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

// A change is effective at the first legible signal. A claim is not proof of its content.
// Replay only declared evidence. Never copy the omniscient state into a character's mind.
function traceMotives(events, choices, timeline, hints) {
  if (![...events.values()].some(e=>'changes' in e || 'requires' in e) &&
      ![...choices.values()].some(d=>'motive' in d)) return;
  const actual=new Map(), known=new Map(), turns=new Map(timeline.map(t=>[t.act,t]));
  const activeWindows=new Map();
  for (const e of events.values()) {
    const id=e.id, d=choices.get(id), t=turns.get(id);
    if ('requires' in e) {
      check(object(e.requires) && Object.keys(e.requires).length,id+' 請列實際必要條件');
      for (const [key,value] of Object.entries(e.requires)) {
        const state=actual.get(key);
        check(meaningful(value) && state?.value===value,
          id+' 缺實際條件 '+key+'='+value+'，'+(state?state.id+' 後為 '+state.value:'還沒有依據'));
      }
    }
    if (d) {
      // The clock may still be open when a named condition has already changed.
      // requires is authoritative. Unstated dependencies remain a question for the writer.
      if (d.window) for (const c of events.get(d.window).changes || []) {
        const state=actual.get(c.key);
        if (state && state.value!==c.to && !Object.hasOwn(e.requires??{},c.key)) {
          hints.push({event:id,message:'回查機會 '+d.window+' 的「'+c.key+'」已由 '+state.id+
            ' 改為「'+state.value+'」，確認行動是否仍可成立，必要條件寫入 requires'});
        } else if (state?.value===c.to) {
          const watchers=activeWindows.get(c.key)??[];
          watchers.push({id,window:d.window,until:e.until});
          activeWindows.set(c.key,watchers);
        }
      }
      const m=d.motive;
      fields(m,['goal','basis','cost','expect','result','open'],id+' 行動動機');
      check(meaningful(m.goal) && m.goal===t.goal,id+' 當前目標應為「'+t.goal+'」，回查上次轉向');
      check(list(m.basis) && meaningful(m.cost) && meaningful(m.expect) &&
        new Set([m.cost,m.expect,d.reason,d.alternative].map(s=>s.trim())).size===4,
        id+' 需區分判斷依據、代價、預期、選擇理由及替代行動');
      const used=new Set();
      const beliefs=m.basis.map(b=>{
        fields(b,['key','event','as','why'],id+' 判斷依據');
        const source=events.get(b.event);
        check(source && source!==e && source.at<=e.at,id+' 判斷引用未發生或自身事件 '+b.event);
        const fact=known.get(e.actor)?.get(b.key);
        check(fact && fact.id===b.event,id+' '+e.actor+' 對「'+b.key+'」'+
          (fact?'最後得知於 '+fact.id+'，不能沿用 '+b.event:'尚未得知 '+b.event+'，回查知情者與先後'));
        check(!used.has(b.key),id+' 重複判斷 '+b.key);
        used.add(b.key);
        const current=actual.get(b.key);
        if ('as' in b || 'why' in b) {
          check(meaningful(b.as) && b.as!==fact.value && meaningful(b.why),id+' 另作解讀須交代信念與依據');
        }
        return {key:b.key,event:b.event,observed:fact.value,belief:b.as??fact.value,
          ...(b.why?{why:b.why}:{}),...(current.id===fact.id?{}:{unseen:current.id})};
      });
      check(('result' in m)!==('open' in m),id+' 結果與留白擇一');
      if ('result' in m) {
        const result=events.get(m.result);
        check(result && result.at>e.at,id+' 結果須落在後續事件 '+m.result);
      } else check(meaningful(m.open),id+' 須交代尚未落定的問題');
      t.motive={beliefs,alternative:d.alternative,reason:d.reason,cost:m.cost,expect:m.expect,
        ...('result' in m?{result:m.result}:{open:m.open})};
    }
    if (!('changes' in e)) continue;
    check(list(e.changes),id+' 缺狀態變化');
    for (const c of e.changes) {
      fields(c,['key','from','to'],id+' 狀態');
      check(meaningful(c.key) && c.key===c.key.trim() && meaningful(c.to) && c.to===c.to.trim(),id+' 狀態名稱或值不明');
      const prev=actual.get(c.key);
      check(!prev || prev.at<e.at,id+' 同拍狀態衝突 '+c.key);
      check(prev ? c.from===prev.value && c.from!==c.to : !('from' in c),
        id+' 「'+c.key+'」接續錯誤，'+(prev?'前值為 '+prev.value+'（'+prev.id+'）':'先建立初值'));
      // Conditions are tested at the start. A later change may shorten the window.
      // An act may itself spend the opportunity, so don't flag its own changes.
      for (const w of activeWindows.get(c.key)??[]) {
        if (id!==w.id && sec(e.at)<sec(w.until)) hints.push({event:w.id,message:'回查機會 '+w.window+
          ' 的「'+c.key+'」由 '+id+' 在 '+e.at+' 秒改為「'+c.to+'」，行動至 '+w.until+' 秒才結束，確認需要維持到哪一拍'});
      }
      activeWindows.delete(c.key);
      const change={id,at:e.at,value:c.to};
      actual.set(c.key,change);
      for (const actor of [e.actor,...(e.seenBy??[])]) {
        if (!known.has(actor)) known.set(actor,new Map());
        known.get(actor).set(c.key,change);
      }
    }
  }
}

// Literal matches alone do not tell an observed event from a denial, a quote or a supposition.
// Keep one local excerpt in the writer's report only. An explicit line is evidence of speech.
function uncertainContext(source,e) {
  if (e.line) return;
  let first;
  for (let at=source.indexOf(e.anchor); at>=0; at=source.indexOf(e.anchor,at+1)) {
    const before=source.slice(Math.max(0,at-80),at);
    const clause=before.split(/[。！？；!?\n]/u).at(-1);
    if (!negatedPrefix(clause) && !/[「『“][^」』”]*$|(?:^|[^"])“$|(?:如果|假如|若|假設|假设|回憶|回忆|想像|想象|夢見|梦见|\bif\b|\bremembers?\b)[^，,]*$/iu.test(clause) &&
        (clause.match(/"/gu)?.length??0)%2===0) return;
    first??=source.slice(Math.max(0,at-20),at+e.anchor.length+20);
  }
  return first;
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
    fields(e,['id','actor','at','until','anchor','seenBy','line','turn','emotion','position','state','changes','requires'],'event');
    check(word(e.id) && !events.has(e.id),'事件編號缺失或重複 '+e.id);
    check(goals.has(e.actor),e.id+' 人物未定義');
    const at=sec(e.at), until=sec(e.until);
    check(Number.isFinite(e.at) && Number.isFinite(e.until) && e.at>=0 && at>=last &&
      at<until && until<=sec(data.duration),e.id+' 事件倒序或超出成片時間');
    last=at;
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
    // Compare authored frame fractions and decimal cuts on the same clock, without changing the source.
    events.set(e.id,e.at===at && e.until===until ? e : {...e,at,until});
  }
  for (const d of data.decisions) {
    fields(d,['cue','act','during','window','alternative','reason','newGoal','intent','motive'],'decision');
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
  const timeline=[], occurred=new Set(), hints=[];
  // The order of events, never the order in which editorial notes were written, drives the goals.
  for (const [id,e] of events) {
    occurred.add(id);
    const d=choices.get(id);
    if (e.turn) check(meaningful(d?.newGoal) && d.newGoal.trim()!==goals.get(e.actor).trim(),id+' 轉向缺少不同的新目標');
    if (e.line) check(meaningful(d?.intent),id+' 台詞缺說話目的與對方反應');
    if (!d) continue;
    const cue=read(d.cue,e.actor);
    check(cue.at<=e.at && cue!==e,id+' 行動早於線索或自我引用');
    check(occurred.has(d.cue),id+' 同拍請先列線索 '+d.cue);
    check(meaningful(d.alternative) && meaningful(d.reason),id+' 缺少可行替代或選擇理由');
    if ('newGoal' in d) check(meaningful(d.newGoal),id+' 新目標不可為空');
    if ('intent' in d) check(e.line && meaningful(d.intent),id+' 說話目的須對應台詞');
    let cursor=cue.at;
    const bridge=names(d.during===undefined?[]:d.during,id).map(key=>read(key,e.actor));
    // An assertion of access is not proof of a line of sight. Only flag an explicit
    // reverse position at the cue, and never forbid a simultaneous response.
    if (cue.actor!==e.actor && !cue.line &&
        /眨眼|[擠挤]眼|挑眉|眉[頭头梢]|眼[神色]|嘴角|[張张][開开]?嘴|[動动]唇|口型|口形/u.test(cue.anchor)) {
      const first=[...bridge,e].filter(b=>b.at<=cue.at && b.until>cue.at);
      const position=first.map(b=>[b.position,b.state,b.anchor].join(' ')).join(' ');
      const access=[cue.anchor,cue.state,position].join(' ');
      if (/(?:背|身|正)[後后](?:方)?/u.test(position) &&
          !/[鏡镜]中|倒影|反[射光]|[聽听][到見见]|吸[氣气][聲声]|[喊叫哨響响][聲声]|出[聲声]喊/u.test(access))
        hints.push({event:id,context:cue.anchor,message:cue.id+' 的面部訊號與 '+e.actor+' 的背後位置同時出現，請核對視線、替代感官與起動時點'});
    }
    // Only the actor's own visible activity can account for their waiting time.
    for (const b of bridge.sort((a,b)=>a.at-b.at)) {
      check(b.actor===e.actor && b.at<e.at && b.until>cue.at,id+' 不能用其他人的動作或區間外事件代替反應 '+b.id);
      check(b.at<=cursor,id+' 待交代 '+cursor+'–'+b.at+' 秒');
      cursor=Math.max(cursor,b.until);
    }
    check(cursor>=e.at,id+' 待交代 '+cursor+'–'+e.at+' 秒');
    if ('window' in d) {
      const w=read(d.window,e.actor);
      check(w!==e && occurred.has(d.window) && e.until<=w.until,id+' 行動沒有落在已知的機會時段 '+d.window);
    }
    timeline.push({actor:e.actor,goal:goals.get(e.actor),cue:d.cue,act:id,at:e.at,
      outcome:d.newGoal??goals.get(e.actor)});
    if (d.newGoal) goals.set(e.actor,d.newGoal);
  }
  traceMotives(events,choices,timeline,hints);
  for (const e of events.values()) {
    const context=uncertainContext(source,e);
    if (context) hints.push({event:e.id,context,message:'回查原文，僅在否定、引述、假設或回憶中命中，請分辨實況、轉述與誤信'});
  }
  return {duration:data.duration,events:events.size,timeline,goals:Object.fromEntries(goals),...(hints.length?{hints}:{})};
}

// A start on a cut belongs to the next shot and an end to the preceding shot.
// Keep raw origins for subtraction, including for single-frame cuts.
export function storyWindow(e, first, last) {
  if(!e || !first || !last) return;
  const start=sec(e.at), end=sec(e.until);
  if(!(start>=sec(first.start) && start<sec(first.end) && end>sec(last.start) && end<=sec(last.end))) return;
  return {at:start===sec(first.start)?0:e.at-first.start,
    until:end===sec(last.end)?Number(last.s.duration):e.until-last.start};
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
  const byShot=new Map(), speech=new Map(), deferredSpeech=new Set(), used=new Map(), people=[];
  let clock=0;
  for(const s of shots) {
    const start=clock;
    clock+=Number(s.duration);
    byShot.set(s.id,{s,start,end:clock});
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
    used.set(id,row.shot);
    const first=byShot.get(row.shot), last=byShot.get(row.end_shot??row.shot);
    if(partial) {
      // Excerpts lack an absolute origin. Identity and words are still local facts.
      check(!!e.line===(row.track==='dialogue'),id+' 台詞與軌道不符');
      if(first && e.line) {
        const s=first.s;
        check(first===last && !deferredSpeech.has(s.id),id+' 一句須對上一鏡，跨鏡請分事件');
        check(s.line && speaker(s)===e.actor && words(s.line)===e.line && (!row.subject || row.subject===e.actor),
          id+' 說話人或台詞原文不符');
        deferredSpeech.add(s.id);
      }
      return {...row,subject:row.subject??e.actor};
    }
    check(first && last,id+' 找不到事件所在鏡頭');
    const window=storyWindow(e,first,last);
    const {at,until}=window??{};
    check(window &&
      (row.at===undefined || Number.isFinite(row.at) && row.at>=0 && sec(row.at)===sec(at)) &&
      (row.until===undefined || Number.isFinite(row.until) && sec(row.until)===sec(until)),
      id+' 事件時間與故事不符，請回查鏡號及起訖秒');
    check(!row.subject || row.subject===e.actor,id+' 人物不符');
    check(!!e.line===(row.track==='dialogue'),id+' 台詞與軌道不符');
    if(e.line) {
      const s=first.s;
      check(first===last && !speech.has(s.id),id+' 一句須對上一鏡，跨鏡請分事件');
      check(s.line && speaker(s)===e.actor && words(s.line)===e.line,id+' 說話人或台詞原文不符');
      speech.set(s.id,{at:sec(at),until:sec(until),start:at===0?first.start:e.at,end:sec(e.until)===sec(last.end)?last.end:e.until});
    }
    return {...row,at,until,subject:e.actor};
  });
  if(!partial) {
    // Review rows may be grouped by department; replay goals in authored signal order.
    const goals=new Map(Object.entries(data.goals));
    for(const [id,e] of events) {
      const d=decisions.get(id);
      if(d) check(used.has(id),'未關聯故事選擇 '+id);
      if(!used.has(id)) continue;
      const goal=goals.get(e.actor), outcome=d?.outcome??goal;
      people.push({id,shot:used.get(id),actor:e.actor,start:sec(e.at),end:sec(e.until),goal,
        outcome,cue:d?.cue,emotion:e.emotion,position:e.position,state:e.state,
        ...(d?.motive?{motive:d.motive}:{})});
      if(d) goals.set(e.actor,outcome);
      if(!d?.motive) continue;
      for(const b of d.motive.beliefs) {
        const at=sec(events.get(b.event).at);
        for(const cut of byShot.values()) if(sec(cut.start)<=at && at<sec(cut.end)) {
          b.shot=cut.s.id;
          break;
        }
        check(b.shot,d.act+' 缺判斷依據所在鏡頭 '+b.event);
      }
      if (d.motive.result) {
        check(used.has(d.motive.result),d.act+' 缺結果鏡頭 '+d.motive.result);
        d.motive.resultShot=used.get(d.motive.result);
      }
    }
  }
  const hints=(report.hints||[]).map(({event,message})=>({event,message}));
  return {rows:linked,speech,deferredSpeech,storyTimes:partial ? events : undefined,people,inputs:[source,raw],hints};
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
