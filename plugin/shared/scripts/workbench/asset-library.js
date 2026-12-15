function assetElementId(id) {
  return 'asset-' + encodeURIComponent(id);
}

function assetLink(id, label, className) {
  const anchor = el('a', label, className);
  const target = new URLSearchParams({ asset: id });
  if (workbook.episodes) target.set('episode', data.episode);
  anchor.href = '#' + target;
  anchor.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    revealAsset(id);
  });
  return anchor;
}

function assetStatus(asset) {
  if (asset.image) return '已綁定圖片';
  if (asset.kind === 'solid_frame') return '剪輯色底';
  if (asset.kind === 'extract_last_frame') return '待從影片抽幀';
  if (asset.kind === 'crop_grid_cell') return '待裁切九宮格第 ' + asset.cell + ' 格';
  return '未綁定圖片';
}

function assetUsageSummary(usage) {
  if (!usage) return '';
  const modes = { image: '圖片參考', text: '文字描述', post: '後製', spare: '備用',
    source: '製圖來源', optional: '可選參考', unassigned: '待分配' };
  return modes[usage.mode] + ' · 單鏡 ' + usage.shots.length + ' · 合併段 ' + usage.merges.length;
}

function assetRow(asset) {
  const row = el('details', null, 'asset-row');
  row.id = assetElementId(asset.id);
  const summary = el('summary');
  const label = el('span', null, 'asset-label');
  label.append(el('strong', asset.label));
  if (asset.name) label.append(el('span', asset.name, 'muted'));
  const usage = data.assetUsage?.[asset.id];
  if (usage) label.append(el('span', assetUsageSummary(usage), 'muted'));
  const status = el('span', assetStatus(asset), 'asset-status');
  if (asset.image) status.dataset.bound = '';
  summary.append(label, status);
  row.append(summary);

  const body = el('div', null, 'asset-body');
  if (usage) {
    body.append(el('p', '本集規劃 · ' + assetUsageSummary(usage) + ' · 合計 ' + usage.count + ' 個影片任務'));
    const uses = el('div', null, 'asset-usage');
    for (const id of [...usage.shots, ...usage.merges]) {
      const shot = data.shots.find(s => s.id === id || s.prompts.some(p => p.task.id === id + ':merged-video'));
      if (!shot) continue;
      const jump = button(id, () => {
        pickShot(shot);
        state.prompt = Math.max(0, shot.prompts.findIndex(p => p.task.id === id + ':merged-video'));
        state.promptSource = 'storyboard';
        state.detail = 'prompt';
        showDetail();
        selectView('shots');
        get('shot-heading').focus();
      }, 'button');
      jump.dataset.task = id;
      uses.append(jump);
    }
    body.append(uses);
    if (usage.consumers.length) body.append(el('p', '製圖來源 → ' + usage.consumers.join('、')));
    if (usage.optional.length) body.append(el('p', '可選附件（未計入） · ' + usage.optional.join('、')));
  }
  const tools = el('div', null, 'asset-tools');
  if (asset.aspect) tools.append(el('span', '画幅 ' + asset.aspect, 'muted'));
  if (asset.edition) tools.append(el('span', '適用 ' + asset.edition, 'muted'));
  if (asset.image) tools.append(link('打开原图 ↗', asset.image, 'button'));
  if (asset.shot) {
    tools.append(button('返回 ' + asset.shot, () => {
      pickShot(data.shots.find(({ id }) => id === asset.shot));
      selectView('shots');
      get('shot-heading').scrollIntoView({ block: 'start' });
      get('shot-heading').focus({ preventScroll: true });
    }, 'button'));
  }
  if (tools.childElementCount) body.append(tools);
  if (asset.image) {
    const image = el('img');
    image.alt = asset.label;
    image.loading = 'lazy';
    image.src = asset.image;
    body.append(image);
  }
  if (asset.color) body.append(el('p', '色值 ' + asset.color));
  if (asset.design) body.append(el('p', asset.design));
  if (asset.instructions) body.append(el('p', asset.instructions));
  references(body, asset.inputs);

  for (const lang of data.languages) {
    const prompt = asset.prompts?.[lang];
    if (!prompt) continue;
    const text = el('pre', prompt, 'prompt-text');
    text.tabIndex = 0;
    const bar = el('div', null, 'asset-tools');
    bar.append(el('h3', data.languages.length > 1 ? '提示詞 · ' + (languageName[lang] || lang) : '提示词'),
      button('复制提示词', (event) => copyPrompt(prompt, event.currentTarget, text), 'button'));
    body.append(bar, text);
    if (asset.negatives?.[lang]) body.append(el('h3', '負面提示詞'), el('pre', asset.negatives[lang], 'prompt-text'));
  }
  row.append(body);
  return row;
}
