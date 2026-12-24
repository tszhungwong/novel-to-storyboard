#!/usr/bin/env node
// Assemble generate_video arguments offline from a compiled group and the current LibTV model contract.
import fs from 'node:fs';
import {
  bindReferences, checkMergeBinding, checkPromptLength,
  checkReferenceNodes, checkReferenceTemplate, videoParameters,
} from './prepare_libtv_prompt.mjs';

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('缺少 ' + name);
  return value.trim();
}

function prepare(plan, groupId, bindings, selectedLanguage) {
  const group = plan.merges?.find(item => item.id === groupId);
  if (!group) throw new Error('製作清單找不到合併段 ' + groupId);
  checkMergeBinding(plan,group.video);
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
  checkReferenceTemplate(entry, task.inputs, task, language);
  const { prompt, fields } = bindReferences(task.inputs, template, bindings);
  checkPromptLength(contract, prompt);
  checkReferenceNodes(schema, fields, model, bindings.verifiedReferenceLimits);
  const { params, errors } = videoParameters(task, plan, language, properties, 'reference');
  if (errors.length) throw new Error('請核對 get_model 及本組的生成規格。' + errors.join(' '));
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
