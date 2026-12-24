import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reviewCommand, productionReview, stages } from '../plugin/shared/scripts/review_stages.mjs';

test('所有技能共用審核規則，全自動無跳過條款',()=>{
  const dir=new URL('../plugin/skills/',import.meta.url);
  const rules=fs.readFileSync(new URL('../shared/workflow/user-review.md',dir),'utf8');
  assert.deepEqual([...rules.matchAll(/^\| [1-7] \S+ (\w+) \|/gm)].map(m=>m[1]),stages);
  for(const name of fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name)){
    const skill=new URL(name+'/SKILL.md',dir), text=fs.readFileSync(skill,'utf8');
    assert.equal(fs.readFileSync(new URL(text.match(/\(([^)]+user-review\.md)\)/)[1],skill),'utf8'),rules);
    assert.doesNotMatch(text,/創作確認點改由你審查|就不停|不再停/);
  }
});

function setup(t,...scope) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'editorial-'));
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  const write=(id,s=id)=>{ const f=path.join(dir,id); fs.writeFileSync(f,s); return f; };
  const plan=write('plan.json',JSON.stringify({tasks:[{id:'A'},{id:'B'}]}));
  const call=(cmd,...args)=>reviewCommand(plan,cmd,args);
  const gate=()=>productionReview(plan);
  assert.equal(gate(),undefined);
  call('init',...scope);
  const send=(stage,...args)=>call('submit',stage,...(args.length?args:['doc='+write(stage)])).current.version;
  const approve=(stage,token,...keys)=>call('approve',stage,token,'本版通過',...(keys.length?keys:['doc'])).current;
  return {call,send,approve,gate,plan,write};
}

test('兩份 README 的使用者操作與停點一致，進度指令可執行',t=>{
  const {plan}=setup(t);
  const guides=['../','../plugin/'].map(rel=>{
    const cwd=fileURLToPath(new URL(rel,import.meta.url));
    const md=fs.readFileSync(path.join(cwd,'README.md'),'utf8').replaceAll('\r\n','\n');
    const [,script]=md.match(/^node (\S+review_stages\.mjs) "[^"]+" status$/m);
    const result=JSON.parse(execFileSync(process.execPath,[script,plan,'status'],{cwd,encoding:'utf8'}));
    assert.equal(result.current.stage,'story');
    const guide=md.slice(md.indexOf('## 第一次用'),md.indexOf('### 需要自己查進度'));
    assert.equal(guide.match(/^\| [1-7] /gm).length,stages.length);
    return guide;
  });
  assert.equal(guides[0],guides[1]);
});

test('七次人工審核，試製清單、退修、成片和上游失效',t=>{
  const {call,send,approve,gate,plan,write}=setup(t);
  assert.deepEqual(call('status').scope,stages);
  assert.throws(()=>call('init'));
  assert.throws(()=>send('direction'),/越過/);
  for(const stage of ['story','script','assets','direction']){
    assert.equal(gate().allowed('A'),false);
    approve(stage,send(stage));
  }
  assert.throws(()=>send('board'),/實際製作/);
  assert.throws(()=>send('board','plan='+plan,'sample=no'),/任務/);
  approve('board',send('board','plan='+plan,'sample=A'),'plan');
  assert.equal(gate().allowed('A'),true);
  assert.equal(gate().allowed('B'),false);
  const token=send('trial');
  assert.equal(gate().allowed('A'),false);
  call('revise','trial',token,'先暫停','doc');
  assert.equal(gate().allowed('A'),false);
  assert.throws(()=>call('reopen','trial','old','同意重試'));
  call('reopen','trial',token,'同意再試製 A');
  assert.equal(gate().allowed('A'),true);
  approve('trial',send('trial'));
  assert.equal(gate().allowed('B'),true);
  const final=send('final');
  assert.equal(gate().allowed('B'),false);
  assert.equal(approve('final',final).state,'complete');
  assert.equal(gate().allowed('A'),false);
  const script=write('script','修改');
  assert.equal(call('status').current.state,'changed');
  assert.equal(gate().allowed('B'),false);
  const changed=send('script','doc='+script);
  assert.deepEqual(call('status').history.at(-1).invalidated,['assets','direction','board','trial','final']);
  assert.equal(approve('script',changed).stage,'assets');
});

test('分項簽核僅保留未變動的同一檔案，拒絕漏項、過期與誤批',t=>{
  const {send,write,approve,call,gate}=setup(t,'assets','direction','board');
  const a='cast='+write('cast'),b='set='+write('set'),c='props='+write('props');
  const v=send('assets',a,b,c);
  assert.throws(()=>call('approve','assets',v,' ','cast'));
  assert.throws(()=>approve('assets',v,'cast','missing'));
  assert.equal(call('status').current.items[0].state,'pending');
  approve('assets',v,'cast','props');
  call('revise','assets',v,'場景重做','set');
  assert.throws(()=>approve('assets',v,'set'));
  write('set','新版');
  assert.throws(()=>send('assets',a,b),/省略/);
  const v2=send('assets',a,b,c);
  assert.throws(()=>approve('assets',v,'set'));
  assert.deepEqual(call('status').current.items.map(i=>i.state),['approved','pending','approved']);
  assert.equal(approve('assets',v2,'set').stage,'direction');
  approve('direction',send('direction'));
  assert.equal(approve('board',send('board')).state,'complete');
  assert.equal(gate().allowed('A'),false);
  fs.unlinkSync(write('cast'));
  assert.deepEqual(call('status').current.stale,['cast']);
});

test('不得跳過分鏡或試製，試製名單改動需重新批准',t=>{
  assert.throws(()=>setup(t,'board','final'),/審試製/);
  assert.throws(()=>setup(t,'trial'),/審分鏡/);
  assert.throws(()=>setup(t,'board','script'),/順序/);
  const {call,send,approve,gate,plan,write}=setup(t,'board','trial');
  const v=send('board','plan='+plan,'sample=A');
  approve('board',v,'plan');
  const v2=send('board','plan='+plan,'sample=B');
  assert.equal(gate().allowed('A'),false);
  assert.equal(gate().allowed('B'),false);
  assert.throws(()=>approve('board',v,'plan'));
  approve('board',v2,'plan');
  assert.equal(gate().allowed('B'),true);
  write('plan.json','{}');
  assert.equal(gate().allowed('B'),false);
  assert.equal(call('status').current.state,'changed');
});

test('兩個程序共用最後一筆預算，結算超過單次上限就暫停同版',async t=>{
  const {plan,send,approve,write,call,gate}=setup(t,'--scoped','board','trial','final');
  const tasks=['A','B'].map(id=>({id,provider:'demo',maxCost:8,maxAttempts:2}));
  const terms=cap=>'limits='+write('limits.json',JSON.stringify({unit:'點',cap,tasks}));
  const args=['board','plan='+plan,'sample=A','sample=B'];
  const version=send(...args,terms(8));
  approve('board',version,'plan','limits');
  const planHash=createHash('sha256').update(fs.readFileSync(plan)).digest('hex');
  const lib=new URL('../plugin/shared/scripts/review_stages.mjs',import.meta.url).href;
  const invoke=id=>new Promise((resolve,reject)=>{
    const code='import { reserveProduction } from '+JSON.stringify(lib)+';'+
      'reserveProduction(process.argv[1],JSON.parse(process.argv[2]))';
    const child=spawn(process.execPath,['--input-type=module','-e',code,plan,
      JSON.stringify({id,version,planHash,provider:'demo',attemptId:'try-'+id})]);
    let error='';
    child.stderr.on('data',chunk=>{error+=chunk;});
    child.on('error',reject);
    child.on('close',status=>resolve({status,error}));
  });
  const results=await Promise.all(tasks.map(t=>invoke(t.id)));
  assert.equal(results.filter(r=>r.status===0).length,1,JSON.stringify(results));
  assert.match(results.find(r=>r.status!==0).error,/EEXIST|額度不足/);
  const {spending}=call('status');
  assert.equal(spending.length,1);
  const next=send(...args,terms(25));
  approve('board',next,'plan','limits');
  assert.equal(gate().summary.available,17);
  call('settle',spending[0].attemptId,'9','供應商收據');
  assert.equal(gate().summary.available,16);
  assert.equal(gate().summary.overrun,true);
  assert.ok(tasks.every(t=>!gate().allowed(t.id)));
  approve('board',send(...args,terms(26)),'plan','limits');
  assert.equal(gate().summary.used,9);
  assert.ok(tasks.every(t=>gate().allowed(t.id)));
});
