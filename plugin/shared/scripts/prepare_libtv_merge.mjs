#!/usr/bin/env node
// Assemble generate_video arguments offline from a compiled group and the current LibTV model contract.
import fs from 'node:fs';
import { bindReferences } from './prepare_libtv_prompt.mjs';

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('缺少 ' + name);
  return value.trim();
}

function checkParameter(properties, name, value) {
  const rule = properties[name];
  if (!rule || (rule.enum && !rule.enum.includes(value)) ||
      (typeof value === 'number' && (!Number.isFinite(value) || value < rule.minimum || value > rule.maximum ||
        (rule.type === 'integer' && !Number.isInteger(value))))) {
    throw new Error(`全能參考模式不接受 ${name}=${value}；請核對 get_model 及本組的生成規格。`);
  }
}

const NODE_FIELDS = ['referenceImageNodes', 'referenceVideoNodes', 'referenceAudioNodes'];

function checkReferenceNodes(schema, fields, model, verified) {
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

function prepare(plan, groupId, bindings, selectedLanguage) {
  const group = plan.merges?.find(item => item.id === groupId);
  if (!group) throw new Error('製作清單找不到合併段 ' + groupId);
  const task = plan.tasks.find(item => item.id === group.video);
  if (!task?.inputs?.length || task.inputs.some(input => input.role !== 'reference')) {
    throw new Error('請重建合併製作清單；合併影片的每張輸入都須為 reference。');
  }
  const contract = bindings.inputContract;
  const schema = contract?.parameterSchemas?.reference;
  const properties = schema?.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties) || contract.modality !== 'video') {
    throw new Error('請提供 get_model 回傳且支援全能參考影片的 inputContract。');
  }
  const model = requireText(contract.model, 'inputContract.model');
  const projectId = requireText(bindings.projectId, 'projectId');
  const idempotencyKey = requireText(bindings.idempotencyKey, 'idempotencyKey');
  const language = selectedLanguage || plan.languages?.[0];
  const template = task.referenceTemplates?.[language];
  if (!template) throw new Error('合併段缺少指定語言的參考提示詞：' + language);
  const entry = plan.referenceTemplates?.[group.video];
  if (entry && (entry.inputs.length !== task.inputs.length || entry.inputs.some((id,i) => id !== task.inputs[i].taskId)
      || entry.prompts[language] !== template)) {
    throw new Error('合併段與製作清單的素材順序或提示詞不一致，請重建清單。');
  }
  const { prompt, fields } = bindReferences(task.inputs, template, bindings);
  checkReferenceNodes(schema, fields, model, bindings.verifiedReferenceLimits);
  const params = { duration: task.duration, ratio: task.aspect || plan.aspect };
  if (!Number.isFinite(params.duration) || params.duration <= 0 || typeof params.ratio !== 'string' || !params.ratio.trim()) {
    throw new Error('合併製作清單缺少生成秒數或畫幅。');
  }
  if (properties.enableSound) params.enableSound = task.nativeAudio ? 'on' : 'off';
  const negative = task.negativePrompts?.[language]?.trim();
  if (negative) {
    const field = ['negativePrompt', 'negative_prompt'].find(key => properties[key]);
    if (!field) throw new Error('此模型的參考模式缺少負面詞欄位；請將必要限制寫成畫面要求，依工具規格調整負面詞後重建清單。');
    params[field] = negative;
  }
  for (const [key, value] of Object.entries(params)) checkParameter(properties, key, value);
  return { projectId, idempotencyKey, name: plan.episode + ' ' + groupId, model, intent: 'reference',
    ...fields, prompt, params, run: false };
}

try {
  const [planPath, groupId, bindingsPath, ...args] = process.argv.slice(2);
  if (!planPath || !groupId || !bindingsPath || (args.length && !(args.length === 2 && args[0] === '--lang' && ['en', 'zh'].includes(args[1])))) {
    throw new Error('用法：node prepare_libtv_merge.mjs <plan.json> <groupId> <bindings.json> [--lang en|zh]');
  }
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  console.log(JSON.stringify(prepare(read(planPath), groupId, read(bindingsPath), args[1]), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
