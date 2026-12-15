// Private editorial evidence. The only document a reader receives is reader.txt.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reviewText} from './export_director_review.mjs';

const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const json=file=>JSON.parse(read(file));
const sha=value=>createHash('sha256').update(value).digest('hex');
const save=(file,data)=>fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
const word=s=>typeof s==='string' && s.trim() && !/^(?:TODO|TBD|待補|待定|略|同上|[-—…]+)$/i.test(s.trim());
function check(ok,message) { if(!ok) throw new Error(message); }
function keys(item,names) {
  check(item && typeof item==='object' && !Array.isArray(item) &&
    Object.keys(item).every(k=>names.includes(k)),'未知欄位或格式錯誤 '+names.join('/'));
}
function material(source,forecast) {
  const raw=read(source), privateText=read(forecast), notes=JSON.parse(privateText);
  const manual=/\.txt$/i.test(source);
  check(!manual || !/^\s*[{[]/.test(raw),'純文字摘錄不可直接使用清單或結構資料');
  const plan=manual?null:JSON.parse(raw);
  const text=manual?raw:reviewText(plan,'reader');
  const parts=text.trim().split(/\r?\n[ \t]*\r?\n+/);
  check(manual || parts.length===plan.shots.length,'聲畫摘錄內含空段，無法逐鏡定位');
  const ids=new Set();
  check(word(text) && Array.isArray(notes) && notes.length,'缺初讀正文或預測');
  for (const p of notes) {
    keys(p,['id','kind','claim','by','evidence','alternative','act']);
    check(word(p.id) && !p.id.startsWith('?') && !ids.has(p.id) && word(p.claim) && ['fact','motive','guess','open'].includes(p.kind),'預測編號重複或命題不完整');
    ids.add(p.id);
    check(Number.isInteger(p.by) && p.by>=1 && p.by<=parts.length,p.id+' 截點超出正文');
    if ('alternative' in p) check(['guess','motive'].includes(p.kind) && word(p.alternative) && p.alternative!==p.claim,p.id+' 替代理解不適用');
    if ('act' in p) {
      const actor=plan?.directorSupervision?.people?.find(a=>a.id===p.act && a.cue);
      check(actor && plan.shots.slice(0,p.by).some(s=>s.id===actor.shot),p.id+' 未連到截點內的選擇 '+p.act);
    }
    check(Array.isArray(p.evidence) && p.evidence.length,p.id+' 缺聲畫依據');
    for(const e of p.evidence) {
      keys(e,['part','quote']);
      check(Number.isInteger(e.part) && e.part>0 && e.part<=p.by && word(e.quote) &&
        parts[e.part-1].replace(/^\d+(?:\.\d+)?–\d+(?:\.\d+)?s\r?\n/,'').includes(e.quote),
        p.id+' 第 '+e.part+' 段聲畫不符或借用後文');
    }
  }
  const reader=parts.slice(0,Math.max(...notes.map(p=>p.by))).join('\n\n')+'\n';
  return {reader,notes,receipt:{mode:manual?'manual':'plan',source:sha(raw),forecast:sha(privateText),reader:sha(reader)}};
}

export function prepare(source,forecast,dir) {
  const {reader,receipt}=material(source,forecast);
  fs.mkdirSync(dir,{mode:0o700});
  save(join(dir,'private.json'),JSON.stringify(receipt));
  save(join(dir,'reader.txt'),reader);
}
export function freeze(dir,reply,method) {
  const meta=read(join(dir,'private.json')), answer=read(reply);
  check(sha(read(join(dir,'reader.txt')))===JSON.parse(meta).reader,'發稿後正文改變');
  check(['model','human','self'].includes(method) && word(answer),'請註明 model、human 或 self，並附非空原答');
  save(join(dir,'response.json'),JSON.stringify({receipt:sha(meta),method,answer,hash:sha(meta+method+answer)}));
}

// Classifications are editorial judgements, never inferred from matching vocabulary.
function assess(p,r,answer) {
  keys(r,['id','reading','quote','at','reason']);
  const {reading,quote,at}=r;
  check(word(r.reason),p.id+' 缺判讀理由');
  const row={id:p.id,by:p.by,kind:p.kind,claim:p.claim,act:p.act,reading,quote,at,reason:r.reason};
  if(reading==='absent') {
    check(!('quote' in r || 'at' in r),p.id+' 未提及不可倒填引文或時間');
    return {...row,status:'pending',repair:'沒有足夠原答，另找新讀者，不推定誤讀'};
  }
  check(['certain','inferred','unclear','contrary','alternative'].includes(reading) &&
    word(quote) && answer.includes(quote),p.id+' 判讀類型或原答引文不符');
  if(reading==='alternative') check(p.alternative,p.id+' 未事先保留另一解');
  if(at===null) return {...row,status:'pending',repair:'無法定位，另取截至該拍的初讀'};
  check(Number.isInteger(at) && at>0,p.id+' 缺初讀時點');
  const first=Math.max(...p.evidence.map(e=>e.part));
  let repair;
  if(at>p.by) repair='理解偏晚，回查截止前的反應與結果';
  else if(p.kind==='open' && ['certain','contrary'].includes(reading)) repair='留白被當成定論，查過早暗示或誤導';
  else if(p.kind!=='open' && reading==='contrary') repair='讀成相反結果，回查第一次分歧的因果與視點';
  else if(p.kind!=='open' && reading==='unclear') repair='必要理解不清，先查可見選擇、阻力與代價';
  else if(p.kind==='fact' && reading!=='certain') repair='事實只被猜到，查能證明結果的聲畫';
  else if(p.kind==='guess' && reading==='certain') repair='暫時推測被讀成定論，查是否提前揭底';
  else if(reading==='certain' && at<first) repair='必要證據到達前已認定，回查更早線索';
  return {...row,status:repair?'review':reading==='alternative'?'allowed':p.kind==='open'?'open':'aligned',repair};
}
export function checkReading(source,forecast,receiptFile,responseFile,readingFile) {
  const {receipt,notes}=material(source,forecast);
  const meta=read(receiptFile),response=json(responseFile),reading=json(readingFile);
  check(JSON.stringify(receipt)===meta && response.receipt===sha(meta),'版本不符，重查發稿來源、預測與原答');
  check(['self','model','human'].includes(response.method) && word(response.answer) &&
    sha(meta+response.method+response.answer)===response.hash,'原答不符');
  keys(reading,['items','surprises']);
  const {items:rows,surprises}=reading;
  check(Array.isArray(rows) && rows.length===notes.length && new Set(rows.map(r=>r.id)).size===rows.length,'逐項判讀，不可缺漏或重複');
  check(Array.isArray(surprises),'請另核對未預測的疑問');
  const end=Math.max(...notes.map(p=>p.by));
  const results=notes.map(p=>{
    const r=rows.find(item=>item.id===p.id);
    check(r && (r.at==null || r.at<=end),p.id+' 缺判讀或超出發稿範圍');
    return assess(p,r,response.answer);
  });
  const routes=new Map([['world','回到原稿，區分人物說法與事實，查前後條件'],
    ['motive','只按人物當時所知重演選擇，核對另一做法及代價'],
    ['attention','查第一個搶走注意力的視線、動作或聲音'],['open','保留待揭問題']]);
  for(const [i,s] of surprises.entries()) {
    keys(s,['at','quote','reason','domain']);
    check(routes.has(s.domain) && word(s.quote) && response.answer.includes(s.quote) && word(s.reason) &&
      Number.isInteger(s.at) && s.at>=1 && s.at<=end,'額外疑問須有原答、段落、類別及理由');
    results.push({...s,id:'?'+(i+1),status:s.domain==='open'?'open':'review',repair:routes.get(s.domain)});
  }
  results.sort((a,b)=>(a.at??a.by)-(b.at??b.by));
  const first=results.find(r=>r.status==='review');
  const status=first?'review':response.method==='self'||results.some(r=>r.status==='pending')?'pending':'compared';
  return {status,method:response.method,mode:receipt.mode,reader:receipt.reader,first:first?.id,results};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [command,...args]=process.argv.slice(2);
    if(command==='prepare' && args.length===3) prepare(...args);
    else if(command==='freeze' && args.length===3) freeze(...args);
    else if(command==='check' && args.length===5) {
      const report=checkReading(...args);
      console.log(JSON.stringify(report,null,2));
      if(report.status!=='compared') process.exitCode=2;
    } else throw new Error('用法：prepare <清單或正文.txt> <預測.json> <新目錄> / freeze <目錄> <原答.txt> model|human|self / check <清單或正文.txt> <預測.json> <private.json> <response.json> <判讀.json>');
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
