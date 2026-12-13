'use strict';

const workbook = JSON.parse(document.getElementById('data').textContent);
const get = (id) => document.getElementById(id);
const episodes = new Map((workbook.episodes || [workbook]).map((entry) => [entry.episode, entry]));
function route() { return new URLSearchParams(location.hash.slice(1)); }
function episodeData(id) {
  const entry = episodes.get(id) || episodes.values().next().value;
  if (!workbook.sharedAssets) return entry;
  const common = workbook.sharedAssets.flatMap((variants) => {
    const variant = variants.find(({ episodes }) => episodes.includes(entry.episode));
    if (!variant) return [];
    return [variants.length === 1 ? variant.item : { ...variant.item, edition: variant.episodes.join('、') }];
  });
  const local = entry.library.map((item) => item.stage === 'asset' ? { ...item, stage: 'episode_asset' } : item);
  return { ...entry, library: [...common, ...local] };
}
let data = episodeData(route().get('episode'));
let libraryById = new Map(data.library.map((asset) => [asset.id, asset]));
const clip = get('clip');
const seek = get('seek');
const detail = get('detail');
const shotList = get('shot-list');
const takeSelect = get('take');
const state = { shot: data.shots.find((item) => item.id === data.openShot), take: 0, detail: 'assets',
  promptSource: 'storyboard', prompt: 0, lang: data.languages[0], time: 0, view: 'shots' };
const bibliography = { first_frame: '首幀', last_frame: '尾幀', reference: '參考素材', source: '來源素材', grid: '場景九宮格' };
const languageName = { zh: '中文', en: 'English' };
const value = (value) => typeof value === 'string' ? value : value?.[state.lang] || Object.values(value || {})[0] || '';

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, onClick, className) {
  const control = el('button', label, className);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

function link(label, url, className) {
  const a = el('a', label, className);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function clock(seconds) {
  const centiseconds = Math.round((seconds || 0) * 100);
  const pad = (v) => String(v).padStart(2, '0');
  return pad(Math.floor(centiseconds / 6000)) + ':' + pad(Math.floor(centiseconds / 100) % 60) + '.' + pad(centiseconds % 100);
}

let toastTimer;
function notify(message) {
  const toast = get('feedback');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
}

const activeTake = () => state.shot?.takes[state.take];
const reviewLabels = {
  pass: ['已通過', 'pass'],
  fail: ['未通過', 'fail'],
  missing: ['未通過', 'fail'],
  unreviewed: ['待驗', 'pending'],
};
function pickShot(shot, scroll = false, focus = false) {
  if (!shot) return;
  if(!animating) stopPreview();
  state.shot = shot;
  state.take = 0;
  state.prompt = 0;
  showList(scroll);
  if (focus) shotList.querySelector('[aria-current]')?.focus({ preventScroll: true });
  showShot();
}

function showShot() {
  const shot = state.shot;
  if (!shot) return;
  get('shot-heading').textContent = shot.id + ' ' + shot.title;
  get('shot-meta').textContent = [shot.sceneName, shot.size, shot.angle, shot.camera, shot.duration + ' 秒成片'].filter(Boolean).join(' · ');
  get('frame-shortcuts').replaceChildren(...frameAssetLinks(shot));
  const index = data.shots.indexOf(shot);
  get('previous').disabled = index <= 0;
  get('next').disabled = index >= data.shots.length - 1;
  takeSelect.replaceChildren(...shot.takes.map((take, i) => new Option(take.label, i)));
  takeSelect.hidden = !shot.takes.length;
  takeSelect.value = state.take;
  showTake();
}

function showTake() {
  const take = activeTake();
  state.time = 0;
  state.promptSource = take?.submission ? 'submission' : 'storyboard';
  clip.pause();
  clip.removeAttribute('src');
  clip.removeAttribute('poster');
  const status = get('take-status');
  status.textContent = status.dataset.state = take ? (take.clip ? take.status : '待補試片') : '待製作';
  const empty = get('no-clip');
  empty.querySelector('b').textContent = take ? '找不到這條試片' : '這鏡目前沒有影片';
  empty.querySelector('p').textContent = take ? '請確認工作台附件的位置。' : '可先查看素材與提示詞。';
  clip.hidden = !take?.clip;
  empty.hidden = !!take?.clip;
  if (take?.clip) {
    if (take.poster) clip.poster = take.poster;
    clip.src = take.clip;
  }
  clip.load();
  showTimeline();
  renderMonitor();
  showDetail();
  detail.scrollTop = 0;
}

function clipDuration() {
  return (Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : activeTake()?.duration) || 0;
}

function jump(seconds) {
  if (!activeTake()) return;
  if (!clipDuration()) return;
  state.time = Math.min(seconds, clipDuration());
  clip.currentTime = state.time;
  paintWave();
}

function paintWave() {
  const take = activeTake();
  const canvas = get('waveform');
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  const midpoint = height / 2;
  context.clearRect(0, 0, width, height);
  const peaks = take?.waveform || [];
  const scale = Math.max(.03, ...peaks);
  if (peaks.length) {
    context.strokeStyle = '#896a90';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, midpoint);
    context.lineTo(width, midpoint);
    context.stroke();
    peaks.forEach((peak, index) => {
      const x = (index + .5) / peaks.length * width;
      const y = Math.max(1, peak / scale * midpoint * .88);
      context.strokeStyle = x / width <= state.time / clipDuration() ? '#f8deef' : '#c69bc6';
      context.lineWidth = Math.max(1, width / peaks.length * .72);
      context.beginPath();
      context.moveTo(x, midpoint - y);
      context.lineTo(x, midpoint + y);
      context.stroke();
    });
  }
  const duration = clipDuration();
  if (duration) {
    for (const event of take?.audit?.events || []) {
      if (!Number.isFinite(event.observed)) continue;
      const x = Math.max(2, Math.min(width - 2, width * event.observed / duration));
      context.fillStyle = event.audio ? '#e7a86c' : '#dfafe4';
      context.fillRect(x, height - 8, 2, 8);
    }
    const playhead = Math.max(2, Math.min(width - 2, width * state.time / duration));
    context.fillStyle = '#f5d6a7';
    context.fillRect(playhead - 1, 0, 2, height);
  }
  get('timecode').textContent = take ? clock(state.time) + ' / ' + clock(clipDuration()) : clock(0);
  seek.value = state.time;
  seek.setAttribute('aria-valuetext', clock(state.time));
}

function timeButton(event) {
  const time = event.observed;
  const caption = Number.isFinite(time) ? time.toFixed(2) + 's ' + event.label : event.label;
  const control = button(caption, () => jump(time), 'mono');
  control.disabled = !Number.isFinite(time);
  control.title = event.audio || event.frame || event.label;
  if (event.audio) control.dataset.audio = '';
  return control;
}

function showTimeline() {
  const take = activeTake();
  const duration = clipDuration();
  const track = get('track');
  track.hidden = !take?.clip;
  get('timeline-empty').hidden = !!take?.clip;
  get('timeline-empty').textContent = state.shot?.review
    ? '關鍵姿勢與音點已規劃，可在驗收紀錄查看。' : '加入試片後可在這裡對照聲畫時間。';
  get('wave-empty').textContent = take?.waveform.length ? '' : '此試片未附波形資料，可拖曳定位';
  seek.max = duration || 1;
  seek.disabled = !duration;
  get('ruler').replaceChildren(...[0, .25, .5, .75, 1].map((ratio) => el('span', (duration * ratio).toFixed(2) + 's')));
  get('markers').replaceChildren(...(take?.audit?.events || []).filter((event) => Number.isFinite(event.observed))
    .sort((a, b) => a.observed - b.observed).map(timeButton));
  paintWave();
}

function listItems(parent, items) {
  const list = el('ul');
  for (const item of items.filter(Boolean)) list.append(el('li', item));
  if (list.children.length) parent.append(list);
}

function references(parent, inputs) {
  if (!inputs?.length) return;
  parent.append(el('h3', '引用素材'));
  const list = el('ul');
  for (const input of inputs) {
    const item = el('li', (bibliography[input.role] || input.role) + ' · ');
    item.append(libraryById.has(input.id) ? assetLink(input.id, input.label) : input.label);
    for (const note of [value(input.use), value(input.ignore) && '排除 ' + value(input.ignore)].filter(Boolean)) item.append(' · ' + note);
    list.append(item);
  }
  parent.append(list);
}

async function copyPrompt(text, origin, promptText) {
  const field = el('textarea');
  field.value = text;
  field.className = 'sr-only';
  (document.querySelector('dialog[open]') || document.body).append(field);
  field.select();
  let copied = false;
  try { copied = document.execCommand('copy'); }
  catch { /* 使用可用的 Clipboard API 或選取文字 */ }
  field.remove();
  origin.focus({ preventScroll: true });
  if (!copied) {
    try {
      await Promise.race([navigator.clipboard.writeText(text), new Promise((_, reject) => setTimeout(reject, 750))]);
      copied = true;
    } catch { /* 讓使用者直接以鍵盤複製 */ }
  }
  if(copied){notify('提示词已复制');return;}
  const range = document.createRange();
  promptText.dispatchEvent(new Event('copyfallback'));
  range.selectNodeContents(promptText);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  notify('已選取提示詞，按 Ctrl+C 複製');
}

function appendPrompt(toolbar, prompt, fallback, metadata) {
  const text = el('pre', prompt || fallback, 'prompt-text');
  if (prompt) toolbar.append(button('复制提示词', (event) => copyPrompt(prompt, event.currentTarget, text), 'primary'));
  text.tabIndex = 0;
  text.id = 'prompt-text';
  detail.append(toolbar);
  if (metadata) detail.append(metadata);
  detail.append(text);
}

function showSubmission(toolbar, take) {
  const submission = take.submission;
  if (!submission) {
    detail.append(toolbar, el('p', '待補這版試片的送件紀錄', 'pending'));
    return;
  }
  const { request, revision, jobId, url } = submission;
  const model = request.modelLabel && request.modelLabel !== request.model
    ? request.modelLabel + '（' + request.model + '）' : request.model;
  const info = el('p', [request.provider, model, request.mode, request.duration && '送件 ' + request.duration + ' 秒']
    .filter(Boolean).join(' · '), 'submission-model');
  appendPrompt(toolbar, request.prompt, '', info);
  if (request.negativePrompt) detail.append(el('h3', '負面提示詞'), el('pre', request.negativePrompt, 'prompt-text'));
  detail.append(el('h3', '實際掛載順序'));
  if (request.attachments.length) {
    const list = el('ol', null, 'submission-attachments');
    for (const attachment of request.attachments) {
      const role = Object.prototype.hasOwnProperty.call(bibliography, attachment.role) ? bibliography[attachment.role] : attachment.role;
      list.append(el('li', [role, attachment.label, attachment.referenceId].filter(Boolean).join(' · ')));
    }
    detail.append(list);
  } else {
    detail.append(el('p', '送件附件 0 項', 'muted'));
  }
  if (revision) {
    detail.append(el('h3', '返修紀錄'));
    if (revision.fromTake) {
      const previous = state.shot.takes.find((item) => item.id === revision.fromTake);
      detail.append(el('p', '對照 ' + (previous?.label || revision.fromTake), 'muted'));
    }
    for (const [key, label] of [['changes', '這次變更'], ['reused', '這次沿用'], ['toRedo', '下輪待修']]) {
      if (!revision[key]?.length) continue;
      detail.append(el('p', label));
      listItems(detail, revision[key]);
    }
  }
  detail.append(link('開啟送件紀錄 ↗', url));
  if (jobId) detail.append(el('p', '生成任務 ' + jobId, 'muted'));
}

function showPrompt() {
  const take = activeTake();
  const toolbar = el('div', null, 'tools');
  if (!state.shot.prompts.length && take?.submission) {
    showSubmission(toolbar, take);
    return;
  }
  if (take) {
    const source = el('select');
    source.setAttribute('aria-label', '提示詞版本');
    source.append(new Option('當時送件', 'submission'), new Option('当前分镜', 'storyboard'));
    source.value = state.promptSource;
    source.addEventListener('change', () => {
      state.promptSource = source.value;
      showDetail();
      detail.querySelector('[aria-label="提示詞版本"]').focus();
    });
    toolbar.append(source);
    if (state.promptSource === 'submission') {
      showSubmission(toolbar, take);
      return;
    }
  }
  const entry = state.shot.prompts[state.prompt];
  if (!entry) { detail.append(toolbar); return; }
  const task = entry.task;
  const selector = el('select');
  selector.setAttribute('aria-label', '提示词类型');
  selector.replaceChildren(...state.shot.prompts.map((prompt, index) => new Option(prompt.label, index)));
  selector.value = state.prompt;
  selector.addEventListener('change', () => {
    state.prompt = Number(selector.value);
    showDetail();
    detail.querySelector('select[aria-label="'+selector.getAttribute('aria-label')+'"]').focus();
  });
  toolbar.append(selector);
  if (data.languages.length > 1) {
    const language = el('select');
    language.setAttribute('aria-label', '提示詞語言');
    language.replaceChildren(...data.languages.map((code) => new Option(languageName[code] || code, code)));
    language.value = state.lang;
    language.addEventListener('change', () => {
      state.lang = language.value;
      showDetail();
      detail.querySelector('[aria-label="提示詞語言"]').focus();
    });
    toolbar.append(language);
  }
  const missing = take && !take.submission ? el('p', '這版試片的送件紀錄待補', 'pending') : null;
  appendPrompt(toolbar, task.prompts[state.lang], '', missing);
  if (libraryById.has(task.id)) detail.append(assetLink(task.id, '查看对应素材'));
  if (task.negatives?.[state.lang]) detail.append(el('h3', '負面提示詞'), el('pre', task.negatives[state.lang], 'prompt-text'));
  references(detail, task.inputs);
  if (task.optional?.length) {
    detail.append(el('h3', '可选参考（未计入上传顺序）'));
    for (const ref of task.optional) detail.append(libraryById.has(ref.id) ? assetLink(ref.id, ref.label) : el('p', ref.label));
  }
  if (state.shot.line) detail.append(el('h3', '原台詞'), el('p', state.shot.line));
}

function showAssets() {
  const take = activeTake();
  if (take?.clip) detail.append(link('開啟目前試片 ↗', take.clip, 'button'));
  if (take?.missing?.length) detail.append(el('p', '待補附件｜' + take.missing.join('、'), 'pending'));
  const photos = el('div', null, 'shot-assets');
  for (const [key, label] of [['first', '試片首幀'], ['tail', '試片尾幀']]) {
    const url = take?.assets[key];
    if (!url) continue;
    const figure = el('figure');
    const a = link('', url);
    const img = el('img');
    img.src = url;
    img.alt = label;
    a.append(img);
    figure.append(a, el('figcaption', label));
    photos.append(figure);
  }
  if (photos.childElementCount) detail.append(el('h3', '試片附圖'), photos);
  if (!take && !photos.childElementCount) detail.append(el('p', '目前沒有掛載試片素材。', 'muted'));
  const frames = frameAssetLinks(state.shot);
  if (frames.length) {
    const links = el('div', null, 'frame-links');
    links.append(...frames);
    detail.append(links);
  }
  for (const [label, text] of [['首幀設計', state.shot.startFrame], ['尾幀狀態', state.shot.endFrame], ['後製', state.shot.post]]) {
    if (text) detail.append(el('h3', label), el('p', text));
  }
  if (state.shot.videoInstructions && state.shot.videoInstructions !== state.shot.post) {
    detail.append(el('h3', '製作說明'), el('p', state.shot.videoInstructions));
  }
  references(detail, state.shot.videoInputs);
}

function frameAssetLinks(shot) {
  return shot.frameAssets.map(({ label, id }) => assetLink(id, '查看' + label + '素材', 'button'));
}

const noteKey = 'workbench-notes:' + location.pathname;
let savedNotes = [];
try {
  const existing = JSON.parse(localStorage.getItem(noteKey) || '[]');
  if (Array.isArray(existing)) savedNotes = existing;
} catch { /* 可用下載保存瀏覽器禁止儲存的資料 */ }

function episodeNotes() {
  const shotIds = new Set(data.shots.map(({ id }) => id));
  return savedNotes.filter((note) => shotIds.has(note.shotId));
}

function importLegacyNotes() {
  if (!workbook.episodes || location.protocol !== 'file:') return;
  const known = new Set(savedNotes.map((note) => JSON.stringify(note)));
  const before = savedNotes.length;
  function addNotes(entry, value) {
    if (!entry || !value) return;
    const ids = new Set(entry.shots.map(({ id }) => id));
    const notes = JSON.parse(value);
    if (!Array.isArray(notes)) return;
    for (const note of notes) {
      if (!ids.has(note?.shotId) || typeof note.text !== 'string' || !note.text.trim()
        || (note.takeId !== null && typeof note.takeId !== 'string')
        || (note.seconds !== null && !(Number.isFinite(note.seconds) && note.seconds >= 0))) continue;
      const normalized = { shotId: note.shotId, takeId: note.takeId, seconds: note.seconds, text: note.text };
      const key = JSON.stringify(normalized);
      if (known.has(key)) continue;
      savedNotes.push(normalized);
      known.add(key);
    }
  }
  for (const entry of episodes.values()) {
    const id = encodeURIComponent(entry.episode);
    const old = new URL('../../episodes/' + id + '/out/' + id + '-workbench.html', location.href);
    try { addNotes(entry, localStorage.getItem('workbench-notes:' + old.pathname)); }
    catch { /* 瀏覽器可限制讀取舊路徑的備註 */ }
  }
  const routeData = route();
  if (routeData.has('notes')) {
    try { addNotes(episodes.get(routeData.get('episode')), routeData.get('notes')); }
    catch { /* 舊版備註無法讀取時，仍可開啟全劇工作台 */ }
    routeData.delete('notes');
    try { history.replaceState(null, '', '#' + routeData); }
    catch { /* 備註已載入 */ }
  }
  if (savedNotes.length !== before) {
    try { localStorage.setItem(noteKey, JSON.stringify(savedNotes)); }
    catch { /* 可用下載保存瀏覽器禁止儲存的資料 */ }
  }
}
importLegacyNotes();

function downloadNotes() {
  const file = new Blob([JSON.stringify({ episode: data.episode, notes: episodeNotes() }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const a = el('a');
  a.href = url;
  a.download = data.episode + '-workbench-notes.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showReview() {
  const take = activeTake();
  if (take?.notes) detail.append(el('p', take.notes));
  const audit = take?.audit;
  const review = state.shot.review;
  if (audit) {
    if (audit.notes && audit.notes !== take.notes) detail.append(el('p', audit.notes));
    const [result, style] = reviewLabels[audit.status] || reviewLabels.unreviewed;
    detail.append(el('h3', '聲畫驗收'), el('p', '登記的聲畫檢查' + result, style));
    const labels = new Map(audit.events.map((event) => [event.id, event.label]));
    for (const order of audit.order) {
      const gap = Number.isFinite(order.observedGap) ? ' · 實測 ' + order.observedGap.toFixed(2) + ' 秒' : '';
      const [result, style] = reviewLabels[order.status] || reviewLabels.unreviewed;
      const row = el('p', labels.get(order.first) + ' → ' + labels.get(order.second) + gap + ' · ' + result, style);
      detail.append(row);
    }
    const need = audit.events.filter((event) => event.status === 'unreviewed').map((event) => event.label);
    if (need.length) detail.append(el('p', '待標記｜' + need.join('、'), 'pending'));
    const missing = audit.events.filter((event) => event.status === 'missing').map((event) => event.label);
    if (missing.length) detail.append(el('p', '實測未出現｜' + missing.join('、'), reviewLabels.fail[1]));
    detail.append(link('開啟完整驗收單 ↗', audit.url));
  } else if (take && review?.events.length) {
    detail.append(el('h3', '聲畫驗收'), el('p', '待補這版試片的聲畫驗收單', 'pending'));
  }
  if (review?.events.length) {
    detail.append(el('h3', '關鍵姿勢與音點'));
    listItems(detail, review.events.map((event) => event.at + 's ' + (event.frame || event.audio)));
  } else if (audit?.events.length) {
    detail.append(el('h3', '此試片的關鍵姿勢與音點'));
    listItems(detail, audit.events.map((event) => event.at + 's ' + (event.frame || event.audio || event.label)));
  }
  if (state.shot.acceptance.length) {
    detail.append(el('h3', '分镜验收要求'));
    listItems(detail, state.shot.acceptance);
  }
  const notes = savedNotes.filter((note) => note.shotId === state.shot.id && note.takeId === (take?.id || null));
  detail.append(el('h3', '工作台备注'));
  for (const note of notes) {
    const row = el('div', null, 'note');
    if (Number.isFinite(note.seconds)) row.append(button(note.seconds.toFixed(2) + 's', () => jump(note.seconds), 'mono'));
    row.append(el('span', note.text));
    detail.append(row);
  }
  const field = el('textarea', null, 'note-field');
  field.setAttribute('aria-label', '验收备注');
  field.placeholder = take ? '輸入備註，會一併記錄目前播放位置' : '输入当前镜头的备注';
  const tools = el('div', null, 'tools');
  tools.append(button('保存备注', () => {
    const text = field.value.trim();
    if (!text) { field.focus(); return; }
    savedNotes.push({ shotId: state.shot.id, takeId: take?.id || null, seconds: take ? state.time : null, text });
    try {
      localStorage.setItem(noteKey, JSON.stringify(savedNotes));
      notify('备注已保存到此浏览器');
    } catch {
      notify('瀏覽器禁止本機儲存，可下載備註保留');
    }
    showDetail();
    detail.querySelector('textarea').focus();
  }, 'primary'));
  if (episodeNotes().length) tools.append(button('下载备注', downloadNotes));
  detail.append(field, tools);
}

function showDetail() {
  detail.replaceChildren();
  detail.scrollTop = 0;
  if (!state.shot) return;
  const promptTab = document.querySelector('[data-detail="prompt"]');
  promptTab.hidden = !state.shot.prompts.length && !activeTake()?.submission;
  if (promptTab.hidden && state.detail === 'prompt') state.detail = 'assets';
  for (const control of document.querySelectorAll('[data-detail]')) {
    if (control.dataset.detail === state.detail) control.setAttribute('aria-current', 'true');
    else control.removeAttribute('aria-current');
  }
  if (state.detail === 'prompt') showPrompt();
  if (state.detail === 'assets') { showDirection(); if(activeTake()) showAssets(); }
  if (state.detail === 'review') showReview();
  renderInputs();
}

function sceneChoices(cards) {
  const section = el('section', null, 'overview-section scene-choices');
  section.append(el('h2', '场次拍板'));
  for (const scene of cards) {
    const panel = el('details');
    panel.open = cards.length === 1;
    const heading = el('summary', '第 ' + scene.id + ' 场');
    heading.append(el('span', scene.notes[0].text));
    panel.append(heading);
    const notes = el('dl');
    for (const note of scene.notes.slice(1)) notes.append(el('dt', note.label), el('dd', note.text));
    if (notes.childElementCount) panel.append(notes);
    const links = el('div', null, 'overview-exports');
    for (const shot of scene.shots) {
      const open = openShotButton(shot.id);
      if (shot.peak) {
        open.prepend(el('span', '高点'));
        open.setAttribute('aria-label', '查看高点分镜 ' + shot.id);
      }
      links.append(open);
    }
    if (scene.shots.length) panel.append(links);
    section.append(panel);
  }
  return section;
}

function showOverview(article) {
  const heading = el('header', null, 'reader-header');
  const title = el('div');
  title.append(el('h1', data.episode + '｜' + data.title));
  if (data.sourceTitle && data.sourceTitle !== data.title) title.append(el('p', data.sourceTitle, 'muted'));
  heading.append(title);

  const stats = el('dl', null, 'overview-stats');
  const takes = data.shots.flatMap((shot) => shot.takes).filter((take) => take.clip);
  const scenes = new Set(data.shots.map((shot) => shot.scene).filter(Boolean));
  for (const [label, value] of [['场景', scenes.size], ['镜头', data.shots.length], ['成片秒数', data.duration],
    ['画面比例', data.aspect], ['已挂载影片', takes.length], ['素材条目', data.library.length]]) {
    const metric = el('div');
    metric.append(el('dt', label), el('dd', String(value), 'mono'));
    stats.append(metric);
  }

  const section = el('section', null, 'overview-section');
  const exports = el('div', null, 'overview-exports');
  exports.append(...data.exports.map((asset) => link(asset.label + ' ↗', asset.url, 'button')));
  section.append(el('h2', '本集导出'), data.exports.length ? exports : el('p', '本集尚無匯出文件。', 'muted'));

  const checks = el('section', null, 'overview-section');
  checks.append(el('h2', '分镜检查'));
  const counts = ['錯誤', '警告', '提示'].map((level) => data.issues.filter((item) => item.level === level).length + ' ' + level);
  checks.append(el('p', counts.join(' · '), 'muted'));
  if (data.issues.length) {
    const disclosure = el('details', null, 'overview-checks');
    disclosure.append(el('summary', '查看检查详情'));
    const issues = el('ul');
    for (const { level, where, msg } of data.issues) {
      const issue = el('li');
      issue.append(el('strong', [level, where].filter(Boolean).join(' · ')), el('p', msg));
      issues.append(issue);
    }
    disclosure.append(issues);
    checks.append(disclosure);
  }
  article.append(heading, stats);
  if (data.sceneDirection?.length) article.append(sceneChoices(data.sceneDirection));
  article.append(section, checks);
  if (workbook.unavailable?.length) {
    const pending = el('details', null, 'unavailable-episodes');
    pending.append(el('summary', '未載入的集數'));
    for (const item of workbook.unavailable) pending.append(el('h3', item.episode), el('p', item.reason));
    article.append(pending);
  }
}

function selectView(view) {
  stopPreview(); document.body.classList.remove('focus');
  state.view = view;
  const isShots = view === 'shots';
  const article = get('document');
  get('workspace').hidden = !isShots;
  article.hidden = isShots;
  article.classList.toggle('reader', !isShots);
  article.classList.toggle('overview', view === 'overview');
  for (const control of document.querySelectorAll('[data-view]')) {
    if (control.dataset.view === view) control.setAttribute('aria-current', 'page');
    else control.removeAttribute('aria-current');
  }
  if (isShots) {
    window.scrollTo(0,0);
    showList(true);
    return;
  }
  clip.pause();
  article.replaceChildren();
  if (view === 'overview') showOverview(article);
  else if (view === 'action') showActionDirection(article);
  else if (view === 'asset-library') showAssetLibrary(article);
  else showDocument(article, data.docs.find((doc) => doc.id === view));
  window.scrollTo(0, 0);
}

function updateEpisodeHeader() {
  get('project').textContent = workbook.title;
  get('episode').textContent = data.episode;
  get('episode').hidden = !!workbook.episodes;
  get('episode-select').value = data.episode;
  const actionTab = document.querySelector('[data-view="action"]');
  actionTab.hidden = !data.actionDirection;
  if (actionTab.hidden && state.view === 'action') state.view = 'shots';
  const planTab = document.querySelector('[data-view="director_plan"]');
  planTab.hidden = !data.docs.some(doc => doc.id === 'director_plan');
  if (planTab.hidden && state.view === 'director_plan') state.view = 'overview';
  const exported = data.exports.find((item) => item.label === '分鏡表');
  const anchor = get('storyboard-link');
  anchor.hidden = !exported;
  if (exported) anchor.href = exported.url;
  else anchor.removeAttribute('href');
  document.title = workbook.title+' · '+data.episode+' 制作工作台';
}

function selectEpisode(id) {
  if (!episodes.has(id) || id === data.episode) return;
  data = episodeData(id);
  wantGroups = true;
  zoom = 1;
  libraryById = new Map(data.library.map((asset) => [asset.id, asset]));
  state.shot = data.shots.find((item) => item.id === data.openShot);
  state.take = 0;
  state.prompt = 0;
  state.lang = data.languages[0];
  get('filter').value = '';
  get('takes-only').checked = false;
  updateEpisodeHeader();
  showShot();
  selectView(state.view);
}

function startDesk(){
if (workbook.episodes) {
  const select = get('episode-select');
  select.append(...[...episodes.values()].map((entry) => new Option(
    entry.episode, entry.episode)));
  for (const item of workbook.unavailable) {
    const option = new Option(item.episode + '（未載入）', item.episode);
    option.disabled = true;
    select.append(option);
  }
  select.hidden = false;
  get('episode').hidden = true;
  select.addEventListener('change', () => {
    selectEpisode(select.value);
    location.hash = new URLSearchParams({ episode: data.episode });
  });
}
updateEpisodeHeader();
for (const control of document.querySelectorAll('[data-view]')) {
  control.addEventListener('click', () => selectView(control.dataset.view));
}
for (const control of document.querySelectorAll('[data-detail]')) {
  control.addEventListener('click', () => {
    state.detail = control.dataset.detail;
    showDetail();
  });
}
get('filter').addEventListener('input', () => showList());
get('takes-only').addEventListener('change', () => showList());
get('previous').addEventListener('click', () => pickShot(data.shots[data.shots.indexOf(state.shot) - 1], true));
get('next').addEventListener('click', () => pickShot(data.shots[data.shots.indexOf(state.shot) + 1], true));
takeSelect.addEventListener('change', () => { state.take = Number(takeSelect.value); showTake(); });
clip.addEventListener('loadedmetadata', showTimeline);
clip.addEventListener('timeupdate', () => { state.time = clip.currentTime; paintWave(); });
clip.addEventListener('error', () => {
  if (!activeTake() || !clip.error) return;
  get('no-clip').querySelector('b').textContent = '無法播放此試片';
  get('no-clip').querySelector('p').textContent = '可從素材頁開啟檔案，或確認試片仍在原位置。';
  get('no-clip').hidden = false;
  clip.hidden = true;
});
seek.addEventListener('input', () => jump(Number(seek.value)));
showList();
showShot();
const activeRow = shotList.querySelector('[aria-current]');
if (activeRow) shotList.scrollTop = Math.max(0, activeRow.offsetTop - shotList.offsetTop - shotList.clientHeight * .5);
function applyRoute() {
  const target = route();
  selectEpisode(target.get('episode'));
  const shot=data.shots.find(s=>s.id===target.get('shot')); if(shot) pickShot(shot,true);
  if (target.has('asset')) revealAsset(target.get('asset'));
}
window.addEventListener('hashchange', applyRoute);
applyRoute();


}
