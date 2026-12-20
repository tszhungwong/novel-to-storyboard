// Editorial checks stay out of model prompts. Exact commitments are opt-in.
// Heuristics ask for a human review, never infer identity, intent or real geometry.
const text = value => typeof value === 'string' && value.trim().length > 0;
// Only an immediately preceding negation disqualifies a literal occurrence.
// Preserve spaces for English word boundaries ("piano bell" vs "no bell").
function matchesPhrase(source, phrase) {
  const words = source.normalize('NFKC');
  const needle = phrase.normalize('NFKC').replace(/\s+/gu,'');
  const positions = Array.from(words.matchAll(/\S/g), match => match.index);
  const compact = words.replace(/\s+/gu,'');
  for (let at = compact.indexOf(needle); at !== -1; at = compact.indexOf(needle, at+1)) {
    const prefix = compact.slice(0, at);
    if (/(?:不|未|沒|没|無|无|勿|別|别|禁止|切勿|不要|不再|尚未|沒有|没有|聽不見|听不见|看不見|看不见|未見|未见|不見|不见|未聽到|未听到|沒有出現|没有出现)$/u.test(prefix)) continue;
    if (!/(?:\b(?:no|not|never|without)|n['’]t)\s+(?:(?:a|an|the)\s+)?$/iu.test(words.slice(0,positions[at]))) return true;
  }
  return false;
}
const pick = (v, lang) => typeof v === 'string' ? v : v?.[lang] ?? '';
const timed = shot => (shot.video_beats || []).filter(b => Number.isFinite(b.at));

export function reviewPoints(points, shots, { languages, partial, err }) {
  if (points === undefined) return;
  if (!Array.isArray(points) || !points.length) {
    err('review_points','請列出需要保留的動作或聲音，未指定時省略整欄');
    return;
  }
  const byId = new Map(shots.map(s => [s.id,s]));
  for (const [i,p] of points.entries()) {
    const label = 'review_points[' + i + ']';
    const phrases = p && [p.see,p.hear,p.frame,p.end,p.prompt];
    if (!p || !text(p.shot) || !text(p.why) || !phrases.some(text) ||
        phrases.some(v => v !== undefined && !text(v)) ||
        (p.lang !== undefined && !languages.includes(p.lang)) ||
        (p.at !== undefined && (!text(p.see) || !Number.isFinite(p.at) || p.at < 0)) ||
        Object.keys(p).some(k => !['shot','why','see','hear','at','lang','frame','end','prompt'].includes(k))) {
      err(label,'填 shot、why 和 frame、see、end、hear、prompt 至少一項原文。at 只搭配 see，lang 須為本次輸出語言');
      continue;
    }
    const s = byId.get(p.shot);
    if (!s) {
      if (!partial) err(label,'找不到指定鏡頭 '+p.shot);
      continue;
    }
    const lang = p.lang ?? languages[0];
    const matches = (sources,needle) => sources.some(v => {
      const str = pick(v,lang);
      return text(str) && matchesPhrase(str,needle);
    });
    for (const [key,title] of [['frame','起幅'],['end','落幅']]) {
      if (p[key] && !matches([s[key]],p[key])) {
        err(label,p.shot+' '+title+'缺少「'+p[key]+'」：'+p.why);
      }
    }
    const beats = s.video_beats || [];
    const visuals = p.at !== undefined ? beats.filter(b => b.at === p.at).map(b => b.text) :
      beats.length ? beats.map(b => b.text) : [s.motion];
    if (p.see && !matches(visuals,p.see)) {
      err(label, p.shot+' '+(p.at === undefined ? '' : '鏡內 '+p.at+' 秒 ')+'動作缺少「'+p.see+'」：'+p.why);
    }
    if (p.hear && !matches([s.sound,s.ambient_sound],p.hear)) {
      err(label, p.shot+' 聲音欄缺少「'+p.hear+'」：'+p.why);
    }
  }
}

// A locked action must survive the individual fallback and its own part of the merge.
// Shared introductions, neighboring shots and edit handles are not that shot.
function segmentText(prompt, segment) {
  if (!segment) return prompt;
  const header = `\n${segment.start}–${segment.end}s | ${segment.id}`;
  const start = prompt.indexOf(header);
  if (start < 0) return '';
  const body = prompt.slice(start + header.length);
  const boundary = body.search(/\n\d+(?:\.\d+)?–\d+(?:\.\d+)?s \| /u);
  return boundary < 0 ? body : body.slice(0,boundary);
}

export function reviewDelivery(points, plan, {partial, err}) {
  if (!points?.some(p=>p.prompt)) return;
  const shots = new Map(plan.shots.map(s=>[s.id,s]));
  const tasks = new Map(plan.tasks.map(t=>[t.id,t]));
  const merges = new Map();
  for (const group of plan.merges || []) {
    for (const segment of group.shots) merges.set(segment.id,{video:group.video,segment});
  }
  for (const [i,p] of points.entries()) {
    if (!p.prompt || (partial && !shots.has(p.shot))) continue;
    const lang = p.lang ?? plan.languages[0];
    function check({video,segment}) {
      const task = tasks.get(video);
      const template = plan.referenceTemplates?.[video];
      const present = str => text(str) && matchesPhrase(segmentText(str,segment),p.prompt);
      if (!present(task?.prompts?.[lang]) || (template && !present(template.prompts[lang]))) {
        err(`review_points[${i}]`,`${p.shot} ${video || '無逐鏡影片'} ${lang} 送件詞或參考模板缺少「${p.prompt}」：${p.why}`);
      }
    }
    check(shots.get(p.shot));
    if (merges.has(p.shot)) check(merges.get(p.shot));
  }
}

function roundHints(shots, direction, sceneId, hint) {
  const echoes = new Set(direction.rounds.filter(r => r.echo).flatMap(r => r.shots.map(s => s.id)));
  for (const pair of direction.comparisons ?? []) {
    if (echoes.has(pair.to)) hint(pair.from+' → '+pair.to,pair.reason);
  }
  const byId = new Map(shots.map(s => [s.id,s]));
  let streak = [];
  const flush = () => {
    if (streak.length >= 3) {
      const times = streak.map(x => x.at);
      const range = [...new Set(times)].length === 1 ? times[0] : Math.min(...times)+'–'+Math.max(...times);
      hint(streak.map(x => x.id).join('、'), '連續 '+streak.length+' 回合的起鏡首個非零節拍同在鏡內 '+range+' 秒，請核對是否機械重複或有意呼應');
    }
    streak = [];
  };
  for (const r of direction.rounds) {
    const first = byId.get(r.from);
    const at = timed(first).find(b => b.at > 0)?.at;
    const prev = streak.at(-1);
    const scene = JSON.stringify([first.scene,sceneId(first)]);
    if (prev && (prev.scene !== scene || prev.end !== r.start || at === undefined || r.echo ||
        streak.some(x => Math.abs(x.at-at) > .02 + 1e-9))) flush();
    if (at !== undefined && !r.echo) streak.push({id:first.id,at,scene,end:r.end});
  }
  flush();

  return new Set(direction.rounds.flatMap(r => r.shots.map(s => s.id)));
}

// 一般戲只看明寫的腳部動作；走了幾步、穿著什麼、低頭看鞋都不要求拍到腳。
const footContact = /[腳脚鞋靴][尖底跟掌]?[輕轻重慢穩稳先再]{0,2}[踩踏]|(?:[左右赤光雙双][腳脚]|[腳脚鞋靴][尖底跟掌])(?:落地|落在|[著着觸触]地|[離离]地|抵住|停在|越[過过])|\b(?:foot|feet|shoe|boot|heel|toe)s? (?:lands?|steps?|touch(?:es)? down|press(?:es)? on)\b/iu;
const footAction = /[腳脚鞋]尖[^，。；,;]{0,9}[推撥拨踢]|(?:抬起?|提起|伸出)[左右雙双]?[腳脚](?!步)|穿(?:上|妥)?[左右][鞋靴]/u;
const actionStep = /追出一步|跨步|踩[實实]|[腳脚]步(?![聲声])|落[腳脚]|[靴腳脚]底|step(?:s|ped)? forward|footwork/iu;
const feetAccountedFor = /[腳脚鞋靴][尖底跟掌部]?(?:[未不]?入[畫画鏡镜]|(?:留在|在)?(?:[畫画]面?|[鏡镜])外|不在[畫画]面)|全身入[畫画鏡镜]|(?:下[搖摇移]|拉[遠远]|移[鏡镜]|[鏡镜][頭头](?:移|跟|[搖摇])|移到|移至)[^，。；,;]{0,8}(?:[腳脚鞋靴]|全身|全景)|\b(?:feet|full body) in frame\b/iu;
const offscreen = /[畫画]面?外(?!音)|[鏡镜]外|不入[畫画鏡镜]|不拍|看不[到見见]|只[聽听]|以[聲声]音|肩[線线]|off[- ]?screen|out of frame/iu;

function footVisible(source) {
  if (!footContact.test(source) && !footAction.test(source)) return false;
  // 畫外的是另一件事時，不應把整鏡略過。
  return !offscreen.test(source) || source.split(/[，。；,;\n]/u).some(clause =>
    (footContact.test(clause) || footAction.test(clause)) && !offscreen.test(clause));
}

function kneeUpRisk(s, motion, read, action) {
  const frame = read(s.frame), end = read(s.end), camera = read(s.camera);
  if (feetAccountedFor.test(frame)) return false;
  // 後續運鏡不能補救起幅本身的矛盾。
  if (footVisible(frame)) return true;
  if (/下[搖摇移]|拉[遠远]|tilt down|pull[- ]out|zoom out/iu.test(camera) ||
      feetAccountedFor.test(camera) || feetAccountedFor.test(motion) || feetAccountedFor.test(end)) return false;
  return footVisible(motion) || footVisible(end) || (action && actionStep.test(motion) && !offscreen.test(motion));
}

export function editorialHints(shots, groups, direction, { sceneId, lang, hint, bodySize }) {
  const read = v => pick(v,lang);
  const actionIds = direction && roundHints(shots,direction,sceneId,hint);
  for (const s of shots) {
    const kneeUp = bodySize ? bodySize(s) === '中全景' : read(s.size) === '中全景' && read(s.type) !== '插入';
    if (!kneeUp && !direction) continue;
    const motion = s.video_beats?.length ? s.video_beats.map(b => read(b.text)).join('；') : read(s.motion);
    if (kneeUp && kneeUpRisk(s,motion,read,actionIds?.has(s.id))) {
      hint(s.id,'膝上取景含關鍵步伐。確認能從肩線、聲音或相鄰全景讀出落點');
    }
    if (!direction) continue;
    const sound = [read(s.sound),read(s.ambient_sound)].join(' ');
    if (/(?:呼出|呼[氣气]|吐[氣气]|嘆[氣气]|叹气|exhal\w*|sigh\b)/iu.test(motion) &&
        !/(?:呼|吐|喘|氣|气|息|無聲|无声|靜音|静音|breath|exhal|sigh|silent|mute)/iu.test(sound)) {
      hint(s.id,'動作有呼氣，聲音欄未見對應氣息。核對是否要聽見，或刻意留白');
    }
    if (read(s.size) === '特寫' && read(s.camera) === '推近' && /^(?:近景|中景|全景)/u.test(read(s.end).trim())) {
      hint(s.id,'特寫推近卻以更寬景別收尾，請核對運鏡與末幅');
    }
  }
  if (!direction) return;
  for (const g of groups) {
    if (g.generatedDuration === g.duration && g.members.length >= 3 && g.members.some(s => actionIds.has(s.id))) {
      hint(g.id,'多鏡動作合併段沒有尾部剪輯餘量。核對尾拍與返修方案，可按工具範圍設定 tail_seconds');
    }
  }
}
