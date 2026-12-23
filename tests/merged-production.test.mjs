import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';

const runner = fileURLToPath(new URL('../plugin/shared/scripts/run_production.mjs', import.meta.url));
const image = fileURLToPath(new URL('./fixtures/one-frame.png', import.meta.url));
const alternate = fileURLToPath(new URL('./fixtures/blue-frame.png', import.meta.url));
const stillClip = fileURLToPath(new URL('./fixtures/one-frame.mp4', import.meta.url));
const group = 'G01:merged-video';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-merged-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const planPath = path.join(dir, 'plan.json'), source = path.join(dir, 'take.mp4');
  const encode = spawnSync(getFfmpeg(), ['-v','error','-f','lavfi','-i','testsrc2=size=48x32:rate=10:duration=4',
    '-f','lavfi','-i','sine=frequency=400:duration=4','-c:v','libx264','-c:a','aac',source], {encoding:'utf8'});
  assert.equal(encode.status, 0, encode.stderr);
  const make = (id, kind, inputs = []) => ({id, kind, inputs});
  const ref = taskId => ({role:'reference', taskId});
  const plan = { schemaVersion:1, episode:'EP01', models: { image_tool: 'FLUX.1 dev', video_tool: 'Veo 3.1' }, shots:['A','B','C'].map(id => ({
    id, firstFrame: id === 'C' ? 'lastB' : 'first'+id, video:id+'video', duration:1.5,
    subtitles:[{start:0.3,end:1.2,text:'line '+id}]
  })), merges:[{ id:'G01', video:group, from:'A', to:'B', duration:3,
    shots:[{id:'A',start:0,end:1.5},{id:'B',start:1.5,end:3}] }], tasks:[
    make('char','image'), make('set','image'), make('firstA','image'), make('firstB','image'),
    make(group,'video_t2v',[ref('char'),ref('set')]), make('Avideo','video_i2v',[ref('firstA')]),
    make('Bvideo','video_i2v',[ref('firstB')]), make('lastB','extract_last_frame',[{role:'source',taskId:'Bvideo'}]),
    make('Cvideo','video_i2v',[{role:'first_frame',taskId:'lastB'}])
  ] };
  const save = () => fs.writeFileSync(planPath, JSON.stringify(plan));
  save();
  function call(...args) { return spawnSync(process.execPath,[runner,planPath,...args],{encoding:'utf8'}); }
  function ok(...args) {
    const res=call(...args); assert.equal(res.status,0,res.stderr); return JSON.parse(res.stdout);
  }
  function reject(...args) { const res=call(...args); assert.notEqual(res.status,0); return res.stderr; }
  const scope = ['--shots','A,B'];
  function review(cuts, token, ...flags) {
    const file = path.join(dir,'review.json');
    fs.writeFileSync(file, JSON.stringify(cuts));
    return ['review',group,file,token,...(flags.length ? flags : scope)];
  }
  return {ok, reject, source, review, plan, save, scope, dir};
}

mediaTest('合併實剪保護對時事件，改剪要說明、重測字幕並能回連原片', t => {
  const {ok,reject,source,scope,review,plan,save}=setup(t);
  plan.clipAcceptance=1;
  plan.shots[0].duration=plan.shots[1].duration=2;
  plan.merges[0].duration=4;
  plan.merges[0].shots[0].end=plan.merges[0].shots[1].start=2;
  plan.merges[0].shots[1].end=4;
  plan.filmReview={rows:[{shot:'A',end_shot:'B',status:'review'}]};
  save();
  ok('bind',group,source,...scope);
  const pending=ok('next',...scope).next;
  assert.ok(pending.cutRequirements.every(c=>c.protectedTiming));
  const a={id:'A',start:0,end:.1}, b={id:'B',start:.1,end:4};
  assert.match(reject(...review([a,b],pending.reviewSignature)),/複核事件/);
  plan.filmReview.rows=[];
  save();
  const token=ok('next',...scope).next.reviewSignature;
  assert.notEqual(token,pending.reviewSignature);
  assert.match(reject(...review([a,b],token)),/retimeReason/);
  a.end=b.start=1.2;
  a.retimeReason='縮短前段沉默'; b.retimeReason='多留聽者反應';
  assert.match(reject(...review([a,b],token)),/measuredSubtitles/);
  a.measuredSubtitles=[{start:.1,end:1.3}];
  assert.match(reject(...review([a,b],token)),/字幕超界/);
  assert.equal(ok('next',...scope).complete,false);
  a.measuredSubtitles=[{start:.1,end:1.1}];
  b.measuredSubtitles=[{start:.4,end:1.4}];
  ok(...review([a,b],token));
  const edit=ok('timeline',...scope);
  assert.equal(edit.shots[0].sourceFile,source);
  assert.match(edit.shots[0].sourceDigest,/^[a-f0-9]{64}$/);
  assert.equal(edit.shots[1].retimeReason,b.retimeReason);
  assert.deepEqual(edit.subtitles.map(c=>[c.start,c.end,c.estimated]),[[.1,1.1,false],[1.6,2.6,false]]);
  plan.shots[0].subtitles[0].text='換一句話';
  save();
  assert.equal(ok('next',...scope).next.status,'needs_review');
});

mediaTest('同源畫面晚半秒，逐鏡登記和時間線都取有效 48 幀', t => {
  const {ok,plan,save,dir}=setup(t);
  plan.clipAcceptance=1;
  plan.merges=[];
  plan.shots=[plan.shots[0]];
  plan.shots[0].duration=2;
  save();
  const source=path.join(dir,'late.mp4');
  const r=spawnSync(getFfmpeg(),['-v','error','-itsoffset','0.5','-f','lavfi','-i',
    'testsrc2=size=96x54:rate=24:duration=2','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=2',
    '-c:v','libx264','-fps_mode','passthrough','-c:a','aac',source],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  ok('bind','Avideo',source);
  const take=ok('next').next;
  assert.equal(take.technical.duration,2);
  assert.equal(take.technical.videoOffset,.5);
  ok('review-clip','Avideo',take.clipReviewSignature,'accept');
  const timeline=ok('timeline');
  assert.equal(timeline.duration,2);
  assert.equal(timeline.shots[0].videoOffset,.5);
  assert.equal(timeline.subtitles[0].estimated,true);
});

mediaTest('全段一次送件、中斷續接、實測切點留聲、逐鏡抽幀與字幕重排', t => {
  const {ok, reject, source, scope, review} = setup(t);
  assert.equal(ok('next',...scope).next.id,'char');
  ok('bind','char',image,...scope);
  ok('bind','set',alternate,...scope);
  const task = ok('next',...scope).next;
  assert.equal(task.id,group);
  assert.deepEqual(task.inputs.map(r => r.file),[image,alternate]);
  const attempt = ok('start',group,task.signature,...scope).attemptId;
  ok('submitted',group,'job1','--attempt',attempt,...scope);
  assert.equal(ok('next',...scope).next.job,'job1');
  assert.equal(ok('next','--shots','A').next.job,'job1');
  assert.equal(ok('next','--no-merges',...scope).next.job,'job1');
  assert.match(reject('start',group,task.signature,...scope),/submitted/);
  ok('finish',group,source,'--attempt',attempt,...scope);
  const pending = ok('next',...scope);
  assert.equal(pending.complete,false);
  assert.equal(pending.next.status,'needs_review');
  const token = pending.next.reviewSignature;
  const cuts = [{id:'A',start:0.22,end:1.41},{id:'B',start:1.41,end:3.5}];
  assert.match(reject(...review(cuts,'outdated')),/reviewSignature/);
  ok(...review(cuts,token));
  const deliver = ok('next',...scope);
  assert.equal(deliver.complete,true);
  assert.equal(new Set(deliver.outputs).size,2);
  for (const [index,file] of deliver.outputs.entries()) {
    assert.notEqual(file,source);
    const audio = spawnSync(getFfmpeg(),['-v','error','-i',file,'-map','0:a:0','-f','null','-'],{encoding:'utf8'});
    assert.equal(audio.status,0,audio.stderr);
    const video = spawnSync(getFfmpeg(),['-v','error','-i',file,'-map','0:V:0','-progress','pipe:1','-f','null','-'],{encoding:'utf8'});
    assert.equal(video.status,0,video.stderr);
    assert.equal(Number([...video.stdout.matchAll(/^frame=(\d+)/gm)].at(-1)[1]),[12,21][index]);
  }
  ok(...review(cuts,token));
  assert.deepEqual(ok('next',...scope).outputs,deliver.outputs);
  assert.deepEqual(ok('next','--shots','B').outputs,[deliver.outputs[1]]);
  const downstream = ok('next','--goal','frames','--shots','C').next;
  assert.equal(downstream.id,'lastB');
  assert.equal(downstream.inputs[0].file,deliver.outputs[1]);
  ok('extract','lastB','--goal','frames','--shots','C');
  const timeline = ok('timeline',...scope);
  assert.deepEqual(timeline.shots.map(s => [s.id,s.start,s.end]),[['A',0,1.2],['B',1.2,3.3]]);
  assert.equal(timeline.shots[1].sourceStart,1.4);
  assert.deepEqual(JSON.parse(fs.readFileSync(timeline.timelineFile)).shots,timeline.shots);
  assert.match(fs.readFileSync(timeline.subtitlesFile,'utf8'),/00:00:01,620 --> 00:00:02,880\nline B/);
  fs.writeFileSync(deliver.outputs[0],'corrupt');
  assert.equal(ok('next',...scope).next.status,'needs_review');
  ok(...review(cuts,token));
  const restored = ok('next',...scope);
  assert.equal(restored.complete,true);
  assert.equal(restored.outputs[1],deliver.outputs[1]);
  assert.notEqual(restored.outputs[0],deliver.outputs[0]);
});

mediaTest('部分驗收保留好鏡，單鏡替補，拒絕錯序、越界、重疊與舊版本', t => {
  const {ok, reject, source, review, scope} = setup(t);
  ok('bind',group,source,...scope);
  const token = ok('next',...scope).next.reviewSignature;
  const a = {id:'A',start:0,end:1.2}, b = {id:'B',reject:'反應順序錯誤'};
  for (const cuts of [[a],[b,a],[a,{id:'B',start:1,end:2}],[a,{id:'B',start:2,end:4.1}],
    [{id:'A',start:0.001,end:0.002},b],[a,{id:'B',reject:''}],[a,{...b,start:1}]]) {
    assert.match(reject(...review(cuts,token)),/切點|鏡|reject|區間/);
    assert.equal(ok('next',...scope).next.reviewSignature,token);
  }
  assert.match(reject(...review([a,b],token,'--shots','A')),/範圍/);
  ok(...review([a,b],token));
  const solo = ok('next',...scope);
  assert.equal(solo.next.id,'firstB');
  const accepted = ok('next','--shots','A').outputs[0];
  assert.match(reject(...review([a,{id:'B',start:1.2,end:3}],token)),/其他切點/);
  ok('bind','Bvideo',stillClip,...scope);
  assert.deepEqual(ok('next',...scope).outputs,[accepted,stillClip]);
  assert.equal(ok('timeline',...scope).duration,2.2);
  ok('bind',group,stillClip,...scope);
  const revised = ok('next',...scope);
  assert.equal(revised.next.status,'needs_review');
  assert.notEqual(revised.next.reviewSignature,token);
  assert.match(reject(...review([a,b],token)),/reviewSignature/);
  ok(...review([{id:'A',start:0,end:1},b],revised.next.reviewSignature));
  assert.equal(ok('timeline',...scope).duration,2);
});

mediaTest('保留既有單鏡與全段退回，完整狀態仍可讀取退回原因', t => {
  const {ok, reject, source, scope, plan, save, review} = setup(t);
  ok('bind','Avideo',stillClip,'--shots','A');
  assert.equal(ok('next',...scope).next.id,'firstB');
  assert.match(reject('timeline','--goal','frames',...scope),/已驗收/);
  const isolated = ['--state-dir',path.join(path.dirname(source),'other'),...scope];
  ok('bind',group,source,...isolated);
  const sig = ok('next',...isolated).next.reviewSignature;
  ok(...review([{id:'A',reject:'遮擋失敗'},{id:'B',reject:'角色錯誤'}],sig,...isolated));
  assert.equal(ok('next',...isolated).next.id,'firstA');
  const reviewed = ok('status',...isolated).tasks.find(t => t.id === group);
  assert.equal(reviewed.review[0].reject,'遮擋失敗');
  plan.merges.push({...plan.merges[0]});
  save();
  assert.match(reject('next',...scope),/無效的合併段/);
  plan.merges[1].video='Avideo';
  save();
  assert.match(reject('next',...scope),/重疊/);
  plan.merges[1].shots[1]={id:'missing'};
  save();
  assert.match(reject('next',...scope),/找不到鏡號/);
});

mediaTest('指定已採用的單鏡返修，保留同段鄰鏡並以新版重排時間線與下游末幀', t => {
  const {ok, reject, scope, source, review, plan, save} = setup(t);
  const firstB = plan.tasks.find(task => task.id === 'firstB');
  firstB.kind = 'extract_last_frame';
  firstB.inputs = [{role:'source',taskId:'Avideo'}];
  save();
  ok('bind',group,source,...scope);
  const token = ok('next',...scope).next.reviewSignature;
  ok(...review([{id:'A',start:0.2,end:1.4},{id:'B',start:1.4,end:3.5}],token));
  const [kept,replaced] = ok('next',...scope).outputs;
  const downstream = ['--goal','frames','--shots','C'];
  ok('extract','lastB',...downstream);
  assert.deepEqual(ok('next','--shots','B').outputs,[replaced]);
  assert.equal(ok('status','--no-merges').tasks.find(task => task.id === 'Bvideo').file,replaced);

  const repair = ['--shots','B','--no-merges'];
  const frame = ok('next',...repair).next;
  assert.equal(frame.id,'firstB');
  assert.equal(frame.inputs[0].file,kept);
  ok('extract','firstB',...repair);
  const solo = ok('next',...repair).next;
  assert.equal(solo.id,'Bvideo');
  const attempt = ok('start',solo.id,solo.signature,...repair).attemptId;
  ok('submitted',solo.id,'replacement-job','--attempt',attempt,...repair);
  assert.equal(ok('next',...scope).next.job,'replacement-job');
  assert.match(reject('start',solo.id,solo.signature,...repair),/submitted/);
  ok('failed',solo.id,'返修送件失敗','--attempt',attempt,...repair);
  assert.deepEqual(ok('next',...scope).outputs,[kept,replaced]);
  const adoptedB = ok('status',...scope).tasks.find(task => task.id === 'Bvideo');
  assert.equal(adoptedB.reason,undefined);
  assert.equal(adoptedB.job,undefined);
  assert.equal(ok('next',...repair).next.reason,'返修送件失敗');
  ok('retry',solo.id,'--attempt',attempt,...repair);
  const again = ok('next',...repair).next;
  const newAttempt = ok('start',solo.id,again.signature,...repair).attemptId;
  ok('finish',solo.id,source,'--attempt',newAttempt,...repair);
  assert.match(reject('timeline',...scope),/B 逐鏡檔為 4 秒.*bind Bvideo/);
  ok('bind',solo.id,stillClip,...repair);
  assert.deepEqual(ok('next',...scope).outputs,[kept,stillClip]);
  assert.deepEqual(ok('next',...repair).outputs,[stillClip]);
  const timeline = ok('timeline',...scope);
  assert.equal(timeline.shots[0].mergeId,'G01');
  assert.equal(timeline.shots[1].mergeId,undefined);
  assert.equal(timeline.shots[1].start,1.2);
  assert.equal(timeline.duration,2.2);
  assert.match(fs.readFileSync(timeline.subtitlesFile,'utf8'),/00:00:01,400 --> 00:00:02,000\nline B/);
  assert.equal(ok('next',...downstream).next.inputs[0].file,stillClip);
});

mediaTest('明確重試合併段時先續查在途單鏡，再補其餘鏡並保留已採用單鏡', t => {
  const {ok, reject, scope, source, review} = setup(t);
  ok('bind','char',image,...scope);
  ok('bind','set',image,...scope);
  const step = ok('next',...scope).next;
  const first = ok('start',group,step.signature,...scope).attemptId;
  ok('failed',group,'整段送件失敗','--attempt',first,...scope);
  ok('bind','firstA',image,...scope);
  const solo = ok('next','--shots','A').next;
  const soloAttempt = ok('start',solo.id,solo.signature,'--shots','A').attemptId;
  ok('submitted',solo.id,'running-A','--attempt',soloAttempt,...scope);
  ok('retry',group,'--attempt',first,...scope);
  assert.equal(ok('next',...scope).next.job,'running-A');
  assert.match(reject('start',group,step.signature,...scope),/不需要/);
  ok('finish',solo.id,stillClip,'--attempt',soloAttempt,...scope);
  const retried = ok('next',...scope).next;
  assert.equal(retried.id,group);
  const second = ok('start',group,retried.signature,...scope).attemptId;
  assert.notEqual(second,first);
  ok('finish',group,source,'--attempt',second,...scope);
  const token = ok('next',...scope).next.reviewSignature;
  ok(...review([{id:'A',reject:'沿用已驗收單鏡'},{id:'B',start:1,end:2}],token));
  const delivery = ok('next',...scope);
  assert.equal(delivery.complete,true);
  assert.equal(delivery.outputs[0],stillClip);
});

mediaTest('限制範圍、逐鏡覆寫與服務失敗不擴大生成；配方變更使依賴失效', t => {
  const {ok, reject, source, scope, plan, save, review} = setup(t);
  assert.equal(ok('next','--shots','A').next.id,'firstA');
  assert.equal(ok('next','--goal','frames',...scope).next.id,'firstA');
  assert.equal(ok('next','--no-merges',...scope).next.id,'firstA');
  assert.match(reject('next','--unknown',...scope),/多餘參數/);
  assert.match(reject('timeline',...scope),/已驗收/);
  ok('bind','char',image,...scope); ok('bind','set',image,...scope);
  const step = ok('next',...scope).next;
  assert.match(reject('start',group,step.signature,'--shots','A'),/範圍/);
  const attempt = ok('start',group,step.signature,...scope).attemptId;
  ok('failed',group,'工具拒絕多圖','--attempt',attempt,...scope);
  assert.equal(ok('next',...scope).next.id,'firstA');
  ok('retry',group,'--attempt',attempt,...scope);
  const next = ok('next',...scope).next;
  const attempt2 = ok('start',group,next.signature,...scope).attemptId;
  assert.notEqual(attempt2,attempt);
  assert.match(reject('finish',group,source,'--attempt',attempt,...scope),/嘗試 ID/);
  ok('finish',group,source,'--attempt',attempt2,...scope);
  const token = ok('next',...scope).next.reviewSignature;
  ok(...review([{id:'A',start:0,end:1},{id:'B',start:1,end:2}],token));
  ok('bind','char',alternate,...scope);
  assert.equal(ok('next',...scope).next.id,group);
  assert.equal(ok('next','--shots','A').next.id,'firstA');
  plan.tasks.find(t => t.id === group).prompts = {zh:'修訂'};
  save();
  assert.notEqual(ok('next',...scope).next.signature,next.signature);
});
