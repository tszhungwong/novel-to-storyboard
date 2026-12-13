// Editorial annotations are never model instructions. The edit clock belongs to shots.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const clean = v => v.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
const seconds = n => Math.round(n * 1e6) / 1e6;
const keysOnly = (obj, allowed) => Object.keys(obj).every(k => k.startsWith('_') || allowed.includes(k));

export function actionDirection(input, shots, { characters, effects, language, sceneId, err, warn }) {
  if (input === undefined) return;
  if (!object(input) || !keysOnly(input, ['styles', 'rounds']) || !object(input.styles) ||
      !Object.keys(input.styles).some(k => !k.startsWith('_')) || !Array.isArray(input.rounds) || !input.rounds.length) {
    err('action_direction', '請提供非空的 styles 角色風格表及 rounds 回合清單，時間與節拍沿用分鏡');
    return;
  }
  const value = v => {
    const s = object(v) ? v[language] ?? v.zh ?? v.en : v;
    return text(s) ? s.trim() : '';
  };
  const styles = [];
  const ids = new Set();
  for (const [id, style] of Object.entries(input.styles)) {
    if (id.startsWith('_')) continue;
    const actor = characters.get(id)?.c;
    if (!actor || actor.id !== id || !text(style)) {
      err('action_direction.styles', id + ' 請使用設定檔角色本名編號及非空文字，不填造型編號');
      continue;
    }
    ids.add(id);
    styles.push({id, name: actor.name || id, style: style.trim()});
  }
  const positions = new Map(shots.map((shot,i) => [shot.id, i]));
  const starts = [0];
  for (const shot of shots) starts.push(starts.at(-1) + Number(shot.duration));
  const projectShot = (shot, index) => {
    const fx = new Set();
    for (const entry of Array.isArray(shot.fx) ? shot.fx : []) {
      const id = typeof entry === 'string' ? entry : entry?.id;
      if (id) fx.add(id);
    }
    for (const ref of Array.isArray(shot.video_inputs?.references) ? shot.video_inputs.references : []) {
      const id = value(ref?.asset).split(/\s/)[0];
      if (effects.has(id)) fx.add(id);
    }
    const beats = (shot.video_beats || []).map(b => ({at: b.at, text: value(b.text)}));
    if (!beats.length && value(shot.motion)) beats.push({text: value(shot.motion)});
    return {
      id: shot.id, start: seconds(starts[index]), end: seconds(starts[index+1]),
      action: value(shot.action), camera: value(shot.camera), size: value(shot.size),
      sound: [value(shot.ambient_sound), value(shot.sound)].filter(Boolean).join(' · '),
      fx: [...fx].map(id => [id, value(effects.get(id)?.name)].filter(Boolean).join(' ')), beats,
    };
  };
  const rounds = [];
  const patterns = new Map(), results = new Map();
  const scene = shot => JSON.stringify([shot.scene, sceneId(shot)]);
  let last = -1, lastScene;
  for (const [i,r] of input.rounds.entries()) {
    const where = 'action_direction.rounds[' + i + ']';
    if (!object(r) || !keysOnly(r,['from','to','lead','pattern','result','echo','note']) ||
        !['lead','from','to','pattern','result'].every(k => text(r[k])) ||
        ['echo','note'].some(k => r[k] !== undefined && !text(r[k]))) {
      err(where, '每回合要填 from、to、lead、pattern、result，選填 echo、note，皆用非空文字');
      continue;
    }
    const begin = positions.get(r.from), end = positions.get(r.to);
    if (begin === undefined || end === undefined || begin > end || begin <= last) {
      err(where, r.from + ' 至 ' + r.to + ' 請按分鏡順序指定存在且不重疊的鏡頭範圍');
      continue;
    }
    const members = shots.slice(begin, end+1);
    const key = scene(members[0]);
    if (members.some(s => scene(s) !== key)) {
      err(where, r.from + ' 至 ' + r.to + ' 跨場，請按場次分開編排');
      continue;
    }
    const cast = new Set(members.flatMap(s => (s.cast || []).map(c => characters.get(c.char)?.c.id)).filter(Boolean));
    if (!ids.has(r.lead) || !cast.has(r.lead)) {
      err(where, 'lead ' + r.lead + ' 須有 styles 且在此回合的 cast 中出現');
      continue;
    }
    if (lastScene !== key) { patterns.clear(); results.clear(); }
    const warnings = [];
    for (const [field,seen,title] of [['pattern',patterns,'身體動勢'],['result',results,'局勢變化']]) {
      const signature = clean(r[field]);
      if (!r.echo && signature && seen.has(signature)) {
        warnings.push(title + '與第 ' + seen.get(signature) + ' 回合相同，請比較表演或用 echo 說明呼應');
      }
      seen.set(signature, i+1);
    }
    const items = members.map((s,j) => projectShot(s,begin+j));
    // Only flag a verbatim replay at a cut. Untimed beats are kept untimed.
    for (const [j,item] of items.entries()) {
      const previous = j ? items[j-1] : begin === last+1 && key === lastScene ? rounds.at(-1)?.shots.at(-1) : null;
      const tail = previous?.beats.at(-1)?.text;
      if (!r.echo && tail && clean(tail) && clean(tail) === clean(item.beats[0]?.text || '')) {
        warnings.push(previous.id + ' → ' + item.id + ' 切點前後節拍相同，請核對是否重做動作');
      }
    }
    for (const message of warnings) warn(where, message);
    rounds.push({from:r.from,to:r.to,lead:r.lead,pattern:r.pattern.trim(),result:r.result.trim(),
      ...(r.echo ? {echo:r.echo.trim()} : {}), ...(r.note ? {note:r.note.trim()} : {}),
      start:items[0].start,end:items.at(-1).end,shots:items,warnings});
    last = end;
    lastScene = key;
  }
  return {styles,rounds};
}

export function directionMarkdown(direction, lang='zh') {
  const en = lang === 'en';
  const inline = s => s.replace(/[\r\n]+/g, ' ').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const lines = [en ? '## Action direction' : '## 動作編排', ''];
  for(const s of direction.styles) lines.push('- ' + inline(s.name+' ('+s.id+') · '+s.style));
  for(const [i,r] of direction.rounds.entries()){
    lines.push('', '### '+(en?'Round '+(i+1):'第 '+(i+1)+' 回合')+' · '+r.start+'–'+r.end+'s · '+inline(r.from+' → '+r.to),'',
      '- '+inline(r.lead+' · '+r.pattern+' → '+r.result));
    if (r.echo) lines.push('- '+(en?'Echo':'呼應')+' · '+inline(r.echo));
    if (r.note) lines.push('- '+(en?'To revise':'待返修')+' · '+inline(r.note));
    for (const w of r.warnings) lines.push('- '+(en?'Review':'待複核')+' · '+inline(w));
  }
  return lines.join('\n');
}
