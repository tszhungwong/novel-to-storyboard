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

function revealAsset(id) {
  if (!libraryById.has(id)) return;
  if (get('document').hidden || !get('asset-search')) selectView('asset-library');
  const row = get(assetElementId(id));
  if (row.hidden || row.closest('section').hidden) {
    get('asset-group-all').click();
    const search = get('asset-search');
    search.value = '';
    search.dispatchEvent(new Event('input'));
  }
  row.open = true;
  row.scrollIntoView({ block: 'start' });
  row.querySelector('summary').focus({ preventScroll: true });
}

function assetStatus(asset) {
  if (asset.image) return '已綁定圖片';
  if (asset.kind === 'solid_frame') return '剪輯色底';
  if (asset.kind === 'extract_last_frame') return '待從影片抽幀';
  if (asset.kind === 'crop_grid_cell') return '待裁切九宮格第 ' + asset.cell + ' 格';
  return '未綁定圖片';
}

function assetRow(asset) {
  const row = el('details', null, 'asset-row');
  row.id = assetElementId(asset.id);
  const summary = el('summary');
  const label = el('span', null, 'asset-label');
  label.append(el('strong', asset.label));
  if (asset.name) label.append(el('span', asset.name, 'muted'));
  const status = el('span', assetStatus(asset), 'asset-status');
  if (asset.image) status.dataset.bound = '';
  summary.append(label, status);
  row.append(summary);

  const body = el('div', null, 'asset-body');
  const tools = el('div', null, 'asset-tools');
  if (asset.aspect) tools.append(el('span', '畫幅 ' + asset.aspect, 'muted'));
  if (asset.edition) tools.append(el('span', '適用 ' + asset.edition, 'muted'));
  if (asset.image) tools.append(link('開啟原圖 ↗', asset.image, 'button'));
  if (asset.shot) {
    tools.append(button('回到 ' + asset.shot, () => {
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
    bar.append(el('h3', data.languages.length > 1 ? '提示詞 · ' + (languageName[lang] || lang) : '提示詞'),
      button('複製提示詞', (event) => copyPrompt(prompt, event.currentTarget, text), 'button'));
    body.append(bar, text);
    if (asset.negatives?.[lang]) body.append(el('h3', '負面提示詞'), el('pre', asset.negatives[lang], 'prompt-text'));
  }
  row.append(body);
  return row;
}

function showAssetLibrary(article) {
  const header = el('header', null, 'reader-header');
  header.append(el('h1', workbook.episodes ? '資產素材｜' + data.episode : '資產素材'));
  const search = el('input');
  search.id = 'asset-search';
  search.type = 'search';
  search.placeholder = '搜尋素材名稱、編號或鏡號';
  search.setAttribute('aria-label', search.placeholder);
  header.append(search);
  const empty = el('p', '沒有符合的素材。', 'muted');
  empty.setAttribute('role', 'status');
  const filters = el('div', null, 'asset-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '素材類別');
  article.append(header, filters, empty);

  const sections = [
    ['共用資產', ['asset']],
    ['機位背景', ['setup']],
    ['本集參考素材', ['episode_asset']],
    ['鏡頭關鍵幀', ['first_frame', 'last_frame', 'keyframe']],
  ].filter(([, stages]) => data.library.some(asset => stages.includes(asset.stage))).map(([label, stages]) => {
    const assets = data.library.filter((asset) => stages.includes(asset.stage));
    const section = el('section', null, 'asset-section');
    section.append(el('h2', label));
    const rows = assets.map((asset) => {
      const row = assetRow(asset);
      section.append(row);
      return { row, key: [asset.label, asset.name, asset.shot].filter(Boolean).join(' ').toLowerCase() };
    });
    article.append(section);
    return { label, section, rows };
  });
  let selected = 'all';
  for (const [key, label, total] of [
    ['all', '全部', data.library.length],
    ...sections.map(({ label, rows }) => [label, label, rows.length]),
  ]) {
    const control = button(label + ' ' + total, () => {
      selected = key;
      for (const filter of filters.children) filter.setAttribute('aria-pressed', String(filter === control));
      filterAssets();
    }, 'button');
    if (key === 'all') control.id = 'asset-group-all';
    control.setAttribute('aria-pressed', String(key === selected));
    filters.append(control);
  }

  function filterAssets() {
    const terms = search.value.trim().toLowerCase().split(/\s+/u);
    for (const { label, section, rows } of sections) {
      for (const { row, key } of rows) row.hidden = !terms.every((term) => key.includes(term));
      section.hidden = (selected !== 'all' && selected !== label) || rows.every(({ row }) => row.hidden);
    }
    empty.hidden = sections.some(({ section }) => !section.hidden);
  }
  search.addEventListener('input', filterAssets);
  filterAssets();
}
