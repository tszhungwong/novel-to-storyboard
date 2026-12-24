#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eventText } from './take_review.mjs';
import { filmMarkdown, checkPostDelivery } from './film_review.mjs';
import { directionMarkdown } from './action_direction.mjs';
import { sceneMarkdown } from './scene_direction.mjs';
import { directorMarkdown } from './director_supervision.mjs';

const labels = {
  zh: {
    title: '最終分鏡', model: '影片模型', aspect: '畫幅', total: '成片', shots: '逐鏡', merges: '合併生成',
    scene: '場景', generated: '生成', seconds: '秒', cuts: '組內時間', refs: '素材（依任務輸入順序）',
    optionalRefs: '選掛素材', use: '用途', ignore: '忽略', negative: '負面提示詞', prompt: '提示詞',
  },
  en: {
    title: 'Final storyboard', model: 'Video model', aspect: 'Aspect ratio', total: 'Final cut', shots: 'Shots',
    merges: 'Merged clips', scene: 'Scene', generated: 'Generation', seconds: 's', cuts: 'Clip timing',
    refs: 'Media in task input order', optionalRefs: 'Optional media', use: 'Use', ignore: 'Ignore',
    negative: 'Negative prompt', prompt: 'Prompt',
  },
};

// Use a longer fence if the prompt itself contains Markdown. Keep the entire prompt between the delimiters.
function promptBlock(value) {
  let length = 3;
  for (const match of value.matchAll(/`{3,}/gu)) length = Math.max(length, match[0].length + 1);
  const fence = '`'.repeat(length);
  return `${fence}text\n${value}\n${fence}`;
}

function formatMediaNote(label, fragment, languages) {
  const values = new Set(languages.map(language => typeof fragment === 'string' ? fragment : fragment?.[language]).filter(Boolean));
  return values.size ? `${label} ${[...values].join(' / ')}` : '';
}

// Resolve the existing model once. Never use the first compatible alternative
// from a multi-model list or accept a recommendation from a different revision.
async function selectedRoute(plan,snapshot,language,cap,noMerges=false,refCap) {
  checkPostDelivery(plan,language||plan.languages?.[0]);
  const {comparePlans}=await import('./prepare_libtv_prompt.mjs');
  const name=x=>typeof x==='string'?x.trim().toLowerCase():'';
  const chosen=name(plan.models?.video_tool);
  const list=Array.isArray(snapshot)?snapshot:snapshot?.models??[snapshot];
  const contract=x=>x?.inputContract??x;
  const matches=x=>[name(x?.modelName),name(contract(x)?.model)].filter(Boolean);
  const found=list.filter(x=>contract(x)?.modality==='video'&&matches(x).includes(chosen));
  if(found.length!==1) throw new Error('請核對製作清單的影片模型與快照，須唯一對應。');
  const model=found[0];
  const [report]=comparePlans(plan,[model],language,{refCap}).models;
  const solo=report.individualOnly;
  const blocked=[...new Set([...report.individual.missing,...report.individual.tasks.filter(t=>t.errors.length).map(t=>t.id)])];
  const limits=report.individual.tasks.map(t=>t.refOverflow).filter(Boolean);
  const unavailable=blocked.length?[...blocked,...limits].join(', '):'--compare';
  if(noMerges&&!solo) throw new Error('逐鏡備案不可用，請核對缺件、依賴與模型限制 '+unavailable);
  if(!noMerges&&!report.suggestion) throw new Error('沒有可採用的完整路線，請先用 --compare 核對違規項和缺件。'+limits.join(' '));
  const take=noMerges ? solo : cap===undefined?report.suggestion:
    [report.suggestion,...report.retryTiers].find(x=>x.maxRetrySeconds<=cap);
  if(!take || (cap!==undefined && take.maxRetrySeconds>cap)) throw new Error('既有鏡頭和合併段無法滿足單筆重拍上限，請重查最長任務。');
  const selected=new Set(take.required);
  const clips=new Map();
  for(const group of plan.merges??[]) if(take.groups.includes(group.id))
    for(const cut of group.shots) clips.set(cut.id,{group,cut});
  const subjects=new Map(plan.shots.map(s=>[s.video,clips.get(s.id)]));
  // Both individual and merged probes retain the contract details. The route
  // determines which tasks are present, not the order in either probe.
  const info=new Map([...report.individual.tasks,...(report.merged?.tasks??[])].map(t=>[t.id,t]));
  for(const t of plan.tasks) if(selected.has(t.id)&&info.has(t.id)){
    if([t.videoTool,t.model].some(v=>v&&!matches(model).includes(name(v))))
      throw new Error('任務使用不同影片模型，請分開核對：'+t.id);
  }
  return {model:report.model,take,clips,subjects,info,selected,cap,solo,noMerges,unavailable,refCap};
}

function mergeNotice(plan,zh) {
  const n=plan.mergeAssumption.videoRefMax;
  return zh?'- 多鏡試排 · 暫按每段最多 '+n+' 張參考圖，圖數及切鏡能力未核實。':'- Hypothetical multi-shot plan · assumed limit of '+n+' reference images per clip. Neither the limit nor support for cuts has been verified.';
}
function renderSelection(plan,selection,lang,sections,getTask,addTask,seconds){
  const {model,take,clips,info,selected}=selection;
  const zh=lang===labels.zh;
  const unit=zh?'項':'tasks';
  const backup=[],solo=selection.solo;
  if(selection.refCap) backup.push(zh?'- 自訂試排上限 · 每項最多 '+selection.refCap+' 張參考圖，模型限制另核。':
    '- Planning cap · '+selection.refCap+' reference images per clip. Check model limits separately.');
  if(selection.noMerges) backup.push(zh?'- 已指定逐鏡，保留原有切點。':'- Individual shots only. Original cuts retained.');
  if(take.groups.length){
    if(plan.mergeAssumption) backup.push(mergeNotice(plan,zh));
    if(solo && (selection.cap===undefined || solo.maxRetrySeconds<=selection.cap)){
      backup.push((zh?'- 逐鏡備案 · 影片 ':'- Individual fallback · Clips ')+solo.videos+' '+unit+' · '+seconds(solo.seconds)+
        (zh?' · 新增圖像 ':' · New images ')+solo.newImages+' '+unit+(zh?' · 最長單筆重做 ':' · Longest single retry ')+seconds(solo.maxRetrySeconds)+
        (zh?' · 若段內不能切鏡，加 --no-merges 另行匯出。':' · Export separately with --no-merges if cuts are unavailable.'));
    }else backup.push((zh?'- 逐鏡備案不可用 · ':'- Individual fallback unavailable · ')+
      (solo?(zh?'超出重拍上限':'retry cap exceeded'):selection.unavailable));
  }
  sections.push([
    '- '+lang.model+' '+plan.models.video_tool+' ('+model+')',
    '- '+(zh?'影片':'Clips')+' '+take.videos+' '+unit+' · '+seconds(take.seconds)+
      ' · '+(zh?'新增圖像':'New images')+' '+take.newImages+' '+unit+' · '+(zh?'最長單筆重做':'Longest single retry')+' '+seconds(take.maxRetrySeconds),
    '- '+(zh?'離線文字規劃，未提交、未報價。掛載後另核實圖號與參數。':'Offline plan only. No submission or quote. Recheck references and parameters after binding.'),
    ...(selection.cap===undefined?[]:['- '+(zh?'單筆重拍上限':'Retry cap')+' · '+seconds(selection.cap)]),
    ...backup,
    ...take.pending.map(s=>'- '+(zh?'待核':'Pending')+' · '+s)
  ].join('\n'));
  const order=new Set(),placed=new Set();
  const timeline=[];
  const sec=n=>Math.round(n*1e6)/1e6;
  let cursor=0;
  for(const shot of plan.shots){
    const member=clips.get(shot.id);
    const id=member?.group.video??shot.video;
    const task=getTask(id);
    if(!selected.has(id) || !Number.isFinite(shot.duration)||shot.duration<=0)
      throw new Error('採用任務或成片時間有誤：'+shot.id);
    if(!order.has(id)){
      order.add(id);
      timeline.push({id,task,start:cursor,end:cursor,group:member?.group,first:shot,members:[]});
    }
    const clip=timeline.at(-1);
    if(clip.id!==id || member && (member.cut.start!==sec(cursor-clip.start)||
        member.cut.end!==sec(cursor+shot.duration-clip.start))) throw new Error('組內時間不符：'+shot.id);
    clip.members.push(shot);
    cursor=sec(cursor+shot.duration);
    clip.end=cursor;
  }
  for(const item of timeline){
    const {group,task,start,end}=item;
    if(group && (group.duration!==sec(end-start)||group.generatedDuration!==task.duration))
      throw new Error('合併時間不符：'+group.id);
  }
  if(!timeline.length||timeline.length!==take.videos+take.post.length)
    throw new Error('有未排入成片的影片依賴，請先核對採用清單。');
  sections.push('- '+(zh?'成片順序':'Edit order')+' · '+timeline.map(clip=>clip.group?.id??clip.first.id).join(' → '));
  if(take.newImages) sections.push(zh?'圖像沿用原案，模型限制與掛圖另核。':'Check image model limits and bindings separately.');
  const assets=take.required.filter(id=>!order.has(id));
  if(assets.length) sections.push('## '+(zh?'用到的素材':'Required assets')+' · '+(plan.models.image_tool||''));
  for(const id of assets){
    const task=getTask(id);
    sections.push('### '+[id,task.kind,task.cell,task.aspect].filter(x=>x!=null).join(' · '));
    addTask(task);
    placed.add(id);
  }
  sections.push('## '+(zh?'按成片順序':'In edit order'));
  for(const {id,start,end,task,group,first,members} of timeline){
    const item=info.get(id);
    sections.push('### '+seconds(start+'–'+end)+' · '+(group?.id??first.id)+' · '+id);
    const lines=[item?'- '+lang.generated+' '+seconds(item.seconds)+' · '+
        [item.mode,item.ratio,item.resolution].filter(Boolean).join(' · '):'- '+task.kind];
    if(group) lines.push('- '+lang.cuts+' '+group.shots.map(s=>seconds(s.start+'–'+s.end)+' '+s.id).join(' / '));
    if(task.audioPlan || item?.enableSound) lines.push('- '+[task.audioPlan,
      item?.enableSound&&'enableSound='+item.enableSound,zh?'口型與人聲另核':'Check speech and lip sync separately'].filter(Boolean).join(' · '));
    const why=typeof group?.why==='string'?group.why:group?.why?.[zh?'zh':'en'];
    if(why) lines.push('- '+why);
    if(first.takeReview) {
      const review=first.takeReview;
      for(const e of review.events) lines.push('- '+eventText(e,zh?'zh':'en'));
      for(const [a,b,gap] of review.before??[]) lines.push('- '+a+' → '+b+(gap?' ≥ '+gap+'s':''));
    }
    for(const shot of members){
      if(shot.dub) lines.push('- '+shot.id+' · '+shot.dub);
      const post=typeof shot.post==='string'?shot.post:shot.post?.[zh?'zh':'en'];
      if(post) lines.push('- '+(zh?'後配與後製':'Post')+' · '+shot.id+' · '+post);
      let last=0;
      for(const part of shot.subtitles??[]){
        if(!Number.isFinite(part.start)||!Number.isFinite(part.end)||part.start<last||
          part.end<=part.start||part.end>shot.duration||typeof part.text!=='string'||!part.text.trim())
          throw new Error('字幕時間或文字有誤：'+shot.id);
        lines.push('- '+(zh?'鏡內字幕':'Shot-local subtitle')+' · '+shot.id+' · '+seconds(part.start+'–'+part.end)+' · '+part.text);
        last=part.end;
      }
    }
    sections.push(lines.join('\n'));
    addTask(task);
    placed.add(id);
  }
  if(placed.size!==selected.size) throw new Error('採用清單缺件。');
  return sections.join('\n\n')+'\n';
}

export function renderStoryboardFinal(plan, language) {
  return render(plan,language);
}

function render(plan,language,selection) {
  if (plan?.schemaVersion !== 1 || !Array.isArray(plan.shots) || !Array.isArray(plan.tasks) || !Array.isArray(plan.languages)) {
    throw new Error('請使用 build_storyboard.mjs 匯出的單集製作清單。');
  }
  const languages = language ? [language] : plan.languages;
  if (!languages.length || languages.some(item => !['zh', 'en'].includes(item) || !plan.languages.includes(item))) {
    throw new Error(`製作清單缺少指定語言。可用語言：${plan.languages.join(', ')}`);
  }
  const lang = labels[languages[0]];
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const getTask = id => {
    const task = tasks.get(id);
    if (!task) throw new Error(`製作清單缺少任務 ${id}`);
    return task;
  };
  const seconds = value => `${value} ${lang.seconds}`;
  const total = Number(plan.shots.reduce((sum, shot) => sum + shot.duration, 0).toPrecision(12));
  const title=selection ? (lang===labels.zh?'採用稿':'Selected plan') : lang.title;
  const sections = [`# ${plan.episode} · ${title}`];
  const videoModel = plan.models?.video_tool;
  sections.push([
    !selection && plan.mergeAssumption && mergeNotice(plan,lang===labels.zh),
    !selection && videoModel && `- ${lang.model} ${videoModel}`,
    plan.aspect && `- ${lang.aspect} ${plan.aspect}`,
    `- ${lang.total} ${seconds(total)}`,
  ].filter(Boolean).join('\n'));

  if (selection) return renderSelection(plan,selection,lang,sections,getTask,addTask,seconds);

  if (plan.directorSupervision) sections.push(directorMarkdown(plan.directorSupervision,languages[0]));
  if (plan.filmReview) sections.push(filmMarkdown(plan.filmReview,languages[0]));
  if (plan.sceneDirection) sections.push(sceneMarkdown(plan.sceneDirection, languages[0]));
  if (plan.actionDirection) sections.push(directionMarkdown(plan.actionDirection, languages[0]));

  function addMedia(heading, inputs) {
    if (!inputs?.length) return;
    sections.push(heading, inputs.map((input, i) => {
      const media = getTask(input.taskId);
      const reuse = selection?.subjects.get(input.taskId);
      const source = reuse ? reuse.group.id+' '+seconds(reuse.cut.start+'–'+reuse.cut.end)+' '+reuse.cut.id : null;
      return `${i + 1}. ` + [
        input.role, source || input.sourceFile || media.sourceFile || media.label || media.id,
        formatMediaNote(lang.use, input.use, languages), formatMediaNote(lang.ignore, input.ignore, languages),
      ].filter(Boolean).join(' · ');
    }).join('\n'));
  }

  function addTask(task) {
    if (!selection) sections.push(`#### ${task.label || task.id}`);
    if (selection && task.kind.startsWith('image') && task.model) {
      if (task.model !== plan.models.image_tool)
        sections.push('- '+(lang===labels.zh?'圖像模型':'Image model')+' '+task.model);
    } else if (task.model && task.model !== videoModel) sections.push(`- ${lang.model} ${task.model}`);
    addMedia(`**${lang.refs}**`, task.inputs);
    if (!selection) addMedia(`**${lang.optionalRefs}**`, task.optionalReferences);
    const generated = ['video_t2v', 'video_i2v', 'image', 'image_edit'].includes(task.kind);
    if (!generated) {
      if (task.instructions) sections.push(task.instructions);
      return;
    }
    for (const item of languages) {
      const prompt = task.prompts?.[item];
      if (typeof prompt !== 'string' || !prompt.trim()) throw new Error(`${task.id} 缺少 ${item} 提示詞。`);
      sections.push(`**${labels[item].prompt} · ${item}**`, promptBlock(prompt));
      const negative = task.negativePrompts?.[item];
      if (negative) sections.push(`**${labels[item].negative} · ${item}**`, promptBlock(negative));
    }
  }

  sections.push(`## ${lang.shots}`);
  for (const shot of plan.shots) {
    const video = getTask(shot.video);
    sections.push(`### ${shot.id}`);
    sections.push([
      shot.scene && `- ${lang.scene} ${shot.scene}`,
      `- ${lang.total} ${seconds(shot.duration)}`,
      video.kind.startsWith('video_') && `- ${lang.generated} ${seconds(video.duration)}`,
    ].filter(Boolean).join('\n'));
    for (const id of [shot.firstFrame, shot.tailFrame, ...(shot.keyframes || []).map(frame => frame.taskId)]) {
      if (!id) continue;
      const frame = getTask(id);
      if (frame.kind === 'image' || frame.kind === 'image_edit') addTask(frame);
    }
    if (shot.takeReview) {
      const notes=shot.takeReview.events.map(e=>eventText(e,languages[0]));
      for (const [a,b,gap] of shot.takeReview.before || []) notes.push(a+' → '+b+(gap?' ≥ '+gap+'s':''));
      sections.push(notes.map(s=>'- '+s.replace(/[\r\n]+/g,' ').replaceAll('<','&lt;').replaceAll('>','&gt;')).join('\n'));
    }
    if(shot.dub) sections.push('- '+shot.id+' · '+shot.dub);
    const post=typeof shot.post==='string'?shot.post:shot.post?.[languages[0]];
    if(post) sections.push('- '+(lang===labels.zh?'後配與後製':'Post')+' · '+shot.id+' · '+post);
    addTask(video);
  }

  if (plan.merges?.length) sections.push(`## ${lang.merges}`);
  for (const group of plan.merges || []) {
    const video = getTask(group.video);
    sections.push(`### ${group.id} · ${group.from} → ${group.to}`);
    sections.push([
      `- ${lang.total} ${seconds(group.duration)}`,
      `- ${lang.generated} ${seconds(video.duration)}`,
      `- ${lang.cuts} ${group.shots.map(shot => `${shot.start}–${shot.end} ${lang.seconds} ${shot.id}`).join(' / ')}`,
    ].join('\n'));
    addTask(video);
  }
  return sections.join('\n\n') + '\n';
}

async function cli() {
  const usage = '用法：node export_storyboard_final.mjs <plan.json> [--out storyboard_final.md] [--lang zh|en] [--libtv models.json [--retry-cap seconds] [--ref-cap images] [--no-merges]]';
  const [planPath, ...args] = process.argv.slice(2);
  if (planPath === '--help' && !args.length) {
    console.log(usage);
    return;
  }
  if (!planPath || planPath.startsWith('--')) throw new Error(usage);
  const options = new Map();
  for (let i = 0; i < args.length;) {
    const flag = args[i++];
    if(flag==='--no-merges'&&!options.has(flag)){options.set(flag,true);continue;}
    const value=args[i++];
    if (!['--out', '--lang', '--libtv', '--retry-cap', '--ref-cap'].includes(flag) || !value || value.startsWith('--') || options.has(flag)) throw new Error(usage);
    options.set(flag, value);
  }
  const out = options.get('--out');
  const load=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));
  const table=options.get('--libtv'),noMerges=options.has('--no-merges');
  if(noMerges&&!table) throw new Error('--no-merges 只用於 --libtv 採用稿。');
  let cap;
  if (options.has('--retry-cap')) {
    const value=options.get('--retry-cap');
    cap=Number(value);
    if (!table || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(cap) || cap<=0)
      throw new Error('重拍上限只用於 --libtv，請填正數秒。');
  }
  let refCap;
  if(options.has('--ref-cap')){
    const value=options.get('--ref-cap');
    refCap=Number(value);
    if(!table || !/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(refCap))
      throw new Error('自訂參考圖上限只用於 --libtv，請填正整數。');
  }
  const plan=load(planPath);
  const lang=options.get('--lang') || (table ? plan.languages?.[0] : undefined);
  const route=table ? await selectedRoute(plan,load(table),lang,cap,noMerges,refCap) : undefined;
  const markdown=render(plan,lang,route);
  if (!out) {
    process.stdout.write(markdown);
    return;
  }
  const dest=fs.existsSync(out) && fs.statSync(out,{bigint:true});
  if ([planPath,table].some(file=>{
    if (!file) return false;
    if (!path.relative(file,out)) return true;
    if (!dest) return false;
    const src=fs.statSync(file,{bigint:true});
    return src.dev===dest.dev && src.ino===dest.ino;
  }))
    throw new Error('輸出路徑不可和製作清單或模型快照相同。');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, markdown, 'utf8');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await cli();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
