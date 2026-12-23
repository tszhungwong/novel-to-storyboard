// STUDIO LAYER

const iconPaths = {
  board: 'M3 4h18v16H3z M3 10h18 M9 10V4 M15 10V4',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  keys: 'M2 5h20v14H2z M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  right: 'M9 5l7 7-7 7',
  prev: 'M6 5v14M19 5 9 12l10 7z',
  next: 'M18 5v14M5 5l10 7L5 19z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 5h3v14H6zm9 0h3v14h-3z',
  full: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  expand: 'M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7',
  close: 'M5 5l14 14M19 5 5 19',
  timeline: 'M3 5h18M3 10h7v8H3zm10 0h8v8h-8z',
  minus: 'M5 12h14',
  plus: 'M5 12h14m-7-7v14',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  camera: 'M3 6h12v12H3zm12 4 6-3v10l-6-3',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
};
function icon(n) {
  const x = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  x.setAttribute('viewBox', '0 0 24 24');
  x.setAttribute('aria-hidden', 'true');
  x.setAttribute('class', 'ico');
  const p = document.createElementNS(x.namespaceURI, 'path');
  p.setAttribute('d', iconPaths[n]);
  if (['play', 'pause', 'prev', 'next'].includes(n)) p.setAttribute('fill', 'currentColor');
  x.append(p);
  return x;
}
for (const i of document.querySelectorAll('[data-icon]')) i.append(icon(i.dataset.icon));
const titleOf = (s) => {
  const text = String(s.title || s.action || s.id).trim();
  const phrase = text.length > 12 ? text.split(/[，。！？,!?\n]/)[0] || text : text;
  return Array.from(phrase).length > 12 ? Array.from(phrase).slice(0, 12).join('') + '…' : phrase;
};
const num = (s) => s.id.split('-').pop();
const simp = (s) =>
  String(s ?? '')
    .replace(/場景機位/g, '机位')
    .replace(/機位/g, '机位')
    .replace(/特寫/g, '特写')
    .replace(/平視/g, '平视')
    .replace(/設定圖/g, '定妆')
    .replace(/關鍵幀/g, '关键画面')
    .replace(/合併/g, '合并')
    .replace(/圖/g, '图')
    .replace(/頭/g, '头')
    .replace(/組/g, '组')
    .replace(/鏡/g, '镜')
    .replace(/參考/g, '参考')
    .replace(/俯視/g, '俯视')
    .replace(/場景/g, '场景');
const setup = (s) => s.direction?.setup?.split('-').at(-1);
const still = (s) => s.frameAssets.map((i) => libraryById.get(i.id)).find((a) => a?.image) || cameraAsset(s);
const posterOf = (s) => s.takes.find((t) => t.poster)?.poster || still(s)?.image;
function picture(url, label) {
  const img = el('img');
  img.alt = label;
  img.src = url;
  img.decoding = 'async';
  return img;
}
function labelOf(a) {
  if (!a) return '';
  if (a.shot)
    return (
      num(shotById(a.shot) || { id: a.shot }) +
      ' · ' +
      simp(a.stage === 'keyframe' ? '关键画面' : a.label.replace(a.shot, '').trim())
    );
  const m = a.label.match(/場景機位 (\d+)/);
  if (m) {
    const shot = data.shots.find(
      (s) => s.scene === a.label.split(' ')[0] && String(s.direction?.cell) === m[1]
    );
    return (
      (shot && setup(shot) ? '机位 ' + setup(shot) : a.name || a.label.split(' ')[0]) +
      ' · 第 ' +
      m[1] +
      ' 格'
    );
  }
  if (a.label.includes('取景')) return simp(a.label);
  const type = simp(a.label)
    .replace(/^\S+ /, '')
    .replace('道具图・', '')
    .replace('道具图', '母图')
    .replace('特效参考图', '')
    .replace('场景', '');
  return [a.name, type].filter(Boolean).join(' · ') || a.label;
}
function showList(scroll = false) {
  const q = get('filter')
      .value.trim()
      .toLowerCase()
      .replace(/\s*机位\s*/g, '机位'),
    only = get('takes-only').checked;
  const rows = data.shots.filter(
    (s) =>
      (!only || s.takes.some((t) => t.clip)) &&
      [
        s.id,
        s.title,
        titleOf(s),
        s.sceneName,
        s.action,
        simp(s.size),
        s.camera,
        '机位' + setup(s),
        setup(s) + '机位',
        s.direction?.setup,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
  );
  get('shot-count').textContent =
    rows.length === data.shots.length ? rows.length : rows.length + '/' + data.shots.length;
  shotList.replaceChildren();
  for (const s of rows) {
    const row = button('', () => pickShot(s, false, true), 'shot-row');
    row.dataset.id = s.id;
    if (state.shot === s) row.setAttribute('aria-current', 'true');
    const meta = [simp(s.size), s.camera, setup(s) && setup(s) + ' 机位'].filter(Boolean).join(' · ');
    row.title = s.title + ' · ' + meta;
    const desc = el('span');
    desc.append(el('strong', titleOf(s)), el('small', meta));
    row.append(el('span', num(s), 'index mono'), desc, el('span', s.duration + 's', 'dur mono'));
    row.title = s.title;
    shotList.append(row);
  }
  if (!rows.length)
    shotList.append(
      el('p', only ? '没有符合条件的试片' : '没有匹配的镜头', 'muted'),
      button(
        '清除筛选',
        () => {
          get('filter').value = '';
          get('takes-only').checked = false;
          showList(true);
        },
        'button'
      )
    );
  if (scroll && state.view === 'shots') {
    const active = shotList.querySelector('[aria-current]');
    if (active && shotList.scrollWidth > shotList.clientWidth) {
      shotList.scrollLeft = active.offsetLeft - 10;
    } else if (active) {
      const t = active.offsetTop,
        b = t + active.offsetHeight;
      if (t < shotList.scrollTop) shotList.scrollTop = t;
      else if (b > shotList.scrollTop + shotList.clientHeight) shotList.scrollTop = b - shotList.clientHeight;
    }
  }
}
// Incomplete plans keep every shot on the rail. Their merged prompts are still accessible.
let wantGroups = true;
const planGroups = () => data.merges || [];
const grouped = () => wantGroups && data.fullGroups;
const groupFor = (s) => planGroups().find((g) => g.shots.some((member) => member.id === s.id));
const groupTask = (s, g) => s.prompts.find((p) => p.task.id === g.video).task;
const shotById = (id) => data.shots.find((s) => s.id === id);
const rangeOf = (g) => num(shotById(g.from)) + '–' + num(shotById(g.to));
function chooseGroup(g) {
  if (!g) return;
  if (state.detail === 'review') state.detail = 'assets';
  pickShot(shotById(g.from), true);
}
function switchMode(enabled) {
  if (grouped() === enabled || !data.fullGroups) return;
  stopPreview();
  wantGroups = enabled;
  zoom = 1;
  get('film').dataset.episode = '';
  const time = position;
  renderMonitor();
  showDetail();
  positionAt(time);
  showList(true);
}
get('merged').onclick = () => switchMode(true);
get('individual').onclick = () => switchMode(false);
for (const [control, dir] of [
  ['previous', -1],
  ['next', 1],
]) {
  get(control).addEventListener(
    'click',
    (ev) => {
      if (!grouped()) return;
      ev.stopImmediatePropagation();
      chooseGroup(planGroups()[planGroups().indexOf(groupFor(state.shot)) + dir]);
    },
    true
  );
}
function showGroup(g) {
  const task = groupTask(state.shot, g);
  const summary = el('section', null, 'group-summary');
  const heading = el('h2', g.id + ' · ' + rangeOf(g) + ' 镜');
  const timing = el('div', null, 'timing');
  for (const [k, v] of [
    ['生成时长', g.generatedDuration + ' 秒'],
    ['成片时长', g.duration + ' 秒'],
    ['参考图', task.inputs.length + ' 张'],
  ]) {
    const cell = el('div');
    cell.append(el('small', k), el('strong', v));
    timing.append(cell);
  }
  summary.append(heading, timing);
  appendEffects(summary, task.inputs, g);
  const steps = el('div', null, 'cut-list');
  for (const part of g.shots) {
    const s = shotById(part.id);
    const row = button('', () => pickShot(s, true));
    if (s === state.shot) row.setAttribute('aria-current', 'true');
    row.append(
      el('span', num(s), 'mono'),
      el('strong', titleOf(s)),
      el('small', part.start + '–' + part.end + 's', 'mono')
    );
    steps.append(row);
  }
  const text = task.prompts[state.lang] || value(task.prompts);
  const box = el('pre', text, 'prompt-text');
  box.hidden = true;
  box.addEventListener('copyfallback', () => {
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
  });
  const copy = button(
    '复制 ' + g.id + ' 整段提示词',
    (ev) => copyPrompt(text, ev.currentTarget, box),
    'primary'
  );
  copy.prepend(icon('copy'));
  const tools = el('div', null, 'group-tools');
  tools.append(
    copy,
    button('逐镜查看', () => switchMode(false), 'button')
  );
  detail.append(
    summary,
    tools,
    box,
    el('h3', '段内切点'),
    steps,
    el('h3', '衔接说明'),
    el('p', g.why),
    button(
      '查看整段提示词',
      () => {
        state.prompt = state.shot.prompts.findIndex((p) => p.task.id === g.video);
        state.promptSource = 'storyboard';
        document.querySelector('[data-detail="prompt"]').click();
      },
      'open-sheet'
    )
  );
}
function buildGroups(film) {
  for (const g of planGroups()) {
    const first = shotById(g.from);
    const b = button('', () => chooseGroup(g), 'segment chunk');
    b.style.width = (g.duration / total()) * 100 + '%';
    b.dataset.group = g.id;
    b.title =
      g.id + ' · 镜头 ' + rangeOf(g) + ' · 生成 ' + g.generatedDuration + ' 秒 · 成片 ' + g.duration + ' 秒';
    b.setAttribute('aria-label', b.title);
    const cover =
      g.shots
        .map((part) => shotById(part.id))
        .filter((s) => still(s)?.shot)
        .at(-1) || first;
    if (posterOf(cover)) b.append(picture(posterOf(cover), ''));
    b.append(el('strong', g.id, 'mono'), el('em', rangeOf(g) + ' 镜'), el('b', g.duration + 's', 'mono'));
    film.append(b);
  }
}

function showDirection() {
  if (grouped()) return showGroup(groupFor(state.shot));
  const s = state.shot,
    x = s.direction || {};
  const specs = el('div', null, 'specs');
  for (const [k, v] of [
    ['景别', s.size],
    ['焦距', x.lens],
    ['角度', s.angle],
    ['运镜', s.camera],
  ]) {
    const item = el('div');
    item.append(el('small', k), el('strong', simp(v) || '–'));
    specs.append(item);
  }
  detail.append(specs);
  const add = (head, body) => {
    if (body) detail.append(el('h3', head), el('p', body));
  };
  add('制作说明', value(s.videoInstructions));
  add('画面动作', s.action);
  add('台词', s.line);
  const beats = el('div', null, 'beats');
  for (const b of x.video_beats || []) {
    const row = el('div');
    row.append(
      b.at == null ? el('span', '顺接', 'mono') : button(
        '+' + b.at + 's',
        () => {
          stopPreview();
          positionAt(s.start + b.at, true);
        },
        'mono'
      ),
      el('p', b.text)
    );
    beats.append(row);
  }
  if (beats.childElementCount) detail.append(el('h3', '镜内节拍'), beats);
  add('镜头起点', x.frame || s.startFrame);
  add('镜头落点', x.end || s.endFrame);
  add('场景光线', x.light);
  add('音效', x.sound);
  add('后期', s.post);
  add('衔接', x.continuity);
  add('注意事项', x.risk);
  if (x.cast?.length) {
    detail.append(el('h3', '人物调度'));
    for (const c of x.cast) {
      const a = data.library.find((a) => a.label.startsWith(c.char + ' '));
      const wrap = el('details');
      wrap.append(el('summary', a?.name || c.char));
      for (const [k, v] of [
        ['站位', c.pos],
        ['视线', c.gaze],
        ['动作', c.hands],
        ['表情', c.face],
      ])
        if (v) wrap.append(el('p', k + ' · ' + v));
      detail.append(wrap);
    }
  }
  const copy = el('div', null, 'quick');
  for (const [i, entry] of s.prompts.entries()) {
    if (!entry.task.prompts?.[state.lang] || entry.label.includes('關鍵幀')) continue;
    const b = button(
      '复制' + (entry.label === '影片' ? '本镜' : simp(entry.label).split(' ')[0]) + '提示词',
      (e) => {
        const t = entry.task.prompts[state.lang];
        const pre = el('pre', t, 'sr-only');
        copy.append(pre);
        copyPrompt(t, e.currentTarget, pre).then(() => pre.remove());
      },
      i === 0 ? 'primary' : 'button'
    );
    b.prepend(icon('copy'));
    copy.append(b);
  }
  if (copy.childElementCount) detail.append(copy);
}
function effectCode(ref) {
  return ref.id?.match(/^asset:(F\d+) 特效參考圖$/)?.[1];
}
// Build a reading view from the actual production text. Unknown formats stay verbatim.
function readCues(text, shot, group) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim());
  if (/^素材引用/.test(lines[0])) {
    const end = lines.indexOf('');
    if (end < 0) return null;
    lines.splice(0, end + 1);
  }
  const parts = [],
    intro = [];
  let current;
  if (!group) parts.push((current = { shot, setup: [], cues: [] }));
  for (const line of lines.filter(Boolean)) {
    const cut = line.match(/^([\d.]+–[\d.]+s)\s*[|｜]\s*(\S+?)\s*[|｜]\s*(.*)$/);
    if (group && cut) {
      const member = shotById(cut[2]);
      if (!member || group.shots[parts.length]?.id !== member.id) return null;
      parts.push((current = { shot: member, time: cut[1], setup: [cut[3]], cues: [] }));
      continue;
    }
    if (!current) {
      intro.push(line);
      continue;
    }
    const beat = line.match(/^([\d.]+(?:–[\d.]+)?s)\s*[|｜]\s*(.*)$/);
    const tag = line.match(/^(結束時|结束时|聲音|声音)：(.*)$/);
    if (beat) current.cues.push([beat[1], beat[2]]);
    else if (tag) current.cues.push([tag[1].endsWith('音') ? '声音' : '落幅', tag[2]]);
    else if (current.cues.length) current.cues.push(['', line]);
    else current.setup.push(line);
  }
  if (group && parts.length !== group.shots.length) return null;
  if (!parts.some((p) => p.cues.length || p.setup.length)) return null;
  if (!group && !parts[0].setup.some((line) => line.startsWith('起幅'))) return null;
  return { intro, parts };
}
function cueSheet(model, s, g) {
  const sheet = el('section', null, 'cue-sheet');
  const strip = el('div', null, 'cue-strip');
  for (const { shot } of model.parts) {
    const tab = button('', () => {
      stopPreview();
      pickShot(shot, true);
      if (!grouped()) {
        state.prompt = shot.prompts.findIndex((p) => p.task.id === g.video);
        state.promptSource = 'storyboard';
        showDetail();
      }
      detail.querySelector('.cue-strip [aria-current]')?.focus({ preventScroll: true });
    });
    tab.title = shot.title;
    tab.append(el('b', num(shot), 'mono'), el('span', titleOf(shot)));
    if (shot === s) tab.setAttribute('aria-current', 'true');
    strip.append(tab);
  }
  if (g) {
    sheet.append(strip);
    requestAnimationFrame(() => {
      const active = strip.querySelector('[aria-current]');
      if (active && strip.scrollWidth > strip.clientWidth)
        strip.scrollLeft = active.offsetLeft - strip.offsetLeft;
    });
  }
  const part = model.parts.find((p) => p.shot === s);
  const heading = el('div', null, 'cue-title');
  heading.append(el('strong', titleOf(s)), el('span', part.time || '第 ' + num(s) + ' 镜', 'mono'));
  sheet.append(heading);
  function fold(label, lines) {
    if (!lines.length) return;
    const section = el('details', null, 'cue-fold');
    section.open = !part.cues.length;
    section.append(el('summary', label), ...lines.map((line) => el('p', line)));
    sheet.append(section);
  }
  fold(g && g.from !== s.id ? '转场、起幅与人物站位' : '起幅与人物站位', part.setup);
  const events = el('div', null, 'cue-events');
  for (const [at, text] of part.cues) {
    const row = el('div', null, at.endsWith('s') ? 'cue-beat' : 'cue-note');
    row.append(el('span', at), el('p', text));
    events.append(row);
  }
  sheet.append(events);
  fold('全段设定与画面风格', model.intro);
  return sheet;
}
function scrollToPrompts() {
  if (!matchMedia('(max-width:960px)').matches) return;
  requestAnimationFrame(() => {
    if (state.view === 'shots' && state.detail === 'prompt')
      window.scrollTo(0, window.scrollY + get('inspector').getBoundingClientRect().top);
  });
}
document.querySelector('[data-detail="prompt"]').addEventListener('click', scrollToPrompts);
function showPromptScope(s, entry, refs) {
  const selector = detail.querySelector('select[aria-label="提示词类型"],select[aria-label="提示詞類型"]');
  const pre = get('prompt-text');
  if (!selector || !pre) return;
  const merged = (task) => planGroups().find((g) => g.video === task.id);
  for (const [i, p] of s.prompts.entries()) {
    const g = merged(p.task);
    if (g) selector.options[i].textContent = g.id + ' 合并 · ' + rangeOf(g);
    else if (p.task.id === s.id + ':video')
      selector.options[i].textContent = '单镜 ' + num(s) + (groupFor(s) ? ' · 返修' : '');
  }
  const g = merged(entry.task),
    video = g || entry.task.id === s.id + ':video';
  const tools = selector.closest('.tools'),
    copy = tools.querySelector('.primary');
  if (!copy) return;
  copy.replaceChildren(
    icon('copy'),
    document.createTextNode(g ? '复制 ' + g.id + ' 整段' : video ? '复制单镜' : '复制提示词')
  );
  const scope = el('div', null, 'prompt-scope');
  if (video)
    scope.append(
      el('span', '生成 ' + entry.task.duration + ' 秒' + (g ? '  ·  成片 ' + g.duration + ' 秒' : ''))
    );
  const list = detail.querySelector(':scope > h3 + ul');
  if (list) {
    const section = button(
      refs.length + ' 张参考图',
      () => {
        list.hidden = !list.hidden;
        section.setAttribute('aria-expanded', String(!list.hidden));
      },
      'usage-fold'
    );
    section.setAttribute('aria-expanded', 'false');
    section.append(icon('right'));
    list.previousElementSibling.remove();
    list.className = 'usage-list';
    list.hidden = true;
    pre.before(list);
    for (const [i, li] of [...list.children].entries()) {
      const ref = refs[i],
        asset = libraryById.get(ref.id);
      const desc = el('div'),
        name = asset ? labelOf(asset) : ref.label;
      const thumb = button('', () => revealAsset(ref.id), 'usage-thumb');
      thumb.disabled = !asset;
      thumb.setAttribute('aria-label', '图 ' + (i + 1) + ' ' + name);
      if (asset?.image) thumb.append(picture(asset.image, ''));
      desc.append(el('strong', '图 ' + (i + 1) + '　' + name));
      for (const note of [value(ref.use), value(ref.ignore) && '忽略 ' + value(ref.ignore)].filter(Boolean))
        desc.append(el('p', note));
      li.replaceChildren(thumb, desc);
    }
    scope.append(section);
  }
  const effects = el('div', null, 'prompt-effects');
  appendEffects(effects, refs, g);
  if (effects.childElementCount) scope.append(effects);
  (list || pre).before(scope);
  const model = video && readCues(pre.textContent, s, g);
  if (!model) return;
  const sheet = cueSheet(model, s, g);
  pre.before(sheet);
  const toggle = button('查看原文', () => setRaw(pre.hidden), 'raw-toggle');
  tools.insertBefore(toggle, copy);
  function setRaw(raw) {
    pre.hidden = !raw;
    sheet.hidden = raw;
    scope.hidden = raw;
    toggle.textContent = raw ? '按镜阅读' : '查看原文';
    toggle.setAttribute('aria-pressed', String(raw));
    if (raw && list) {
      list.hidden = true;
      scope.querySelector('.usage-fold').setAttribute('aria-expanded', 'false');
    }
    detail.scrollTop = 0;
  }
  setRaw(false);
  // If automatic clipboard access fails, make the selected source visible.
  pre.addEventListener('copyfallback', () => setRaw(true));
}
function appendEffects(parent, refs, g) {
  refs.forEach((r, i) => {
    const code = effectCode(r);
    if (!code) return;
    const shots = g?.shots
      .filter((part) => data.assetUsage?.[r.id]?.shots.includes(part.id))
      .map((part) => num(shotById(part.id)));
    const label = '特效图 ' + (i + 1) + ' · ' + code + (shots?.length ? '（' + shots.join('、') + '）' : '');
    const link = button(label, () => revealAsset(r.id), 'fx-link');
    link.title = libraryById.get(r.id)?.name || code;
    parent.append(link);
  });
}
function renderInputs() {
  get('workspace').classList.toggle('reading', state.detail === 'prompt');
  const s = state.shot,
    entry = s.prompts[state.prompt];
  const group = grouped() ? groupFor(s) : null;
  const refs =
    group && state.detail === 'assets'
      ? groupTask(s, group).inputs
      : state.detail === 'prompt' && state.promptSource === 'storyboard' && entry?.task.inputs
        ? entry.task.inputs
        : s.videoInputs || [];
  const bar = get('input-heading');
  const active = planGroups().find((g) =>
    s.prompts.some((p) => p.task.id === g.video && refs === p.task.inputs)
  );
  bar.textContent = active
    ? active.id + ' 上传顺序'
    : refs === s.videoInputs
      ? '本镜参考'
      : entry?.task.id === s.id + ':video'
        ? num(s) + ' 单镜上传顺序'
        : '提示词参考';
  bar.append(el('small', refs.length));
  const parent = get('inputs');
  parent.replaceChildren();
  parent.scrollLeft = 0;
  get('source-panel').hidden =
    !refs.length || (state.detail === 'prompt' && state.promptSource === 'submission');
  refs.forEach((r, i) => {
    const a = libraryById.get(r.id),
      code = effectCode(r),
      text = (code ? code + ' · ' : '') + (a ? labelOf(a) : r.label);
    const item = button(
      '',
      () => openAsset(a, refs.map((i) => libraryById.get(i.id)).filter(Boolean)),
      'ref'
    );
    if (code) item.classList.add('effect-ref');
    item.disabled = !a;
    item.title = [text, value(r.use), value(r.ignore) && '排除 ' + value(r.ignore)]
      .filter(Boolean)
      .join('\n');
    if (a?.image) item.append(picture(a.image, text));
    item.append(el('b', i + 1, 'mono'), el('span', text));
    parent.append(item);
  });
  for (const opt of detail.querySelectorAll('option')) opt.textContent = simp(opt.textContent);
  if (state.detail === 'prompt' && state.promptSource === 'storyboard' && entry)
    showPromptScope(s, entry, refs);
}
function renderMonitor() {
  const s = state.shot,
    a = still(s),
    shotKey = get('shot-heading');
  const group = grouped() ? groupFor(s) : null;
  state.prompt = group ? s.prompts.findIndex((p) => p.task.id === group.video) : 0;
  if (group) state.promptSource = 'storyboard';
  document.querySelector('[data-detail="assets"]').textContent = group ? '合并段详情' : '镜头详情';
  document.querySelector('[data-detail="review"]').textContent = group ? '本镜验收' : '验收记录';
  for (const [id, word] of [
    ['previous', '上一'],
    ['next', '下一'],
  ]) {
    const label = word + (group ? '段' : '镜');
    get(id).title = label;
    get(id).setAttribute('aria-label', label);
  }
  const index = group ? planGroups().indexOf(group) : data.shots.indexOf(s);
  get('previous').disabled = index <= 0;
  get('next').disabled = index === (group ? planGroups() : data.shots).length - 1;
  shotKey.replaceChildren(
    el('span', group ? group.id + ' / ' + num(s) : s.id, 'mono'),
    el('strong', titleOf(s)),
    el('small', s.sceneName)
  );
  get('take-status').textContent = activeTake()?.status || '试片待制作';
  const has = !!a?.image && !activeTake()?.clip;
  get('preview').hidden = !has;
  get('no-clip').hidden = has || !!activeTake()?.clip;
  if (has) {
    get('poster').src = a.image;
    get('poster').alt = labelOf(a);
    get('badge').replaceChildren(
      icon('camera'),
      document.createTextNode(a.shot ? '关键画面' : (setup(s) || '') + ' 机位 · 空景')
    );
  }
  setComparison(s, a, has);
  if (get('film').dataset.episode !== data.episode) makeRail();
  if (!animating) positionAt(s.start);
  if (state.view === 'shots') get('monitor').scrollTop = 0;
}
let position = 0,
  zoom = 1,
  rate = 1,
  animating = false,
  playing = false,
  frameId,
  last;
const total = () => data.shots.at(-1).end;
function makeRail() {
  const film = get('film');
  film.replaceChildren();
  film.dataset.episode = data.episode;
  get('mode').hidden = !data.fullGroups;
  get('merged').setAttribute('aria-pressed', grouped());
  get('individual').setAttribute('aria-pressed', !grouped());
  get('timeline').classList.toggle('grouped', grouped());
  get('length').textContent =
    (grouped() ? planGroups().length + ' 段' : data.shots.length + ' 镜') + ' · ' + total() + ' 秒';
  get('scrub').max = total();
  if (grouped()) buildGroups(film);
  else
    for (const s of data.shots) {
      const b = button('', () => pickShot(s, true), 'segment');
      b.style.width = (s.duration / total()) * 100 + '%';
      b.title = num(s) + ' · ' + titleOf(s) + ' · ' + s.duration + 's';
      b.setAttribute('aria-label', b.title);
      if (posterOf(s)) b.append(picture(posterOf(s), ''));
      b.append(el('span', num(s), 'mono'));
      film.append(b);
    }
  setZoom(zoom);
}
function setZoom(n) {
  zoom = Math.min(5, Math.max(1, n));
  const rail = get('rail');
  // Keep time proportional. Reserve the narrowest label on the whole rail,
  // never widen individual shots and push later cuts off their timecodes.
  const minimum = grouped() ? 0 : data.shots.reduce((width, shot) => {
    if (!(shot.duration > 0)) return width;
    const label = 7 * num(shot).length + 6; // 11px mono, padding and segment borders
    return Math.max(width, Math.ceil(label * total() / shot.duration));
  }, 660);
  rail.style.minWidth = minimum * zoom + 'px';
  rail.style.width = zoom * 100 + '%';
  get('minus').disabled = zoom <= 1;
  get('plus').disabled = zoom >= 5;
  const ticks = get('ticks');
  ticks.replaceChildren();
  const step = Math.max(1, Math.ceil((total() * 62) / (ticks.clientWidth || 1000)));
  if (grouped()) {
    for (const g of planGroups()) {
      const start = shotById(g.from).start;
      const tick = el('span', clock(start), 'mono');
      tick.style.left = (start / total()) * 100 + '%';
      ticks.append(tick);
    }
    const end = el('span', clock(total()), 'mono');
    end.style.right = '0';
    ticks.append(end);
  } else {
    const width = ticks.clientWidth;
    const last = el('span', clock(total()), 'mono');
    last.style.right = '0';
    ticks.append(last);
    const reserve = last.offsetWidth + 42;
    const marks = document.createDocumentFragment();
    for (let i = 0; i < total(); i += step) {
      // Leave the end time intact instead of clipping the final numeric mark.
      if (i > 0 && width * (1 - i / total()) < reserve) break;
      const t = el('span', clock(i).slice(0, 5), 'mono');
      t.style.left = (i / total()) * 100 + '%';
      marks.append(t);
    }
    ticks.prepend(marks);
  }
  alignRail();
}
function alignRail() {
  const sc = get('scroll-track'),
    px = (get('rail').offsetWidth * position) / total();
  if (px < sc.scrollLeft || px > sc.scrollLeft + sc.clientWidth - 2)
    sc.scrollLeft = Math.max(0, px - sc.clientWidth * 0.25);
}
function positionAt(sec, select = false) {
  position = Math.min(total(), Math.max(0, sec));
  if (select) {
    const s = data.shots.find((s) => s.end > position) || data.shots.at(-1);
    if (s !== state.shot) {
      animating = true;
      pickShot(s, true);
      animating = false;
    }
  }
  get('needle').style.left = (position / total()) * 100 + '%';
  get('scrub').value = position;
  get('timer').replaceChildren(el('b', clock(position)), el('span', ' / ' + clock(total())));
  const item =
    get('film').children[
      grouped() ? planGroups().indexOf(groupFor(state.shot)) : data.shots.indexOf(state.shot)
    ];
  if (item && !item.hasAttribute('aria-current')) {
    get('film').querySelector('[aria-current]')?.removeAttribute('aria-current');
    item.setAttribute('aria-current', 'true');
  }
  alignRail();
}
function stopPreview() {
  playing = false;
  cancelAnimationFrame(frameId);
  get('play').replaceChildren(icon('play'));
  get('play').setAttribute('aria-label', '播放分镜参考');
  get('play').title = '播放分镜参考 (空格)';
}
function run() {
  if (playing) {
    stopPreview();
    return;
  }
  if (displayAsset !== still(state.shot)) renderMonitor();
  clearComparison();
  if (position >= total()) positionAt(0, true);
  playing = true;
  clip.pause();
  last = performance.now();
  get('play').replaceChildren(icon('pause'));
  get('play').setAttribute('aria-label', '暂停');
  get('play').title = '暂停 (空格)';
  function tick(now) {
    if (!playing) return;
    positionAt(position + (Math.max(0, now - last) / 1000) * rate, true);
    last = now;
    if (position >= total()) stopPreview();
    else frameId = requestAnimationFrame(tick);
  }
  frameId = requestAnimationFrame(tick);
}
get('scrub').oninput = (e) => {
  stopPreview();
  positionAt(+e.target.value, true);
};
get('play').onclick = run;
get('speed').onclick = (e) => {
  rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : rate === 2 ? 0.5 : 1;
  e.target.textContent = rate + '×';
};
get('minus').onclick = () => setZoom(zoom - 1);
get('plus').onclick = () => setZoom(zoom + 1);
get('fit').onclick = () => {
  setZoom(1);
  get('scroll-track').scrollLeft = 0;
};
get('full').onclick = () => {
  document.body.classList.toggle('focus');
  get('full').setAttribute('aria-pressed', document.body.classList.contains('focus'));
};
get('browse').onclick = () => selectView('asset-library');
get('preview').onclick = () => {
  const a = displayAsset || still(state.shot);
  openAsset(
    a,
    a.shot
      ? data.shots.map(still).filter((a, i, arr) => a && arr.indexOf(a) === i)
      : data.library.filter((x) => category(x) === '机位')
  );
};
new ResizeObserver(() => {
  if (get('scroll-track').clientWidth) setZoom(zoom);
}).observe(get('scroll-track'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPreview();
});
clip.addEventListener('play', stopPreview);
document.addEventListener('focusin', (e) => {
  if (e.target.matches('textarea,input[type=search],select')) stopPreview();
});
function category(a) {
  if (a.shot) return '关键画面';
  if (a.label.includes('取景')) return '三维白模';
  if (/場景機位|機位背景圖/.test(a.label)) return '机位';
  return { S: '场景', C: '角色', P: '道具', F: '特效' }[a.label[0]] || '其他';
}
const dialog = get('dialog'),
  body = get('dialog-body');
function modal(title, type) {
  stopPreview();
  clip.pause();
  get('dialog-title').textContent = title;
  body.replaceChildren();
  dialog.className = type;
  dialog.append(get('feedback'));
  if (!dialog.open) dialog.showModal();
  get('close').focus({ preventScroll: true });
  body.scrollTop = 0;
}
dialog.addEventListener('close', () => document.body.append(get('feedback')));
get('close').onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) {
    let r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
};
get('export').onclick = () => {
  modal('导出 · ' + data.episode, 'small-dialog');
  for (const a of data.exports) {
    const l = link(simp(a.label), a.url, 'button');
    l.download = '';
    l.append(icon('export'));
    body.append(l);
  }
  if (episodeNotes().length) body.append(button('下载验收备注', downloadNotes, 'button'));
};
get('help').onclick = () => {
  modal('键盘快捷键', 'small-dialog');
  for (const [key, text] of [
    ['←  →', '切换合并段、单镜或预览图片'],
    ['Space', '播放或暂停分镜参考'],
    ['F', '开关专注模式'],
    ['/', '搜索当前镜头列表或素材库'],
    ['Esc', '关闭预览或退出专注模式'],
  ]) {
    const p = el('p', text);
    p.append(el('kbd', key));
    body.append(p);
  }
};
function revealAsset(id) {
  const a = libraryById.get(id);
  if (a) openAsset(a, data.library);
}
function usageText(a) {
  const u = data.assetUsage?.[a.id];
  if (!u) return '';
  const name = {
    image: '图片参考',
    text: '文字描述',
    post: '后期',
    spare: '备用',
    source: '制图来源',
    optional: '可选参考',
    unassigned: '待分配',
  }[u.mode];
  return name + ' · ' + u.shots.length + ' 镜 · ' + u.merges.length + ' 段';
}
function openAsset(a, arr) {
  if (!a) return;
  modal(labelOf(a), 'viewer');
  const stage = el('div', null, 'lightbox'),
    side = el('div', null, 'asset-info');
  if (a.image) {
    const img = picture(a.image, labelOf(a));
    img.title = '点击切换原始尺寸';
    img.onclick = () => stage.classList.toggle('zoomed');
    stage.append(img);
  }
  if (arr.length > 1) {
    for (const n of [-1, 1]) {
      const b = button(
        '',
        () => openAsset(arr[(arr.indexOf(a) + n + arr.length) % arr.length], arr),
        n === 1 ? 'forward' : 'back'
      );
      b.append(icon('right'));
      b.setAttribute('aria-label', n === 1 ? '下一张' : '上一张');
      body.append(b);
    }
  }
  const row = assetRow(a);
  side.append(el('small', simp(a.label)));
  const links = el('div', null, 'asset-tools');
  if (a.image) {
    const save = link('下载原图', a.image, 'primary');
    save.download = '';
    links.append(save);
  }
  const u = data.assetUsage?.[a.id];
  for (const s of data.shots.filter(
    (s) => (s.videoInputs || []).some((i) => i.id === a.id) || s.frameAssets.some((i) => i.id === a.id)
  )) {
    links.append(
      button(
        '镜 ' + num(s),
        () => {
          dialog.close();
          selectView('shots');
          switchMode(false);
          state.detail = 'prompt';
          pickShot(s, true);
          scrollToPrompts();
        },
        'button'
      )
    );
  }
  for (const g of planGroups().filter((g) => u?.merges.includes(g.id))) {
    links.append(
      button(
        g.id,
        () => {
          dialog.close();
          selectView('shots');
          switchMode(true);
          state.detail = 'prompt';
          chooseGroup(g);
          if (!grouped()) {
            state.prompt = state.shot.prompts.findIndex((p) => p.task.id === g.video);
            state.promptSource = 'storyboard';
            showDetail();
          }
          scrollToPrompts();
        },
        'button group-jump'
      )
    );
  }
  side.append(links);
  const content = row.querySelector('.asset-body');
  content.querySelector('img')?.remove();
  if (u) {
    const nav = content.querySelector('.asset-usage');
    if (nav) {
      nav.previousElementSibling.textContent = usageText(a) + ' · 共 ' + u.count + ' 个视频任务';
      nav.remove();
    }
    if (u.mode === 'unassigned')
      side.append(el('p', '本集未记录引用。请核对分镜或标记用途。', 'usage-notice'));
  }
  if (a.shot) content.querySelector('.asset-tools button')?.remove();
  side.append(content);
  body.append(stage, side);
}
function showActionDirection(article) {
  const { styles, rounds, comparisons = [] } = data.actionDirection;
  const names = new Map(styles.map((s) => [s.id, s.name]));
  const head = el('header', null, 'reader-header');
  head.append(
    el('h1', '动作编排'),
    el('span', '静态检查 · ' + rounds.length + ' 回合'),
    el('span', '动作衔接和音画同步待试片核对', 'muted')
  );
  article.append(head);
  if (comparisons.length) {
    const review=el('details',null,'film-comparisons');
    review.append(el('summary','相似回合 · '+comparisons.length+' 组需比较实际表演'));
    for (const pair of comparisons) {
      const item=el('div',null,'film-tools');
      item.append(openShotButton(pair.from),openShotButton(pair.to),el('span',pair.reason));
      review.append(item);
    }
    article.append(review);
  }
  if (styles.length) {
    const cast = el('section', null, 'action-styles');
    cast.setAttribute('aria-label', '角色动作风格');
    for (const { id, name, style } of styles) {
      const character = el('div');
      character.append(el('h2', name || id), el('p', style));
      cast.append(character);
    }
    article.append(cast);
  }
  if (!rounds.length) {
    article.append(el('p', '本集尚未编排回合。', 'muted'));
    return;
  }
  const layout = el('div', null, 'action-layout');
  const index = el('nav', null, 'action-index');
  index.setAttribute('aria-label', '回合时间线');
  index.append(el('h2', '回合时间线'), el('small', '成片时间 · 共 ' + clock(total())));
  const list = el('div');
  for (const [i, round] of rounds.entries()) {
    const lead = names.get(round.lead) || round.lead;
    const label = '第 ' + (i + 1) + ' 回合';
    const time = clock(round.start) + ' – ' + clock(round.end);
    const section = el('section', null, 'action-round');
    const title = el('h2', label + ' · ' + lead + ' 主导');
    title.tabIndex = -1;
    const jump = button('', () => {
      title.focus({ preventScroll: true });
      section.scrollIntoView({ block: 'start' });
    });
    const bar = el('span', null, 'action-range');
    const span = el('span');
    span.style.marginLeft = 100 * round.start / total() + '%';
    span.style.width = 100 * (round.end - round.start) / total() + '%';
    bar.append(span);
    jump.append(el('strong', label + ' · ' + lead), el('small', time, 'mono'), bar);
    if (round.note || round.warnings.length) {
      jump.append(el('small', [round.note && '待返修', round.warnings.length && round.warnings.length + ' 条提示']
        .filter(Boolean).join(' · '), 'action-flag'));
    }
    index.append(jump);
    const header = el('header');
    const back = button('回到时间线', () => jump.focus());
    header.append(title, el('small', time, 'mono'), back);
    section.append(header);
    const summary = el('dl', null, 'action-summary');
    const line = (key, text, kind) => {
      if (text) summary.append(el('dt', key, kind), el('dd', text, kind));
    };
    line('动作模式', round.pattern);
    if (round.body) {
      const {pose,travel,tempo,response,emotion}=round.body;
      line('身体表演', '姿态 · '+pose+' ／ 移动 · '+travel+' ／ 节奏 · '+tempo+' ／ 承接 · '+response+' ／ 情绪 · '+emotion);
    }
    line('回合结果', round.result);
    line('刻意呼应', round.echo, 'action-echo');
    line('待返修', round.note, 'action-note');
    for (const warning of round.warnings) line('静态提示', warning, 'action-warning');
    section.append(summary);
    for (const shot of round.shots) section.append(actionShot(shot));
    list.append(section);
  }
  layout.append(index, list);
  article.append(layout);
}

function openShotButton(id) {
  const open = button(id, () => {
    const target = shotById(id);
    get('filter').value = '';
    get('takes-only').checked = false;
    selectView('shots');
    switchMode(false);
    state.detail = 'assets';
    pickShot(target, true);
    get('shot-heading').focus();
  }, 'button');
  open.setAttribute('aria-label', '查看分镜 ' + id);
  open.append(icon('arrow'));
  return open;
}

function actionShot(shot) {
  const row = el('div', null, 'action-shot');
  const timing = el('div');
  const open = openShotButton(shot.id);
  open.dataset.actionShot = shot.id;
  timing.append(open, el('small', clock(shot.start) + ' – ' + clock(shot.end), 'mono'));
  const movement = el('div', null, 'action-movement');
  movement.append(el('h3', '身体变化'), el('p', shot.action));
  for (const beat of shot.beats) {
    const item = el('div', null, 'action-beat');
    item.append(el('span', beat.at == null ? '顺接' : '+' + beat.at + 's', 'mono'), el('p', beat.text));
    movement.append(item);
  }
  const cues = el('dl', null, 'action-cues');
  for (const [key, text] of [
    ['摄影', [simp(shot.size), simp(shot.camera)].filter(Boolean).join(' · ')],
    ['音效', shot.sound],
    ['特效', shot.fx.join('、')],
  ]) {
    cues.append(el('dt', key), el('dd', text || '—'));
  }
  row.append(timing, movement, cues);
  return row;
}

function showAssetLibrary(article) {
  const head = el('header', null, 'reader-header'),
    search = el('input'),
    grid = el('div', null, 'gallery'),
    filters = el('div', null, 'filters');
  search.id = 'asset-search';
  search.type = 'search';
  search.placeholder = '搜索名称、镜号、合并段或待分配';
  search.setAttribute('aria-label', search.placeholder);
  head.append(el('h1', '素材库'), search);
  article.append(head, filters, grid);
  let cat = '全部';
  const list = [...data.library],
    cats = ['全部', '角色', '场景', '机位', '道具', '特效', '关键画面', '三维白模', '其他'];
  const match = (a, c) => c === '全部' || category(a) === c;
  list.sort((a, b) => cats.indexOf(category(a)) - cats.indexOf(category(b)));
  function update() {
    grid.replaceChildren();
    const q = search.value.trim().toLowerCase(),
      items = list.filter(
        (a) =>
          match(a, cat) &&
          [
            a.id,
            a.name,
            a.shot,
            labelOf(a),
            simp(a.label),
            category(a),
            usageText(a),
            ...(data.assetUsage?.[a.id]?.shots || []),
            ...(data.assetUsage?.[a.id]?.merges || []),
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)
      );
    for (const b of filters.children) b.setAttribute('aria-pressed', b.dataset.cat === cat);
    for (const a of items) {
      const card = button('', () => openAsset(a, items), 'card');
      if (a.image) {
        const img = picture(a.image, labelOf(a));
        img.loading = 'lazy';
        img.onerror = () => img.replaceWith(el('span', '图片不可用'));
        card.append(img);
      } else card.append(el('span', assetStatus(a)));
      card.append(el('strong', labelOf(a)), el('small', simp(a.label)));
      if (data.assetUsage?.[a.id])
        card.append(el('small', usageText(a), 'usage ' + data.assetUsage[a.id].mode));
      grid.append(card);
    }
    if (!items.length) grid.append(el('p', '没有匹配的素材', 'muted'));
  }
  for (const c of cats) {
    const count = list.filter((a) => match(a, c)).length;
    if (!count) continue;
    const b = button(c + '  ' + count, () => {
      cat = c;
      update();
    });
    b.dataset.cat = c;
    filters.append(b);
  }
  search.oninput = update;
  update();
}
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,select,textarea,video,[contenteditable]'))
    return;
  if (dialog.open) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      body.querySelector(e.key === 'ArrowRight' ? '.forward' : '.back')?.click();
    }
    return;
  }
  if (e.key === '/') {
    const field = state.view === 'shots' ? get('filter') : get('asset-search');
    if (field) {
      e.preventDefault();
      field.focus();
    }
  }
  if (state.view !== 'shots') return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    get(e.key === 'ArrowRight' ? 'next' : 'previous').click();
  }
  if (
    e.code === 'Space' &&
    (!e.target.closest('button,a,summary') || e.target.closest('.shot-row,.segment,#play'))
  ) {
    e.preventDefault();
    run();
  }
  if (e.key.toLowerCase() === 'f' || (e.key === 'Escape' && document.body.classList.contains('focus')))
    get('full').click();
});
let displayAsset = null;
const compare = button('白模对照', toggleCompare, 'compare'),
  swap = button('查看机位', toggleShot, 'swap');
const wipe = el('div', null, 'wipe'),
  guide = el('img'),
  divider = el('i'),
  slider = el('input');
slider.type = 'range';
slider.setAttribute('aria-label', '白模对照比例');
guide.alt = '对应机位白模';
wipe.append(guide, divider, slider);
document.querySelector('.screen').append(wipe, compare, swap);
function resetSlider() {
  const t = slider.value + '%';
  guide.style.clipPath = 'inset(0 ' + (100 - slider.value) + '% 0 0)';
  divider.style.left = t;
}
slider.oninput = resetSlider;
function clearComparison() {
  wipe.hidden = true;
  compare.textContent = '白模对照';
  compare.setAttribute('aria-pressed', 'false');
}
function cameraAsset(s) {
  const view = s.direction || {};
  const ids = [
    ...(s.videoInputs || []).map((r) => r.id),
    'asset:' + s.scene + ' 場景機位 ' + view.cell,
    'asset:' + view.setup + ' 機位背景圖',
  ];
  return ids.map((id) => libraryById.get(id)).find((a) => a?.image && category(a) === '机位');
}
function setComparison(s, a, has) {
  clearComparison();
  displayAsset = a;
  swap.hidden = !has || !a.shot || !cameraAsset(s)?.image;
  swap.textContent = '查看空景';
  const idx = cameraAsset(s)?.label.match(/機位 (\d+)/)?.[1] || s.direction?.cell;
  const white = libraryById.get('asset:' + s.scene + ' 第 ' + idx + ' 格取景參考圖');
  compare.hidden = !has || !!a?.shot || !white?.image;
  if (white?.image) guide.src = white.image;
}
function toggleCompare() {
  stopPreview();
  if (!wipe.hidden) {
    clearComparison();
    return;
  }
  wipe.hidden = false;
  compare.setAttribute('aria-pressed', 'true');
  compare.textContent = '退出对照';
  slider.value = 50;
  resetSlider();
}
function toggleShot() {
  stopPreview();
  clearComparison();
  const s = state.shot;
  displayAsset = displayAsset.shot ? cameraAsset(s) : still(s);
  get('poster').src = displayAsset.image;
  get('poster').alt = labelOf(displayAsset);
  get('badge').replaceChildren(
    icon('camera'),
    document.createTextNode(displayAsset.shot ? '关键画面' : setup(s) + ' 机位 · 空景')
  );
  swap.textContent = displayAsset.shot ? '查看空景' : '返回关键画面';
  compare.hidden = !!displayAsset.shot;
}
document.querySelector('[data-view="shots"]').setAttribute('aria-current', 'page');
startDesk();
function openLibraryRoute() {
  if (location.hash === '#library') selectView('asset-library');
}
window.addEventListener('hashchange', openLibraryRoute);
openLibraryRoute();
