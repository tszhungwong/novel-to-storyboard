#!/usr/bin/env node
// Bind one production-plan task's numbered references to LibTV canvas nodes, offline.
// {{ref:N}} indexes the full reference list, not the per-media arrays sent to LibTV.
// Model-specific request fields (intent, frame roles, params) come from LibTV get_model, not from here.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { keyframeGates } from './keyframe_review.mjs';

const FRAME_ROLES = ['first_frame', 'last_frame'];

function nodeOf(bindings, taskId) {
  const id = bindings.nodes?.[taskId];
  if (typeof id !== 'string' || !id.trim()) throw new Error('缺少節點綁定：' + taskId);
  if (/[\s{}]/u.test(id)) throw new Error('請填入畫布讀回的素材節點 ID：' + taskId);
  return id.trim();
}

export function bindReferences(inputs, template, bindings, frames = {}) {
  if (/\{\{Node\s/i.test(template)) throw new Error('來源提示詞含有未經綁定的 Node；請從分鏡移除手填節點。');
  const fields = { referenceImageNodes: [] };
  const used = new Set(Object.values(frames));
  const nodes = inputs.map(input => {
    const node = nodeOf(bindings, input.taskId);
    if (used.has(node)) throw new Error('不同素材綁定到相同節點，請核對每份素材的用途。');
    used.add(node);
    const media = input.media ?? 'image';
    if (media === 'image') fields.referenceImageNodes.push(node);
    else if (media === 'video') (fields.referenceVideoNodes ??= []).push(node);
    else if (media === 'audio') (fields.referenceAudioNodes ??= []).push(node);
    else throw new Error('不支援的參考素材類型：' + media);
    return node;
  });
  const cited = new Set();
  const prompt = template.replace(/\{\{ref:(\d+)\}\}/g, (_, digits) => {
    const i = Number(digits) - 1;
    if (!nodes[i] || String(i + 1) !== digits) throw new Error('參考圖標記越界：' + digits);
    cited.add(i);
    return '{{Node ' + nodes[i] + '}}';
  });
  if (cited.size !== inputs.length) {
    const missing = inputs.filter((_, i) => !cited.has(i)).map(input => input.taskId);
    throw new Error('掛圖數量不符，提示詞沒有指到這些素材：' + missing.join('、') + '；請重建製作清單');
  }
  if (/\{\{ref:/i.test(prompt)) throw new Error('提示詞和掛圖數量或標記不符，請重建製作清單。');
  return { prompt, fields, nodes };
}

const NODE_FIELDS = ['referenceImageNodes', 'referenceVideoNodes', 'referenceAudioNodes'];

export function checkReferenceNodes(schema, fields, model, verified) {
  const { properties } = schema;
  // A closed params-only schema says nothing about the separate canvas edges.
  const closed = schema.additionalProperties === false && NODE_FIELDS.some(key => key in properties);
  for (const key of NODE_FIELDS) {
    const nodes = fields[key];
    if (!nodes) {
      if (schema.required?.includes(key)) throw new Error(`全能參考模式要求提供 ${key}。`);
      continue;
    }
    const rule = properties[key];
    if (rule === undefined && !closed) {
      // Older image-only plans have no node schema. Never infer input media from output sound.
      if (key === 'referenceImageNodes' && verified?.[key] === undefined) continue;
      if (verified?.model !== model || typeof verified.source !== 'string' || !verified.source.trim() ||
          !Number.isSafeInteger(verified[key]) || verified[key] < 0) {
        throw new Error(`尚未確認 ${model} 全能參考模式支援 ${key}；請核對 get_model，未列出時在 bindings.json 提供 verifiedReferenceLimits。`);
      }
      if (nodes.length > verified[key]) throw new Error(`${key} 共 ${nodes.length} 份，超過核實上限 ${verified[key]}。`);
      continue;
    }
    const acceptsArray = rule === true || rule?.type === 'array' || (rule?.type === undefined &&
      (rule?.items !== undefined || rule?.minItems !== undefined || rule?.maxItems !== undefined));
    if (!acceptsArray || rule.items === false || (rule.items?.type !== undefined && rule.items.type !== 'string')) {
      throw new Error(`全能參考模式不接受 ${key} 節點清單；請核對 get_model。`);
    }
    for (const limit of ['minItems', 'maxItems']) {
      const n = rule[limit];
      if (n !== undefined && (!Number.isSafeInteger(n) || n < 0 || (limit === 'minItems' ? nodes.length < n : nodes.length > n))) {
        throw new Error(`${key} 共 ${nodes.length} 份，不符合全能參考模式的 ${limit}=${n}。`);
      }
    }
  }
}

// Audit a plan against snapshots only. No synthetic node IDs, model calls or price assumptions.
export function checkPromptLength(contract, prompt) {
  const cap = contract?.promptSchema?.maxLength;
  const length = Array.from(prompt).length;
  if (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1 || length > cap))
    throw new Error('提示詞 ' + length + ' 字，不符合 maxLength=' + cap + '；分鏡或精簡後重建。');
  return length;
}

// The offline comparison and both binding paths share the same contract checks.
// Prompt length is still checked again after real node IDs have been substituted.
function acceptsParameter(rule, value) {
  return Boolean(rule && (!rule.enum || rule.enum.includes(value))
    && (rule.const === undefined || rule.const === value)
    && (typeof value !== 'number' || (Number.isFinite(value)
      && !(value < rule.minimum || value > rule.maximum)
      && (rule.type !== 'integer' || Number.isInteger(value)))));
}

// Compare the same values the binder will use. Count and the default
// resolution affect feasibility but are not extra overrides in the request.
export function videoParameters(task, plan, language, props, mode) {
  const errors = [], pending = [];
  const frames = mode === 'first_frame' || mode === 'interpolate';
  const aspect = task.aspect || plan.aspect;
  const ratioField = frames && props.frameRatio ? 'frameRatio' : frames && props.ratio_auto ? 'ratio_auto' : 'ratio';
  const follow = ratioField !== 'ratio' && ['adaptive', 'auto'].find(value =>
    props[ratioField].enum?.includes(value) || props[ratioField].const === value);
  const ratio = follow || aspect;
  const resolution = props.resolution?.default ?? null;
  const details = { ratioField, ratio, resolution };
  const params = { duration: task.duration, [ratioField]: ratio };
  if (!Number.isFinite(task.duration) || task.duration <= 0) errors.push('缺少有效的生成秒數 duration。');
  if (typeof aspect !== 'string' || !aspect.trim()) errors.push('缺少畫幅。');
  if (follow || ratio === 'adaptive') pending.push('從實際首幀核對畫幅 ' + aspect + '。');
  if (resolution == null) pending.push('未列預設解析度。');

  // Legacy merged requests used "off" when nativeAudio was absent.
  const merged = mode === 'reference' && plan.merges?.some(group => group.video === task.id);
  if (props.enableSound && (typeof task.nativeAudio === 'boolean' || merged)) {
    details.enableSound = params.enableSound = task.nativeAudio ? 'on' : 'off';
  } else if (typeof task.nativeAudio === 'boolean') pending.push('聲音設定須另核對。');
  const negative = task.negativePrompts?.[language]?.trim();
  if (negative) {
    const field = ['negativePrompt', 'negative_prompt'].find(key => props[key]);
    if (field) params[field] = negative;
    else errors.push('缺少負面詞欄位。請將必要限制寫成畫面要求，依工具規格調整負面詞後重建清單。');
  }
  const check = (key, value) => {
    if (!acceptsParameter(props[key], value)) errors.push(key + '=' + value + ' 不符合 ' + mode + '。');
  };
  for (const [key, value] of Object.entries(params)) check(key, value);
  if (props.count) check('count', 1);
  if (resolution != null) check('resolution', resolution);
  return { params, details, errors, pending };
}

// Some older plans only carry a template on the merged task. Callers still
// decide which source is mandatory. When both exist neither may silently win.
export function checkReferenceTemplate(entry, inputs, task, language) {
  if (!entry) return;
  if (!Array.isArray(entry.inputs) || entry.inputs.length !== inputs.length
      || inputs.some((input, i) => entry.inputs[i] !== input.taskId)) {
    throw new Error(task.id + ' 的圖號對照與素材順序不一致，請重建製作清單。');
  }
  if (task.referenceTemplates && entry.prompts?.[language] !== task.referenceTemplates[language]) {
    throw new Error(task.id + ' 的合併段與製作清單提示詞模板不一致，請重建製作清單。');
  }
}

function modeOf(inputs) {
  const refs = inputs.filter(x => x.role === 'reference');
  const frames = inputs.filter(x => FRAME_ROLES.includes(x.role));
  if (refs.length && frames.length) throw new Error('專用首尾幀與全能參考不可混用。');
  if (refs.length + frames.length !== inputs.length) throw new Error('未知的影片輸入角色。');
  if (inputs.some(x => !x.taskId || !['image','video','audio'].includes(x.media ?? 'image'))
      || new Set(inputs.map(x => x.taskId)).size !== inputs.length) throw new Error('素材無效或重複。');
  if (frames.length) {
    if (!frames.some(x => x.role === 'first_frame') || frames.some(x => (x.media ?? 'image') !== 'image')
        || new Set(frames.map(x => x.role)).size !== frames.length) throw new Error('首尾幀角色重複、類型錯誤或缺少首幀。');
    return frames.length === 1 ? 'first_frame' : 'interpolate';
  }
  return refs.length ? 'reference' : 'text';
}

function inspect(task, plan, contract, language, bound, verified) {
  const errors = [], pending = [];
  const row = { id: task.id, seconds: task.duration, errors, pending };
  try {
    if (contract?.modality !== 'video' || !contract.model) throw new Error('請核對 get_model 的影片 inputContract。');
    const mode = row.mode = modeOf(task.inputs);
    const intent = row.intent = ['first_frame','text'].includes(mode) ? 'generate' : mode;
    const frames = mode === 'first_frame' || mode === 'interpolate';
    const frame = contract.frameInputSchemas?.[intent];
    const schema = frames ? frame?.properties?.params : contract.parameterSchemas?.[intent];
    // A bare anyOf from get_model can describe both prompt-only and frame
    // params. Check each complete prompt-only alternative, never their union.
    if (mode === 'text' && schema?.anyOf !== undefined) {
      if (!Array.isArray(schema.anyOf) || Object.keys(schema).some(k=>!['anyOf','type','description','title'].includes(k))
          || (schema.type && schema.type !== 'object'))
        throw new Error('純文字生成參數含額外條件，須另核 inputContract。');
      const options = schema.anyOf.filter(s=>s?.properties?.ratio && !s.properties.frameRatio && !s.properties.ratio_auto
        && (!s.type || s.type==='object') && Object.keys(s).every(k=>
          ['type','title','description','properties','required','additionalProperties'].includes(k))
        && (!s.required || (Array.isArray(s.required) && s.required.every(k=>['ratio','duration','count'].includes(k) && s.properties[k]))));
      if (!options.length) throw new Error('未提供獨立的純文字生成參數。');
      const rows = options.map(generate=>inspect(task,plan,{...contract,
        parameterSchemas:{...contract.parameterSchemas,generate}},language,bound,verified));
      const valid = rows.filter(x=>!x.errors.length);
      if (!valid.length) {
        errors.push(...new Set(rows.flatMap(x=>x.errors)));
        return row;
      }
      const result=valid[0];
      result.pending=[...new Set(valid.flatMap(x=>x.pending)), '按實際素材核對純文字生成參數分支。'];
      if (valid.some(x=>x.enableSound!==result.enableSound)) {
        delete result.enableSound;
        result.pending.push('各分支聲音開關不一致。');
      }
      if (valid.some(x=>x.resolution!==result.resolution)) {
        result.resolution=null;
        result.pending.push('各分支預設解析度不同。');
      }
      return result;
    }
    const props = schema?.properties;
    if (!props || (frames && (!frame.properties.startFrameNode || (mode === 'interpolate' && !frame.properties.endFrameNode)
        || (frame.properties.intent?.const && frame.properties.intent.const !== intent))))
      throw new Error('未提供 ' + mode + ' 的 inputContract。');
    const checked = videoParameters(task, plan, language, props, mode);
    Object.assign(row, checked.details);
    errors.push(...checked.errors);
    pending.push(...checked.pending);
    const entry = plan.referenceTemplates?.[task.id];
    const template = entry?.prompts?.[language] ?? task.referenceTemplates?.[language] ?? task.prompts?.[language];
    if (mode === 'reference') {
      const fields = {};
      for (const input of task.inputs) {
        const name = NODE_FIELDS[['image','video','audio'].indexOf(input.media ?? 'image')];
        (fields[name] ??= []).push(input.taskId);
      }
      row.references = Object.fromEntries(Object.entries(fields).map(([k,ids])=>[k,ids.length]));
      for (const k of Object.keys(fields)) {
        if (props[k]?.maxItems === undefined && verified?.[k] === undefined) pending.push('另核 ' + k + ' 支援和上限。');
      }
      checkReferenceNodes(schema, fields, contract.model, verified);
      checkReferenceTemplate(entry, task.inputs, task, language);
      if (!bound) {
        const numbers = new Set(Array.from((template ?? '').matchAll(/\{\{ref:(\d+)\}\}/g), m=>m[1]));
        if ((!entry && !task.referenceTemplates) || numbers.size !== task.inputs.length || task.inputs.some((_,i)=>!numbers.has(String(i+1))))
          errors.push('製作清單缺少完整編號模板。');
        pending.push('綁定真實節點後重查字數與引用。');
      }
    }
    if (contract.promptSchema?.maxLength === undefined) pending.push('未列字數上限。');
    const prompt = bound ?? template;
    if (!prompt?.trim()) errors.push('缺少 ' + language + ' 提示詞。');
    else row.characters = checkPromptLength(contract, prompt);
  } catch (err) { errors.push(err.message); }
  return row;
}

// Binding and route comparison must agree even when only one group needs individual takes.
const individualReason = '樣片驗收或關鍵幀依賴要求逐鏡製作。';
function individualOnlyGroups(plan) {
  const shots = plan.shots ?? [];
  const individual = shots.some(s=>s.keyframeReview)
    ? keyframeGates(plan, new Map(plan.tasks.map(t=>[t.id,t])), new Map()).individual
    : new Set();
  const reviewed = new Set(shots.filter(s=>s.takeReview).map(s=>s.id));
  for (const group of plan.merges ?? []) {
    if (Array.isArray(group.shots) && group.shots.some(s=>reviewed.has(s.id))) individual.add(group.video);
  }
  return individual;
}

export function comparePlans(plan, snapshots, selectedLanguage, {refCap}={}) {
  if (refCap!==undefined && (!Number.isSafeInteger(refCap) || refCap<1))
    throw new Error('自訂參考圖上限須填正整數。');
  const language = selectedLanguage || plan.languages?.[0];
  const list = Array.isArray(snapshots) ? snapshots : snapshots?.models ?? [snapshots];
  const models = list.map(x => x?.inputContract ?? x).filter(x => x?.modality === 'video' && x.model);
  if (!models.length) throw new Error('缺少 get_model 的影片 inputContract。');
  if (!language || !plan.shots?.length || !Array.isArray(plan.tasks)) throw new Error('缺少製作清單或語言。');
  const tasks = new Map(plan.tasks.map(x => [x.id,x]));
  const shots = new Map(plan.shots.map((x,i)=>[x.id,i]));
  if (tasks.size !== plan.tasks.length || shots.size !== plan.shots.length ||
      [...tasks.keys(),...shots.keys()].some(id=>typeof id!=='string'||!id.trim()))
    throw new Error('任務或鏡號重複或缺失。');
  const generated = t=>['video_i2v','video_t2v'].includes(t?.kind);
  const byVideo = new Map(), groups = new Map(), covered = new Map();
  const individualGroups = individualOnlyGroups(plan);
  for (const shot of plan.shots) {
    const task = tasks.get(shot.video);
    if ((!generated(task) && task?.kind!=='still_post') || byVideo.has(shot.video))
      throw new Error('鏡頭任務遺失或重複：'+shot.id);
    byVideo.set(shot.video,shot);
  }
  const groupIds = new Set();
  for (const group of plan.merges ?? []) {
    if (!Array.isArray(group.shots) || group.shots.length<2 || !generated(tasks.get(group.video)) ||
        !group.id || groupIds.has(group.id) || groups.has(group.video) || byVideo.has(group.video))
      throw new Error('缺少合併段成員或任務，或編號重複。');
    groups.set(group.video,group);
    groupIds.add(group.id);
    for (const [i,shot] of group.shots.entries()) {
      if (!shots.has(shot.id) || covered.has(shot.id) || shots.get(shot.id)!==shots.get(group.shots[0].id)+i ||
          !generated(tasks.get(plan.shots[shots.get(shot.id)].video)))
        throw new Error('合併段鏡號未知、重複、不連續或含後製：' + shot.id);
      covered.set(shot.id,group.video);
    }
  }
  // Only mandatory inputs. A reused excerpt points to the chosen take, not to
  // both a separate render and a merged version of the same shot.
  // The contract and authored task stay fixed while the selected source take varies.
  const checks=new Map();
  function route(contract, use = new Map()) {
    const roots=new Set(), images=new Set(), seen=new Map(), missing=new Set(), visiting=new Set(), post=[];
    const resolveId = id=>use.get(byVideo.get(id)?.id) ?? id;
    function visit(source) {
      const id=resolveId(source);
      if (seen.has(id)) return seen.get(id);
      if (visiting.has(id)) throw new Error('製作依賴成環：'+id);
      const t=tasks.get(id);
      if (!t) { missing.add(id); return false; }
      visiting.add(id);
      if (['image','image_edit'].includes(t.kind)) images.add(id);
      if (generated(t)) roots.add(id);
      let ready=true;
      for (const input of t.inputs ?? []) if (!visit(input.taskId)) ready=false;
      visiting.delete(id);
      seen.set(id,ready);
      return ready;
    }
    for (const shot of plan.shots) {
      if (tasks.get(shot.video).kind==='still_post') post.push(shot.video);
      visit(shot.video);
    }
    const rows = Array.from(roots,id=>{
      if (!checks.has(id)) checks.set(id,inspect(tasks.get(id),plan,contract,language));
      const check=checks.get(id), row={...check,errors:[...check.errors],pending:[...check.pending]},group=groups.get(id);
      // A planning limit may tighten, never relax a model constraint. Count only
      // bound reference images. Start/end frames belong to a separate mode.
      if (refCap!==undefined && row.references?.referenceImageNodes>refCap) {
        const subject=group?.id??byVideo.get(id).id;
        row.refOverflow=subject+' 參考圖 '+row.references.referenceImageNodes+' 張超過自訂 '+refCap+' 張，請回源稿選必要參考並重新編譯。';
        row.errors.push(row.refOverflow);
      }
      if (group) row.pending.push(language==='en' ?
        'Check support for cuts within a multi-shot reference clip. References alone do not confirm this.' :
        '多鏡參考能否在段內按詞切鏡，需按當前模式核實。');
      if (!seen.get(id)) row.errors.push('缺少上游素材任務。');
      if (group && individualGroups.has(id)) row.errors.push(individualReason);
      return row;
    });
    return {required:[...seen.keys()],seconds:rows.every(x=>Number.isFinite(x.seconds) && x.seconds>0) ? rows.reduce((s,x)=>s+x.seconds,0) : null,
      newImages:images.size, missing:[...missing], post, blocked:rows.filter(x=>x.errors.length).length, tasks:rows};
  }
  function summarize(r) {
    if (r.missing.length || r.blocked || r.seconds===null) return null;
    const ids=r.tasks.map(t=>t.id);
    return {
      groups:ids.filter(id=>groups.has(id)).map(id=>groups.get(id).id),
      singles:ids.filter(id=>byVideo.has(id)).map(id=>byVideo.get(id).id),
      required:r.required, post:r.post, seconds:r.seconds, newImages:r.newImages, videos:r.tasks.length,
      maxRetrySeconds:r.tasks.reduce((n,t)=>Math.max(n,t.seconds),0),
      pending:[...new Set(r.tasks.flatMap(t=>t.pending))]
    };
  }
  return {run:false,price:null,language,models:models.map(c=>{
    checks.clear();
    const individual=route(c), result={model:c.model,individual,retryOptions:[],retryTiers:[]};
    // A grouped generation can hide an invalid solo take. Re-evaluate all roots
    // without substitutions, including the assets unique to the fallback.
    const solo=summarize(individual);
    result.individualOnly=solo && !solo.groups.length ? solo : null;
    if (!covered.size) return {...result,suggestion:solo};
    const merged=result.merged=route(c,covered);
    const valid=new Set(merged.tasks.filter(t=>!t.errors.length).map(t=>t.id));
    const failed=new Set(individual.tasks.filter(t=>t.errors.length).map(t=>t.id));
    const use=new Map(), keep=new Map(), replaced=[];
    for (const group of plan.merges) {
      if (!valid.has(group.video)) continue;
      for (const s of group.shots) keep.set(s.id,group.video);
      if (!group.shots.some(s=>failed.has(plan.shots[shots.get(s.id)].video))) continue;
      replaced.push(group.id);
      for (const s of group.shots) use.set(s.id,group.video);
    }
    if (use.size) result.fallback={replaced,...route(c,use)};
    // Honour the authored edit where feasible. Do not silently choose a different model or charge.
    const chosen=keep.size===covered.size ? merged : keep.size ? route(c,keep) : individual;
    const base=result.suggestion=summarize(chosen);
    if (!base) return result;
    // One group at a time, before ordering anything. A different route may need
    // different source images, or may be impossible even though the group works.
    const selected=new Map(chosen.tasks.map(t=>[t.id,t.seconds]));
    for (const group of plan.merges) {
      if (keep.get(group.shots[0].id)!==group.video) continue;
      const split=new Map(keep);
      for (const s of group.shots) split.delete(s.id);
      let alternative;
      try { alternative=split.size ? route(c,split) : individual; }
      catch (e) {
        if (e.message.startsWith('製作依賴成環：')) continue;
        throw e;
      }
      const totals=summarize(alternative);
      if (!totals || totals.groups.includes(group.id)) continue;
      const seconds=new Map(alternative.tasks.map(t=>[t.id,t.seconds]));
      const members=group.shots.map(s=>plan.shots[shots.get(s.id)].video);
      if (!members.every(id=>seconds.has(id))) continue;
      result.retryOptions.push({group:group.id,groupSeconds:selected.get(group.video),
        largestSingleSeconds:Math.max(...members.map(id=>seconds.get(id))),
        deltaVideos:totals.videos-base.videos,deltaSeconds:totals.seconds-base.seconds,
        deltaNewImages:totals.newImages-base.newImages,maxRetrySeconds:totals.maxRetrySeconds,
        pending:totals.pending});
    }
    // To reduce the largest single retry every group tied at that peak
    // must be split. Revisit the DAG as a whole rather than adding deltas.
    // Existing singles are not regrouped and no new edit is invented.
    const reduced=new Map(keep);
    let peak=base.maxRetrySeconds;
    while (reduced.size) {
      const longest=plan.merges.filter(g=>reduced.has(g.shots[0].id)&&selected.get(g.video)===peak);
      if (!longest.length) break;
      for(const g of longest) for(const s of g.shots) reduced.delete(s.id);
      let next;
      try { next=summarize(reduced.size?route(c,reduced):individual); }
      catch (e) {
        if (e.message.startsWith('製作依賴成環：')) break;
        throw e;
      }
      if (!next || next.maxRetrySeconds>=peak) break;
      result.retryTiers.push(next);
      peak=next.maxRetrySeconds;
    }
    return result;
  }) };
}

export function checkMergeBinding(plan, taskId) {
  if (!plan.merges?.some(g=>g.video===taskId)) return;
  if (plan.mergeAssumption)
    throw new Error('多鏡試排不能綁定。請改用逐鏡，或核實參考上限和切鏡支援後重建。');
  if (individualOnlyGroups(plan).has(taskId)) throw new Error(individualReason);
}

export function prepare(plan, target, bindings, selectedLanguage) {
  const group = plan.merges?.find(item => item.id === target);
  const taskId = group ? group.video : target;
  checkMergeBinding(plan,taskId);
  const task = plan.tasks?.find(item => item.id === taskId);
  if (!task) throw new Error('製作清單找不到任務 ' + target);
  const language = selectedLanguage || plan.languages?.[0];
  const entry = plan.referenceTemplates?.[taskId];
  const isImage = task.kind === 'image' || task.kind === 'image_edit';
  const isVideo = task.kind === 'video_i2v' || task.kind === 'video_t2v';
  if (!isImage && !isVideo) throw new Error(taskId + ' 不是圖片或影片生成任務（' + task.kind + '）');
  // 圖片的每個附件都編號；影片的專用首尾幀走自己的欄位，只有參考圖編號
  const numberedInputs = task.inputs.filter(input => isImage || input.role === 'reference');
  if (numberedInputs.length && !entry) {
    throw new Error(taskId + ' 的提示詞沒有圖號（參考圖模式是「文字」）。LibTV 要用節點指名每張圖，請把 ref_mode／video_ref_mode 改成「混合」或「參考圖」後重建清單');
  }
  checkReferenceTemplate(entry, numberedInputs, task, language);
  const prompts = entry ? entry.prompts : task.prompts;
  const template = prompts?.[language];
  if (typeof template !== 'string' || !template.trim()) throw new Error(taskId + ' 缺少指定語言的提示詞：' + language);
  const frameNodes = Object.fromEntries(isVideo ? task.inputs.filter(input => FRAME_ROLES.includes(input.role))
    .map(input => [input.role, nodeOf(bindings, input.taskId)]) : []);
  if (frameNodes.first_frame && frameNodes.first_frame === frameNodes.last_frame) {
    throw new Error('首尾幀綁定到相同節點，請核對各幀。');
  }
  const { prompt, fields, nodes } = bindReferences(numberedInputs, template, bindings, frameNodes);
  const negative = task.negativePrompts?.[language]?.trim();
  if (isVideo && bindings.inputContract) {
    const report = inspect(task, plan, bindings.inputContract, language, prompt, bindings.verifiedReferenceLimits);
    if (report.errors.length) throw new Error(taskId + '：' + report.errors.join(' '));
  } else if (isImage && bindings.inputContract?.modality === 'image') checkPromptLength(bindings.inputContract, prompt);
  let ref = 0;
  return {
    taskId, kind: task.kind, language, prompt,
    // 參考影片、聲音標上 media，接上畫布時選對節點種類
    inputs: task.inputs.map(input => ({ taskId: input.taskId, role: input.role, ...(input.media ? { media: input.media } : {}),
      ...(isImage || input.role === 'reference' ? { node: nodes[ref], ref: ++ref } : {}),
      ...(FRAME_ROLES.includes(input.role) && isVideo ? { node: frameNodes[input.role] } : {}) })),
    ...fields,
    ...(Object.keys(frameNodes).length ? { frameNodes } : {}),
    ...(negative ? { negativePrompt: negative } : {}),
    ...(task.duration ? { duration: task.duration } : {}),
    aspect: task.aspect || plan.aspect,
    ...(task.optionalReferences?.length ? { optionalReferencesIgnored: task.optionalReferences.map(ref => ref.taskId) } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    const [planPath, target, bindingsPath, ...args] = process.argv.slice(2);
    const usage='用法：node prepare_libtv_prompt.mjs <plan.json> <任務ID或合併組號> <bindings.json> 或 <plan.json> --compare <models.json> [--lang en|zh] [--ref-cap images]';
    if (!planPath || !target || !bindingsPath) throw new Error(usage);
    let language,refCap;
    for(let i=0;i<args.length;i+=2){
      const flag=args[i],value=args[i+1];
      if(flag==='--lang' && !language && ['en','zh'].includes(value)) language=value;
      else if(target==='--compare' && flag==='--ref-cap' && refCap===undefined && /^[1-9]\d*$/u.test(value)) refCap=Number(value);
      else throw new Error(usage);
    }
    const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    const plan = read(planPath), data = read(bindingsPath);
    const result = target === '--compare' ? comparePlans(plan, data, language,{refCap}) : prepare(plan, target, data, language);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
