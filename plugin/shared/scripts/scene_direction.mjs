// Direction is editorial metadata. All shot membership comes from the canonical beat parser.
const fields = {
  decision: ['导演取舍', 'Decision'],
  boundary: ['空间边界', 'Boundary'],
  access: ['通行规则', 'Access'],
  sightline: ['视线与遮挡', 'Sightlines'],
  art: ['美术', 'Art direction'],
  camera: ['摄影', 'Camera'],
  cut: ['剪辑', 'Editing'],
  light: ['光色', 'Lighting'],
  sound: ['声音', 'Sound'],
  effects: ['视效', 'Effects'],
  risk: ['制作风险', 'Production risk'],
  fallback: ['备选拍法', 'Fallback'],
};
const text = value => typeof value === 'string' && value.trim().length > 0;

export function sceneDirection(plans, shots, {planId, omitted, peakIndex, beatOf, partial, err, warn}) {
  const cards = [];
  plans.forEach((scene, i) => {
    const input = scene.director_choice;
    if (input === undefined) return;
    const id = planId(scene, i);
    const where = 'plan 第 ' + id + ' 場 director_choice';
    if (omitted(scene) || !input || typeof input !== 'object' || Array.isArray(input) || !text(input.decision)) {
      err(where, '只在採用的場次填物件，decision 需寫明本場的導演取捨');
      return;
    }
    for (const key of Object.keys(input)) {
      if (key.startsWith('_')) continue;
      if (!Object.hasOwnProperty.call(fields, key) || !text(input[key])) {
        err(where, '不支援的欄位或空白內容：' + key);
        return;
      }
    }
    const spatial = ['boundary', 'access', 'sightline'];
    if (spatial.some(key => Object.hasOwn(input,key)) && !spatial.every(key => Object.hasOwn(input,key))) {
      err(where, '場景功能需一起填 boundary、access、sightline，交代兩側空間、替代路線與可見變化');
      return;
    }
    if (('risk' in input) !== ('fallback' in input)) {
      err(where, 'risk 與 fallback 需一起填寫，說明風險和保住關鍵資訊的拍法');
      return;
    }
    const peak = peakIndex(scene);
    const links = [];
    for (const shot of shots) {
      const beat = beatOf(shot);
      if (beat?.pid === id) links.push({id: shot.id, peak: beat.idx === peak});
    }
    if (!partial && !links.some(link => link.peak)) {
      warn(where, '本場高點沒有對應鏡頭，核對 peak、beats 及逐鏡 beat');
    }
    const notes = Object.entries(fields).filter(([key]) => text(input[key]))
      .map(([key,[label,en]]) => ({key, label, en, text: input[key].trim()}));
    cards.push({id, notes, shots: links});
  });
  return cards.length ? cards : undefined;
}

export function sceneMarkdown(cards, language = 'zh') {
  const en = language === 'en';
  const inline = v => String(v).replace(/[\r\n]+/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const lines = [en ? '## Scene direction' : '## 場次拍板'];
  for (const scene of cards) {
    lines.push('', '### ' + (en ? 'Scene ' + inline(scene.id) : '第 ' + inline(scene.id) + ' 場'), '');
    for (const row of scene.notes) lines.push('- ' + (en ? row.en : row.label) + ' · ' + inline(row.text));
    if (scene.shots.length) lines.push('- ' + (en ? 'Shots' : '鏡頭') + ' · ' +
      scene.shots.map(s => inline(s.id) + (s.peak ? (en ? ' (peak)' : '（高點）') : '')).join(' / '));
  }
  return lines.join('\n');
}
