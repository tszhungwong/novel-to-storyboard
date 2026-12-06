import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const wording = value => typeof value === 'string' ? value : Object.values(value || {}).filter(Boolean).join(' / ');

/** Display the exact local files and prompt produced by the normal submission path. */
export function previewImageInputs(runDir, task, request) {
  if (!request) throw new Error('此任務缺少可預覽的圖片提示詞');
  const digest = createHash('sha256').update(JSON.stringify([task.id, request])).digest('hex');
  const dir = path.join(runDir, 'previews');
  const file = path.join(dir, digest + '.html');
  const cards = request.attachments.map((input, index) => {
    const url = escape(pathToFileURL(input.file).href);
    const label = escape(input.taskId);
    return `<figure><a href="${url}"><img src="${url}" alt="${label}"></a><figcaption><strong>${index + 1}. ${label}</strong><br>${escape(input.role)} · ${escape(path.basename(input.file))}</figcaption>` +
      (input.use ? `<p>用途　${escape(wording(input.use))}</p>` : '') +
      (input.ignore ? `<p>忽略　${escape(wording(input.ignore))}</p>` : '') + '</figure>';
  }).join('\n');
  const html = `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>${escape(task.label || task.id)}</title>
<style>body{font:16px system-ui;margin:2rem}main{display:flex;flex-wrap:wrap;gap:1rem}figure{width:18rem;margin:0}img{width:100%;height:12rem;object-fit:contain}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>
<h1>${escape(task.label || task.id)}</h1><main>${cards}</main><h2>送件提示詞</h2><pre>${escape(request.prompt)}</pre></html>`;
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(file)) {
    const temp = path.join(dir, randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temp, html, {flag: 'wx'});
      fs.renameSync(temp, file);
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  return { taskId: task.id, file, prompt: request.prompt, attachments: request.attachments };
}
