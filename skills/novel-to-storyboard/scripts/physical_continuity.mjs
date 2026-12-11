// Physical facts live in story time. Visibility is declared independently for each framing.
const scaleAnchor = ['同深度比例基準', 'scale against a same-depth reference'];
const characterFields = {
  scale_anchor: scaleAnchor,
  left_hand: ['左手', 'left hand'], right_hand: ['右手', 'right hand'],
  support_foot: ['承重腳', 'weight-bearing foot'], left_ankle: ['左腳踝', 'left ankle'],
  right_ankle: ['右腳踝', 'right ankle'], left_foot: ['左腳', 'left foot'], right_foot: ['右腳', 'right foot'],
  stance: ['姿勢', 'stance'], position: ['所在位置', 'position'], facing: ['身體朝向', 'body facing'],
  gaze: ['視線朝向', 'gaze'], direction: ['移動方向', 'movement direction'], screen_direction: ['畫面動向', 'screen direction'],
};
const propFields = {
  scale_anchor: scaleAnchor,
  holder: ['持有人', 'held by'], hand: ['持物手', 'holding hand'], position: ['所在位置', 'position'],
  state: ['外觀狀態', 'condition'], facing: ['朝向', 'orientation'], direction: ['移動方向', 'movement direction'],
  screen_direction: ['畫面動向', 'screen direction'],
};
const recordKeys = ['subject', 'inherit_from', 'start', 'end', 'changes_at_cut', 'visible', 'start_includes', 'end_includes'];
export const startProseSources = ['first_use', 'motion'];
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (record, key) => Object.prototype.hasOwnProperty.call(record, key);
const isText = (value) => typeof value === 'string' && Boolean(value.trim());
function isFragment(value) {
  return isText(value) || (isRecord(value) && Object.keys(value).length > 0 &&
    Object.entries(value).every(([key, text]) => ['zh', 'en'].includes(key) && isText(text)));
}
const texts = value => isRecord(value) ? Object.values(value) : isText(value) ? [value] : [];
function sideOf(text) {
  const side = /^(左|右)(?:手|腳|足)?$|^(left|right)(?: (?:hand|foot))?$/iu.exec(text.trim());
  return side && (side[1] === '左' || side[2]?.toLowerCase() === 'left' ? 'left' : 'right');
}
const lateralField = key => key === 'hand' || key === 'support_foot';
function sameValue(a, b, key) {
  const equal = (x, y) => x.trim() === y.trim() ||
    (lateralField(key) && sideOf(x) !== null && sideOf(x) === sideOf(y));
  if (typeof a === 'string') return texts(b).some(x => equal(a, x));
  if (typeof b === 'string') return texts(a).some(x => equal(x, b));
  const shared = Object.keys(a).filter(l => has(b, l));
  return shared.length > 0 && shared.every(l => equal(a[l], b[l]));
}
function overlay(snapshot, changes) {
  const next = { ...snapshot };
  for (const [key, value] of Object.entries(changes)) {
    const previous = next[key];
    next[key] = isRecord(previous) && sameValue(previous, value, key)
      ? { ...previous, ...(isRecord(value) ? value : {}) } : value;
  }
  return next;
}
// Only positive, explicit grips and empty hands are evidence. Reaching toward a prop is a different action.
const grip = /^(?:(?:握著|握着|握住|握緊|握持|握|拿著|拿着|拿住|拿|持有|持著|持|端著|端着|端住|端|捏著|抓住|holds?|holding|grips?|gripping|grasps?|grasping|carries|carrying)\s*)?\{(P\d+)(?::[^{}]+)?\}/iu;
const emptyHand = /^(?:空手|空著|空着|手中空無一物|empty(?: hand)?|holding nothing)[.。]?$/iu;
const namedHand = /^(?:(左|右)手|(?:the |her |his |their )?(left|right) hand)\s*/iu;
function handClaims(value, actor, fieldSide) {
  const claims = [];
  for (const text of texts(value)) {
    for (const clause of text.split(/[，。；,;]|\band\s+(?=(?:her |his |their |the )?(?:left|right) hand)/iu)) {
      const fragment = clause.trim();
      const name = namedHand.exec(fragment);
      const side = name ? sideOf(name[1] || name[2]) : fieldSide;
      if (!side) continue;
      const content = name ? fragment.slice(name[0].length).trim() : fragment;
      const held = grip.exec(content);
      if (held || emptyHand.test(content)) claims.push({ actor, side, prop: held?.[1] || null });
    }
  }
  return claims;
}
function checkHands(shot, entries, characters, where, report) {
  for (const stage of ['start', 'end']) {
    const claims = [];
    for (const entry of entries.filter(e => e.kind === 'character')) {
      for (const side of ['left', 'right']) {
        const field = side + '_hand';
        const facts = handClaims(entry[stage][field], entry.subject, side);
        if (facts.some(f => f.side !== side)) report(where, stage + ' ' + entry.subject + '.' + field + ' 內明寫的持物手與欄位側別相反');
        claims.push(...facts);
      }
    }
    if (stage === 'start') for (const cast of shot.cast || []) {
      const actor = characters.get(cast.char)?.c.id;
      if (actor) claims.push(...handClaims(cast.hands, actor));
    }
    for (const entry of entries.filter(e => e.kind === 'prop')) {
      const snapshot = entry[stage];
      const actor = characters.get(snapshot.holder)?.c.id;
      if (!actor) continue;
      const side = texts(snapshot.hand).map(sideOf).find(Boolean);
      const conflict = claims.some(claim =>
        (claim.prop === entry.subject && (claim.actor !== actor || (side && side !== claim.side))) ||
        (!claim.prop && claim.actor === actor && side === claim.side));
      if (conflict) report(where, stage + ' ' + entry.subject + ' 的 holder／hand 與 ' + actor + ' 的手部記錄衝突，請對齊角色自身左右及交接時刻');
    }
  }
}
function facts(value, fields, where, report, reasons = false) {
  if (value === undefined) return {};
  if (!isRecord(value)) { report(where, '請用以身體或道具欄位為鍵的物件'); return {}; }
  const out = {};
  for (const [key, fragment] of Object.entries(value)) {
    if (!has(fields, key)) report(where, '不認得欄位 ' + key);
    else if (!isFragment(fragment)) report(where, key + ' 要填可見狀態的文字或 {zh, en}');
    else {
      if (!reasons && lateralField(key) && new Set(texts(fragment).map(sideOf).filter(Boolean)).size > 1)
        report(where, key + ' 的語言版本指定相反的左右側');
      out[key] = fragment;
    }
  }
  return out;
}
function visibleKeys(list, snapshot, where, report) {
  if (!Array.isArray(list)) { report(where, '用欄位清單列出入畫部位，完全在畫外填 []'); return []; }
  const keys = [];
  for (const key of list) {
    if (typeof key !== 'string' || !has(snapshot, key)) report(where, '所列欄位缺少當刻狀態：' + key);
    else if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

function startCoverage(value, visible, start, where, report) {
  if (value === undefined) return {};
  if (!isRecord(value)) { report(where, '要用 first_use 或 motion 指定已寫出的可見起態'); return {}; }
  const snapshot = Object.fromEntries(visible.map(key => [key, start[key]]));
  const out = {};
  for (const [source, list] of Object.entries(value)) {
    if (!startProseSources.includes(source)) { report(where, '不認得起態文字來源 ' + source); continue; }
    const keys = visibleKeys(list, snapshot, where + '.' + source, report);
    if (keys.length) out[source] = keys;
  }
  return out;
}

/** Each shot resolves once in edit order. The stage masks never carry over from a different framing. */
export function resolvePhysicalContinuity(shots, { characters, props, reusesLast, report }) {
  const resolved = new Map();
  const scenes = new Map();
  for (const [index, shot] of shots.entries()) {
    const rows = shot.physical_continuity;
    if (rows === undefined) continue;
    const where = (shot.id || '鏡頭') + '.physical_continuity';
    if (!Array.isArray(rows)) { report(where, '要填角色與道具的狀態清單'); continue; }
    if (!scenes.has(shot.scene)) scenes.set(shot.scene, new Map());
    const history = scenes.get(shot.scene);
    const seen = new Set(), entries = [];
    for (const [n, row] of rows.entries()) {
      const at = where + '[' + n + ']';
      if (!isRecord(row)) { report(at, '要填含 subject、狀態和可見欄位的物件'); continue; }
      for (const key of Object.keys(row)) if (!recordKeys.includes(key)) report(at, '不認得欄位 ' + key);
      const actor = characters.get(row.subject);
      const prop = props.get(row.subject);
      if (!actor && !prop) { report(at, 'subject 要指向設定檔的角色或道具編號'); continue; }
      const id = actor ? actor.c.id : prop.id;
      if (seen.has(id)) { report(at, id + ' 在本鏡已登記'); continue; }
      seen.add(id);
      const fields = actor ? characterFields : propFields;
      const previous = history.get(id);
      if (row.inherit_from !== undefined && (!previous || row.inherit_from !== previous.shot)) {
        report(at, 'inherit_from 要指向同場同一對象最近一次登記的鏡號' + (previous ? ' ' + previous.shot : '；目前沒有來源'));
      } else if (previous && previous.index + 1 !== index && row.inherit_from === undefined) {
        report(at, id + ' 再入鏡，請以 inherit_from 明確承接 ' + previous.shot + ' 的尾態');
      }
      const incoming = facts(row.start, fields, at + '.start', report);
      const delta = facts(row.end, fields, at + '.end', report);
      const changes = facts(row.changes_at_cut, fields, at + '.changes_at_cut', report, true);
      for (const key of Object.keys(changes)) {
        if (!previous || !has(previous.end, key) || !has(incoming, key))
          report(at, 'changes_at_cut.' + key + ' 需要來源尾態及本鏡明填的起態');
        else if (reusesLast(shot)) report(at, '沿用上一鏡實際末幀時無法在切點改動 ' + key);
      }
      for (const [key, value] of Object.entries(incoming)) {
        if (previous && has(previous.end, key) && !sameValue(previous.end[key], value, key) && !changes[key]) {
          report(at, previous.shot + ' 尾態與本鏡 ' + id + '.' + key + ' 起態衝突（' +
            JSON.stringify(previous.end[key]) + ' → ' + JSON.stringify(value) + '）。鏡內變化寫進 end，剪接省略或反打投影改變用 changes_at_cut 說明');
        }
      }
      const inherited = { ...previous?.end };
      // Screen projection belongs to the setup. Anatomical and world-space fields survive reverse angles.
      if (previous && previous.setup !== shot.setup) delete inherited.screen_direction;
      const start = overlay(inherited, incoming);
      const end = overlay(start, delta);
      if (!Object.keys(end).length) report(at, '初次登記須提供至少一項狀態');
      const mask = row.visible;
      const masks = Array.isArray(mask) ? { start: mask, end: mask } : isRecord(mask) ? mask : {};
      for (const key of Object.keys(masks)) if (!['start', 'end'].includes(key)) report(at + '.visible', '不認得階段 ' + key);
      const visible = { start: visibleKeys(masks.start, start, at + '.visible.start', report),
        end: visibleKeys(masks.end, end, at + '.visible.end', report) };
      const startIncludes = startCoverage(row.start_includes, visible.start, start, at + '.start_includes', report);
      const endIncludes = row.end_includes === undefined ? [] :
        visibleKeys(row.end_includes, Object.fromEntries(visible.end.map(key => [key, end[key]])), at + '.end_includes', report);
      const castEntry = actor && (shot.cast || []).find(e => characters.get(e.char)?.c.id === id);
      if (actor && !castEntry && (visible.start.length || visible.end.length)) {
        report(at, '可見的角色 ' + id + ' 須列入 cast，局部入鏡可填 partial');
      }
      entries.push({ subject: id, displayId: castEntry?.char || id, kind: actor ? 'character' : 'prop',
        start, end, visible, ...(Object.keys(startIncludes).length ? { startIncludes } : {}),
        ...(endIncludes.length ? { endIncludes } : {}), ...(previous ? { inherit_from: previous.shot } : {}) });
      history.set(id, { shot: shot.id, setup: shot.setup, index, end });
    }
    checkHands(shot, entries, characters, where, report);
    resolved.set(shot, entries);
  }
  return resolved;
}

export function changesVisibleHand(entries = []) {
  return entries.some(({ kind, start, end, visible }) => {
    const keys = kind === 'character' ? ['left_hand', 'right_hand'] : ['holder', 'hand'];
    return keys.some(key => (visible.start.includes(key) || visible.end.includes(key)) &&
      has(start, key) && has(end, key) && !sameValue(start[key], end[key], key));
  });
}

export function physicalPromptKeys(entry, stage, { endProse = false, startSources = [] } = {}) {
  const visible = entry.visible[stage];
  if (stage === 'start') return visible.filter(key => !startSources.some(source => entry.startIncludes?.[source]?.includes(key)));
  return endProse ? visible.filter(key => !entry.endIncludes?.includes(key)) : visible;
}

export function visiblePhysicalFacts(entries, stage, lang, { subjectName, render, ...coverage }) {
  const out = [];
  for (const entry of entries || []) {
    const fields = entry.kind === 'character' ? characterFields : propFields;
    const parts = [];
    for (const key of physicalPromptKeys(entry, stage, coverage)) {
      const value = render(entry[stage][key], key);
      if (value) parts.push(fields[key][lang === 'en' ? 1 : 0] + (lang === 'en' ? ': ' : '：') + value);
    }
    if (parts.length) out.push(subjectName(entry) + (lang === 'en' ? ' — ' : '，') + parts.join(lang === 'en' ? ', ' : '，'));
  }
  return out.join(lang === 'en' ? '. ' : '。');
}
