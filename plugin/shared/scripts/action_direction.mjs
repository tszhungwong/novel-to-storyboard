// Editorial annotations are never model instructions. The edit clock belongs to shots.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const clean = v => v.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
const seconds = n => Math.round(n * 1e6) / 1e6;
const keysOnly = (obj, allowed) => Object.keys(obj).every(k => k.startsWith('_') || allowed.includes(k));

// A small movement vocabulary for comparison, never a verdict on performance.
// Keep direction and sequence. Require more than one distinct observable change.
function gestureKey(items) {
  const moves = [];
  for (const beat of items.flatMap(item=>item.beats)) {
    if (/(?:沒有|没有|並未|未曾|並不|并不|不再|\b(?:never|not)\b)/iu.test(beat.text)) return;
    const text = clean(beat.text)
      .replace(/(?:回到|退回|回歸|回归|歸|归|站回|又在|回)(?:了|原來的|原来的)?(?:原位|起點|起点|原地|原處|原处|出發處|出发处|原先位置)/gu,'歸位')
      .replace(/(?:抬起?|揚起?|扬起?)(?:雙|双)?(?:眼|頭|头)|仰首|往上看/gu,'抬眼')
      .replace(/低(?:下)?(?:頭|头)|垂(?:下)?(?:眼|眸)|俯首/gu,'垂眼')
      .replace(/回望|回頭|回头|回首|轉頭|转头/gu,'回望')
      .replace(/(?:蹲下|下蹲|屈膝|蹲低)/gu,'下蹲')
      .replace(/(?:定住|止步|停步|停住|停下|站定|收步)/gu,'停住')
      .replace(/(?:側|侧|橫|横)?(?:往|向)?([左右])(?:側|侧)?(?:移|跨|挪|走|橫跨|横跨|踏|一步|滑)/gu,'$1移');
    moves.push(...(text.match(/歸位|[左右]移|抬眼|垂眼|回望|下蹲|停住|起身|轉身|转身/gu)||[]));
  }
  if (new Set(moves).size>=2) return moves.join(' → ');
}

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
  const performances = new Map(), patterns = new Map(), results = new Map(), sequences = new Map(), gestures = new Map();
  const pairs = new Map();
  const scene = shot => JSON.stringify([shot.scene, sceneId(shot)]);
  let last = -1, lastScene;
  for (const [i,r] of input.rounds.entries()) {
    const where = 'action_direction.rounds[' + i + ']';
    if (!object(r) || !keysOnly(r,['from','to','lead','pattern','result','echo','note','body']) ||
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
    if (lastScene !== key) { performances.clear(); patterns.clear(); results.clear(); sequences.clear(); gestures.clear(); }
    const warnings = [];
    // Keep the evidence even for an intentional echo. Never infer similarity
    // from the shared actor, camera choice or timing alone.
    const compare = (from, to, reason) => {
      const id = JSON.stringify([from,to]);
      if (!pairs.has(id)) pairs.set(id, {from,to,reasons:[]});
      const pair = pairs.get(id);
      pair.reasons.push(reason);
      if (r.echo) pair.echo = r.echo.trim();
    };
    for (const [field,seen,title] of [['pattern',patterns,'身體動勢'],['result',results,'局勢變化']]) {
      const signature = clean(r[field]);
      if (signature && seen.has(signature)) {
        const prior = seen.get(signature);
        compare(prior.from,r.from,title+'相同');
        if (!r.echo) warnings.push(title + '與第 ' + prior.number + ' 回合相同，請比較表演或用 echo 說明呼應');
      }
      seen.set(signature, {from:r.from, number:i+1});
    }
    if (r.body!==undefined) {
      const axes=['pose','travel','tempo','response','emotion'];
      if(!object(r.body) || !keysOnly(r.body,axes) || !axes.every(k=>text(r.body[k]) && clean(r.body[k]))) {
        err(where,'body 請填 pose、travel、tempo、response、emotion');
        continue;
      }
      const signature=JSON.stringify(axes.map(k=>clean(r.body[k])));
      const prior=performances.get(signature);
      if(prior){
        const reason='姿態、移動、節奏、承接和情緒相同，核對局勢變化';
        compare(prior,r.from,reason);
        if(!r.echo) warnings.push(prior+' → '+r.from+' '+reason);
      }
      performances.set(signature,r.from);
    }
    const items = members.map((s,j) => projectShot(s,begin+j));
    // Compare the performed sequence even when the round summary or cuts
    // changed. Beat boundaries matter, timestamps do not.
    const compareBeats = (id, beats) => {
      const texts = beats.map(b => clean(b.text));
      if (texts.length < 2 || texts.some(t => !t)) return;
      const signature = JSON.stringify(texts);
      const previous = sequences.get(signature);
      if (previous) {
        const reason = texts.length+' 拍動作文字與順序相同';
        compare(previous,id,reason);
        if (!r.echo) warnings.push(previous+' → '+id+' '+reason+'，請核對是否重演');
      }
      sequences.set(signature,id);
    };
    if (items.length > 1 && items.every(item => item.beats.length)) {
      compareBeats(r.from,items.flatMap(item => item.beats));
    }
    for (const [j,item] of items.entries()) {
      compareBeats(item.id,item.beats);
      const previous = j ? items[j-1] : begin === last+1 && key === lastScene ? rounds.at(-1)?.shots.at(-1) : null;
      const tail = previous?.beats.at(-1)?.text;
      if (tail && clean(tail) && clean(tail) === clean(item.beats[0]?.text || '')) {
        compare(previous.id,item.id,'切點前後節拍相同');
        if (!r.echo) warnings.push(previous.id + ' → ' + item.id + ' 切點前後節拍相同，請核對是否重做動作');
      }
    }
    const keyMoves=gestureKey(items);
    if (keyMoves) {
      const prior=gestures.get(keyMoves);
      if (prior && !pairs.has(JSON.stringify([prior,r.from]))) {
        const reason='動勢線索相近「'+keyMoves+'」，請比較路徑、承重與結果';
        compare(prior,r.from,reason);
        if (!r.echo) warnings.push(prior+' → '+r.from+' '+reason);
      }
      gestures.set(keyMoves,r.from);
    }
    for (const message of warnings) warn(where, message);
    rounds.push({...(r.body?{body:r.body}:{}),from:r.from,to:r.to,lead:r.lead,pattern:r.pattern.trim(),result:r.result.trim(),
      ...(r.echo ? {echo:r.echo.trim()} : {}), ...(r.note ? {note:r.note.trim()} : {}),
      start:items[0].start,end:items.at(-1).end,shots:items,warnings});
    last = end;
    lastScene = key;
  }
  const comparisons = Array.from(pairs.values(), ({from,to,reasons,echo}) => ({
    from,to,reason:reasons.join('、')+(echo ? '。核對呼應是否可見：'+echo : ''),
  }));
  return {styles,rounds,...(comparisons.length ? {comparisons} : {})};
}

export function directionMarkdown(direction, lang='zh') {
  const en = lang === 'en';
  const inline = s => s.replace(/[\r\n]+/g, ' ').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const lines = [en ? '## Action direction' : '## 動作編排', ''];
  for(const s of direction.styles) lines.push('- ' + inline(s.name+' ('+s.id+') · '+s.style));
  for (const p of direction.comparisons || []) lines.push('- '+(en?'Compare':'並看')+' · '+inline(p.from+' ↔ '+p.to+' · '+p.reason));
  for(const [i,r] of direction.rounds.entries()){
    lines.push('', '### '+(en?'Round '+(i+1):'第 '+(i+1)+' 回合')+' · '+r.start+'–'+r.end+'s · '+inline(r.from+' → '+r.to),'',
      '- '+inline(r.lead+' · '+r.pattern+' → '+r.result));
    if (r.body) lines.push('- '+inline(['pose','travel','tempo','response','emotion'].map(k=>r.body[k]).join(' · ')));
    if (r.echo) lines.push('- '+(en?'Echo':'呼應')+' · '+inline(r.echo));
    if (r.note) lines.push('- '+(en?'To revise':'待返修')+' · '+inline(r.note));
    for (const w of r.warnings) lines.push('- '+(en?'Review':'待複核')+' · '+inline(w));
  }
  return lines.join('\n');
}
