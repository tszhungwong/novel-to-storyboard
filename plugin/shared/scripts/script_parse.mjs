/**
 * 劇本共用解析、台詞口徑與估時。讀取電影、分幕劇本、單集劇本及短劇場景 ID，
 * 保留原文與行號供劇本、表演稿、分鏡和字幕核對。
 */
const ACT_EP = /^##\s*第\s*(\d+)\s*集\s*(?:[｜|]\s*(.*))?$/;
const ACT_NOTE = /^(?:本幕在演|[結结]尾的[轉转]折|本幕[規规][則则])\s*[：:]/u;
const SINGLE_EP = /^#\s*EP(\d+)\s*(.*)$/i;
const ACT_SCENE = /^(\d+)-(\d+)[\s　]+(\S.*)$/;
const FILM_SCENE = /^第\s*([1-9]\d*)\s*[場场]\s+(\S.*)$/;
export const SPECIAL_SCENE = /[夢梦]境|[閃闪]回|回[憶忆]|幻境|幻[覺觉]|想[像象]/u;
const place = /[內内]外?|外/u;
const sceneType = new RegExp('^(?:'+place.source+'|'+SPECIAL_SCENE.source+')$','u');
const headerStart = /^[^\s．·・.]+\s*[．·・.]\s*/u;
const headerEnd = /\s*[．·・.]\s*[^\s．·・.]/u;
export const SCENE_HEADER = new RegExp(headerStart.source+'(?:'+place.source+'|'+SPECIAL_SCENE.source+')'+headerEnd.source,'u');
export function sceneHeaderIssue(header, fallback) {
  const fields = header?.split(/[．·・.]/u);
  const mark = fields?.[1]?.trim();
  return fields?.length >= 3 && mark && !sceneType.test(mark)
    ? fallback+'，場別「'+mark+'」無法辨認，請核對內、外、內外或特殊場別' : fallback;
}
const SINGLE_SCENE = /^##\s*第\s*(\d+)\s*[場场][\s　]*(.*)$/;
const SCRIPT_SCENE = /^##\s+(EP(\d+)-SC(\d+))\s+(\S.*)$/i;
const DIALOGUE = /^(?:\s*(?:\[(VO|OS)\]|【(VO|OS)】)\s*)?(?:\*\*([^*]+)\*\*|([^\s△#>*|：【\[（(:-][^：【\[（(:]{0,39}?))\s*(?:（([^）]*)）|\(([^)]*)\))?\s*([：:])\s*(\S.*)$/iu;
const TAG = /^(?:【([^】]+)】|\[([^\]]+)\])\s*(.*)$/u;
const META = /^(?:人物|角色|目的|時間|时间|地點|地点|鉤子|钩子|爽點|爽点|卡點|卡点|備註|备注|場景|场景|伏筆|伏笔|設定|设定|續接|续接|連戲|连戏)$/u;
const NARRATOR = /^(?:旁白|敘事者|叙事者|narrator)$/iu;
const INLINE_DIRECTION = /（[^（）]*）|\([^()]*\)/gu;
const MODE_NAME = { dialogue: '對白', vo: '旁白／內心獨白', os: '畫外音' };

export function episodeNumber(value) {
  const m = /^(?:EP|第\s*)?(\d+)(?:\s*集)?$/i.exec(String(value ?? '').trim());
  const number = Number(m?.[1]);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function findEpisodeScene(episode, id) {
  const raw = String(id ?? '').trim();
  if (!raw) return null;
  const exact = episode?.scenes.filter((scene) => scene.id.toUpperCase() === raw.toUpperCase());
  if (exact?.length) return exact.length === 1 && exact[0].epNum === episode.num ? exact[0] : null;
  const withEpisode = /^(?:EP(\d+)-SC|(\d+)-)(\d+)$/i.exec(raw);
  if (withEpisode && Number(withEpisode[1] || withEpisode[2]) !== episode?.num) return null;
  if (!withEpisode && !/^\d+$/.test(raw)) return null;
  const matches = episode?.scenes.filter((scene) => scene.epNum === episode.num && scene.sceneNum === Number(withEpisode?.[3] || raw));
  return matches?.length === 1 ? matches[0] : null;
}

/** 比對引用片段用。台詞核對另用 spokenTokens，保留標點與字詞。 */
export function norm(s) {
  return String(s || '')
    .replace(/\*\*|`/g, '')
    .replace(/[\s　△【】「」『』“”"'‘’（）()《》〈〉\[\]，。！？、：；…—\-－.,!?:;·．・~～]/g, '');
}

export function fragments(s, min = 2) {
  return String(s || '').split(/[。！？；!?;]|……|…|——|—/).map(norm).filter((x) => x.length >= min);
}

export function speakerKey(name) {
  const value = String(name || '').normalize('NFC').trim().replace(/\s+/gu, ' ');
  return NARRATOR.test(value) ? '旁白' : value;
}

export function spokenTokens(text) {
  return String(text ?? '').normalize('NFC').match(/[\p{Script=Latin}\p{Nd}\p{M}]+(?:['’][\p{Script=Latin}\p{Nd}\p{M}]+)*|\S/gu) || [];
}

/** 依序比對，不限一個劇本行對一鏡。表演指示在解析時已從 spoken 移除。 */
export function dialogueMismatch(expected, actual) {
  const source = expected.filter(line => line.kind === 'dialogue' && line.spoken)
    .map(line => ({ ...line, tokens: spokenTokens(line.spoken) }));
  let next = 0, offset = 0;
  const at = line => `劇本第 ${line.lineNo} 行「${line.speaker}：${line.spoken}」`;
  for (const line of actual) {
    const tokens = spokenTokens(line.spoken);
    if (!tokens.length) return { where: line.where, msg: '台詞有說話者但沒有可核對的原文' };
    for (const token of tokens) {
      const want = source[next];
      if (!want) return { where: line.where, msg: `比劇本多出一句或一段台詞「${line.speaker}：${line.spoken}」` };
      if (speakerKey(line.speaker) !== want.speaker) {
        return { where: line.where, msg: `說話者不符，這裡是「${line.speaker || '未標明'}」，應接續${at(want)}。請核對場次與台詞順序` };
      }
      if (want.modeExplicit && want.mode !== line.mode) {
        return { where: line.where, msg: `聲道不符，${at(want)}指定${MODE_NAME[want.mode]}` };
      }
      if (want.tokens[offset] !== token) {
        return { where: line.where, msg: `原文對不上劇本，這裡是「${line.spoken}」，應接續${at(want)}。請核對字詞、標點與順序` };
      }
      offset++;
      if (offset === want.tokens.length) { next++; offset = 0; }
    }
  }
  if (source[next]) return { msg: `台詞交接不完整，尚未交接${at(source[next])}` };
  return null;
}

export function measureSpeech(text, chineseRate = 4.5, wordRate = 2.8) {
  const cjk = /[㐀-鿿぀-ヿ]/g;
  const characters = (text.match(cjk) || []).length;
  const words = (text.replace(cjk, ' ').match(/[\p{Script=Latin}\p{Nd}\p{M}]+(?:['’][\p{Script=Latin}\p{Nd}\p{M}]+)*/gu) || []).length;
  const unemitted = /[\p{L}]/u.test(text.replace(cjk, '').replace(/[\p{Script=Latin}\p{M}]/gu, ''));
  return {
    characters, words, seconds: characters / chineseRate + words / wordRate,
    incomplete: unemitted,
  };
}

function parseLineMode(marker, speaker, paren) {
  if (marker) return { mode: marker.toLowerCase(), modeExplicit: true };
  if (/內心|内心|旁白/.test(paren) || speaker === '旁白') return { mode: 'vo', modeExplicit: true };
  if (/畫外|画外/.test(paren)) return { mode: 'os', modeExplicit: true };
  // 舊稿常混用放在括號內的 V.O.／OS，估時分類但不限制實際聲道。
  if (/(?:^|[，,\s])V\.?O\.?(?=$|[，,\s])/i.test(paren)) return { mode: 'vo', modeExplicit: false };
  if (/(?:^|[，,\s])O\.?S\.?(?=$|[，,\s])/i.test(paren)) return { mode: 'os', modeExplicit: false };
  return { mode: 'dialogue', modeExplicit: false };
}

export function parseDialogueLine(raw, knownSpeakers = null, { legacy = false } = {}) {
  const m = DIALOGUE.exec(raw.trim());
  if (!m) return null;
  const [, bracket, oldTag, bold, plain, wideCue, cue, colon, text] = m;
  const decorated = /^(.*?)\s*(?:（([^）]*)）|\(([^)]*)\))$/u.exec(bold || '');
  const speaker = speakerKey(decorated?.[1] || bold || plain);
  const paren = wideCue ?? cue ?? decorated?.[2] ?? decorated?.[3] ?? '';
  const marker = bracket || oldTag;
  if (!speaker || META.test(speaker)) return null;
  const known = knownSpeakers?.has(speaker) || speaker === '旁白';
  if (!bold && !marker && !known && !legacy && (knownSpeakers || (colon === ':' && !paren))) return null;
  return {
    kind: 'dialogue', speaker, paren, colon, text,
    spoken: text.replace(INLINE_DIRECTION, '').trim(),
    ...parseLineMode(marker, speaker, paren),
  };
}

// 略過 Markdown 範例與註解，保留行號。
export function visibleRows(text) {
  const rows = String(text || '').replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\r\n]/g, ' '))
    .split(/\r?\n/);
  let fence;
  return rows.map((raw) => {
    const marker = /^\s*([`~])\1{2,}/.exec(raw);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (fence === marker[1] && /^\s*[`~]{3,}\s*$/.test(raw)) fence = null;
      return '';
    }
    return fence ? '' : raw;
  });
}

function speakerDeclarations(rows, names) {
  const known = new Set((names || []).map(speakerKey));
  const counts = new Map();
  for (const raw of rows) {
    const declared = /^\s*(?:人物|角色)\s*[：:]\s*(.+)$/u.exec(raw);
    if (declared) for (const item of declared[1].split(/[、，,／/；;]+/u)) known.add(speakerKey(item));
    const direct = parseDialogueLine(raw);
    if (direct && /[\p{L}]/u.test(direct.speaker) && !/^(?:第.+格|一方面|例如|首先|然後|然后|接著|接着|鏡頭|镜头)/u.test(direct.speaker)) {
      counts.set(direct.speaker, (counts.get(direct.speaker) || 0) + 1);
      const name = direct.speaker.replace(/[\s·・.\-]/gu, '');
      if (direct.modeExplicit || /^\s*\*\*/.test(raw) || (direct.colon === '：' && /^\p{Script=Han}{1,6}$/u.test(name))) {
        known.add(direct.speaker);
      }
    }
    const latin = /^\s*([A-Z][a-zA-Z. '-]{0,39}?)\s*(?:\([^)]*\))?\s*:\s*\S/u.exec(raw);
    if (latin && !direct) counts.set(speakerKey(latin[1]), (counts.get(speakerKey(latin[1])) || 0) + 1);
  }
  for (const [speaker, count] of counts) if (count >= 2) known.add(speaker);
  return known;
}

function tagType(tag) {
  if (/^(?:字|字幕|画面文字|畫面文字)$/.test(tag)) return 'screen';
  if (/^(?:SFX|音效)$/i.test(tag)) return 'sound';
  if (/^(?:轉場|转场)$/.test(tag)) return 'transition';
  if (/^(?:連戲|连戏|連續性|连续性)$/.test(tag)) return 'continuity';
  return 'other';
}

/** 解析一份劇本，格式未知時仍保留可讀的試算片段。 */
export function parseScript(text, { speakers = [], defaultEpisode = 1 } = {}) {
  const rows = visibleRows(text);
  const firstAct = rows.findIndex(row => ACT_EP.test(row.trim()));
  const known = speakerDeclarations(rows, speakers);
  const episodes = [], loose = [], unclassified = [];
  let format = 'unknown', ep = null, scene = null, continuing = false;
  function push(item) {
    if (scene) scene.lines.push(item);
    else if (ep) ep.preamble.push(item);
    else loose.push(item);
  }
  rows.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = raw.trim();
    if (!line) { continuing = false; return; }
    // 只排除分集稿幕前的說明欄，保留原行號及場外發話檢查。
    if (!ep && i < firstAct && ACT_NOTE.test(line)) { continuing = false; return; }
    const item = { raw: line, lineNo, episode: ep?.num ?? null };
    const act = ACT_EP.exec(line), single = SINGLE_EP.exec(line);
    const film = FILM_SCENE.exec(line);
    if (film || /^第\s*(?:\d+\s*[場场]|\S+\s*[場场](?:\s|$))/.test(line)) {
      if ((ep && format !== 'film') || !film || !Number.isSafeInteger(Number(film[1])) || !SCENE_HEADER.test(film[2])) {
        unclassified.push({ ...item, issue: sceneHeaderIssue(film?.[2], '電影場標寫成「第 12 場　夜．內．地點」，不混用集標') });
        scene = null;
        continuing = false;
        return;
      }
      if (!ep) {
        // 沿用單檔的場次容器供估時及分鏡定位，不把製作檔號編入電影場號。
        format = 'film';
        ep = { id: '電影', num: defaultEpisode, title: '', lineNo, scenes: [], preamble: [] };
        episodes.push(ep);
      }
      scene = { id: film[1], epNum: ep.num, sceneNum: Number(film[1]), header: film[2], lineNo, lines: [], modern: false };
      ep.scenes.push(scene);
      continuing = false;
      return;
    }
    if (format === 'film' && (act || single || /^##\s*(?:第\s*\S+\s*[集場场]|EP\d+)/i.test(line) || /^\d+-/.test(line))) {
      unclassified.push({ ...item, issue: '電影不混用集標或分集場號' });
      scene = null;
      continuing = false;
      return;
    }
    if (act || single) {
      format = act ? 'acts' : 'legacy';
      const [, num, title] = act || single;
      ep = { id: 'EP' + (act ? num.padStart(2, '0') : num), num: Number(num), title: (title || '').trim(), lineNo, scenes: [], preamble: [] };
      episodes.push(ep);
      scene = null;
      continuing = false;
      return;
    }
    const modern = SCRIPT_SCENE.exec(line), oldAct = ep && format === 'acts' && ACT_SCENE.exec(line);
    const oldSingle = format !== 'acts' && SINGLE_SCENE.exec(line);
    if (format === 'acts' && !oldAct && (/^\d+-/.test(line) || /^##\s*第\s*\S+\s*[集場场]/.test(line))) {
      unclassified.push({ ...item, issue: '分幕劇本照「## 第 1 集｜集名」「1-1　夜．內．地點」寫' });
      scene = null;
      continuing = false;
      return;
    }
    if (!ep && oldSingle) {
      format = 'legacy';
      ep = { id: 'EP' + String(defaultEpisode).padStart(2, '0'), num: defaultEpisode, title: '', lineNo, scenes: [], preamble: [] };
      episodes.push(ep);
    }
    if (ep && (modern || oldAct || oldSingle)) {
      if (modern && format === 'legacy') format = 'short-drama';
      const [id, epNum, sceneNum, header] = modern ? modern.slice(1)
        : oldAct ? [oldAct[1] + '-' + oldAct[2], oldAct[1], oldAct[2], oldAct[3]]
          : [oldSingle[1], ep.num, oldSingle[1], oldSingle[2]];
      scene = { id, epNum: Number(epNum), sceneNum: Number(sceneNum), header: header.trim(), lineNo, lines: [],
        modern: !!modern };
      ep.scenes.push(scene);
      continuing = false;
      return;
    }
    if (/^#{1,6}\s/.test(line) || /^---+$/.test(line)) {
      if (/^##\s+EP.*SC/i.test(line)) unclassified.push(item);
      if (/^#{1,2}\s/.test(line) || /^###\s+EP\d+\b/i.test(line)) scene = null;
      continuing = false;
      return;
    }
    if (line.startsWith('△')) {
      push({ ...item, kind: 'action', text: line.replace(/^△\s*/, '') });
      continuing = true;
      return;
    }
    const dialogue = parseDialogueLine(line, known) || ((format === 'legacy' || format === 'unknown')
      ? parseDialogueLine(line, null, { legacy: format === 'legacy' && !!scene }) : null);
    if (dialogue) {
      push({ ...item, ...dialogue });
      if ((ep && !scene) || !dialogue.spoken) unclassified.push(item);
      continuing = false;
      return;
    }
    const tag = TAG.exec(line);
    if (tag) {
      const name = tag[1] || tag[2];
      push({ ...item, kind: 'tag', tag: name, category: tagType(name), text: tag[3] });
      if ((!tag[1] && tagType(name) === 'other') || /^(?:VO|OS)$/i.test(name)) unclassified.push(item);
      continuing = false;
      return;
    }
    const heading = /^\s*(?:[-*]\s*)?([^：:]+)[：:]/u.exec(line)?.[1]?.trim();
    if (heading && META.test(heading)) { continuing = false; return; }
    if (scene && (scene.modern || format === 'acts' || format === 'film') && DIALOGUE.test(line)) {
      unclassified.push(item);
      push({ ...item, kind: 'text', text: line });
      continuing = false;
      return;
    }
    if (scene?.modern && !/^(?:[-*+]\s|\d+[.)]\s|>|\|)/.test(line)) {
      push({ ...item, kind: 'action', text: line, continuation: continuing });
      continuing = true;
    } else if (ep) {
      push({ ...item, kind: 'text', text: line });
      if (scene?.modern) unclassified.push(item);
      continuing = false;
    }
  });
  return { format, episodes, loose, unclassified, rows };
}

/** 表演稿的一條原文可把數句台詞連同動作放在同一行。只辨識已知說話者、粗體名或明確聲道標記。 */
export function quotedDialogue(quote, speakers) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [...speakers].filter(Boolean).sort((a, b) => b.length - a.length).map(escape);
  const who = ['\\*\\*[^*]+\\*\\*', ...names].join('|');
  const prefix = '(?:\\[(?:VO|OS)\\]\\s*|【(?:VO|OS)】\\s*)?';
  const cue = '(?:（[^）]*）|\\([^)]*\\))?';
  const re = new RegExp('(^|[\\s。！？!?…；;「」』」）》】—])(' + prefix + '(?:' + who + ')\\s*' + cue + ')\\s*[：:]', 'giu');
  const anchors = [...quote.matchAll(re)];
  return anchors.map((match, i) => {
    const start = match.index + match[1].length;
    const limit = anchors[i + 1]?.index;
    const tail = quote.slice(match.index + match[0].length, limit === undefined ? undefined : limit + anchors[i + 1][1].length);
    const spoken = tail.split(/【(?!(?:VO|OS)】)|\[?(?:画面文字|畫面文字|SFX|连续性|連續性|转场|轉場)\]|△/iu)[0].trim();
    return parseDialogueLine(quote.slice(start, match.index + match[0].length) + spoken, speakers);
  }).filter(Boolean);
}

export function sceneText(scene) {
  return scene ? scene.lines.map((l) => l.raw).join('\n') : '';
}

export function report(title, items) {
  const n = (k) => items.filter((x) => x.level === k).length;
  console.log(title + '\n檢查：錯誤 ' + n('錯誤') + '、警告 ' + n('警告') + '、提示 ' + n('提示'));
  for (const k of ['錯誤', '警告', '提示']) for (const x of items.filter((y) => y.level === k)) {
    console.log('  [' + k + '] ' + (x.where ? x.where + '：' : '') + x.msg);
  }
  return n('錯誤');
}
