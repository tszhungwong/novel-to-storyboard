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

export function editorialHints(shots, groups, direction, { sceneId, lang, hint }) {
  if (!direction) return;
  const echoes = new Set(direction.rounds.filter(r => r.echo).flatMap(r => r.shots.map(s => s.id)));
  for (const pair of direction.comparisons ?? []) {
    if (echoes.has(pair.to)) hint(pair.from+' → '+pair.to,pair.reason);
  }
  const read = v => pick(v,lang);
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

  const actionIds = new Set(direction.rounds.flatMap(r => r.shots.map(s => s.id)));
  for (const s of shots) {
    const motion = s.video_beats?.length ? s.video_beats.map(b => read(b.text)).join(' ') : read(s.motion);
    const sound = [read(s.sound),read(s.ambient_sound)].join(' ');
    if (/(?:呼出|呼[氣气]|吐[氣气]|嘆[氣气]|叹气|exhal\w*|sigh\b)/iu.test(motion) &&
        !/(?:呼|吐|喘|氣|气|息|無聲|无声|靜音|静音|breath|exhal|sigh|silent|mute)/iu.test(sound)) {
      hint(s.id,'動作有呼氣，聲音欄未見對應氣息。核對是否要聽見，或刻意留白');
    }
    if (read(s.size) === '特寫' && read(s.camera) === '推近' && /^(?:近景|中景|全景)/u.test(read(s.end).trim())) {
      hint(s.id,'特寫推近卻以更寬景別收尾，請核對運鏡與末幅');
    }
    if (actionIds.has(s.id) && read(s.size) === '中全景' &&
        /(?:追出一步|跨步|踩[實实]|[腳脚]步|落[腳脚]|[靴腳脚]底|step(?:s|ped)? forward|footwork)/iu.test(motion) &&
        !/(?:[腳脚靴]底入[畫画]|全身入[畫画]|[畫画]外|以聲音|以声音|肩[線线]|[腳脚]步聲|[脚腳]步声)/u.test(motion)) {
      hint(s.id,'膝上取景含關鍵步伐。確認能從肩線、聲音或相鄰全景讀出落點');
    }
  }
  for (const g of groups) {
    if (g.generatedDuration === g.duration && g.members.length >= 3 && g.members.some(s => actionIds.has(s.id))) {
      hint(g.id,'多鏡動作合併段沒有尾部剪輯餘量。核對尾拍與返修方案，可按工具範圍設定 tail_seconds');
    }
  }
}
