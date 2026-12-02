#!/usr/bin/env node
// Assemble generate_video arguments offline from a compiled group and the current LibTV model contract.
import fs from 'node:fs';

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

function prepare(plan, groupId, bindings, selectedLanguage) {
  const group = plan.merges?.find(item => item.id === groupId);
  if (!group) throw new Error('製作清單找不到合併段 ' + groupId);
  const task = plan.tasks.find(item => item.id === group.video);
  if (!task?.inputs?.length || task.inputs.some(input => input.role !== 'reference')) {
    throw new Error('請重建合併製作清單；合併影片的每張輸入都須為 reference。');
  }
  const contract = bindings.inputContract;
  const properties = contract?.parameterSchemas?.reference?.properties;
  if (!properties || contract.modality !== 'video') throw new Error('請提供 get_model 回傳且支援全能參考影片的 inputContract。');
  const model = requireText(contract.model, 'inputContract.model');
  const projectId = requireText(bindings.projectId, 'projectId');
  const idempotencyKey = requireText(bindings.idempotencyKey, 'idempotencyKey');
  const language = selectedLanguage || plan.languages?.[0];
  const template = task.referenceTemplates?.[language];
  if (!template) throw new Error('合併段缺少指定語言的參考提示詞：' + language);
  if (/\{\{Node\s/i.test(template)) throw new Error('來源提示詞含有未經綁定的 Node；請從分鏡移除手填節點。');

  const nodes = task.inputs.map(({ taskId }) => {
    const id = requireText(bindings.nodes?.[taskId], '節點綁定 ' + taskId);
    if (/[\s{}]/u.test(id)) throw new Error('請填入畫布讀回的圖片節點 ID：' + taskId);
    return id;
  });
  if (new Set(nodes).size !== nodes.length) throw new Error('不同參考圖綁定到相同節點，請核對每張圖的用途。');
  const seen = new Set();
  const prompt = template.replace(/\{\{ref:(\d+)\}\}/g, (_, digits) => {
    const i = Number(digits) - 1;
    if (!nodes[i] || String(i + 1) !== digits || seen.has(i)) throw new Error('參考圖標記重複或越界：' + digits);
    seen.add(i);
    return '{{Node ' + nodes[i] + '}}';
  });
  if (seen.size !== nodes.length || /\{\{ref:/i.test(prompt)) throw new Error('提示詞和掛圖數量或標記不符，請重建製作清單。');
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
    referenceImageNodes: nodes, prompt, params, run: false };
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
