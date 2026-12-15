#!/usr/bin/env node
// Bind one production-plan task's numbered references to LibTV canvas nodes, offline.
// {{ref:N}} indexes the full reference list, not the per-media arrays sent to LibTV.
// Model-specific request fields (intent, frame roles, params) come from LibTV get_model, not from here.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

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

export function prepare(plan, target, bindings, selectedLanguage) {
  const group = plan.merges?.find(item => item.id === target);
  const taskId = group ? group.video : target;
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
  if (entry && (entry.inputs.length !== numberedInputs.length || entry.inputs.some((id, i) => id !== numberedInputs[i].taskId))) {
    throw new Error(taskId + ' 的圖號對照和任務輸入不一致，請重建製作清單');
  }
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
    if (!planPath || !target || !bindingsPath || (args.length && !(args.length === 2 && args[0] === '--lang' && ['en', 'zh'].includes(args[1])))) {
      throw new Error('用法：node prepare_libtv_prompt.mjs <plan.json> <任務ID或合併組號> <bindings.json> [--lang en|zh]');
    }
    const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    console.log(JSON.stringify(prepare(read(planPath), target, read(bindingsPath), args[1]), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
