import { examples as exampleRoot } from './fixtures/seed.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import { fileURLToPath } from 'node:url';

import { evaluateTake, takeReviewError } from '../plugin/shared/scripts/take_review.mjs';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sharedDir=path.join(root, 'plugin', 'shared');
const spec={
  events:[{id:'word',at:0.2,audio:'字尾落下'},{id:'lift',at:0.5,frame:'右手離腰'},{id:'rest',at:0.85,frame:'手回腰側'}],
  before:[['word','lift',0.05],['lift','rest']]
};
const scratch=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'take-review-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
};
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const save=(dir,file,value)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(value));
function node(name,args,cwd) {
  const r=spawnSync(process.execPath,[path.join(sharedDir,'scripts',name),...args],{cwd,encoding:'utf8'});
  assert.ifError(r.error);
  return r;
}

test('姿勢和音軌事件有序且必須對應清單中的時刻',()=>{
  assert.equal(takeReviewError(spec,2),'');
  assert.match(takeReviewError({...spec,before:[['rest','lift']]},2),/順序/);
  assert.match(takeReviewError({...spec,events:[...spec.events,{...spec.events[2]}]},2),/唯一/);
  assert.match(takeReviewError(spec,0.8),/片段內/);
  assert.equal(evaluateTake(spec,1,{word:0.2,lift:0.52,rest:0.86}).status,'pass');
  assert.equal(evaluateTake(spec,1,{word:0.51,lift:0.3,rest:0.86}).status,'fail');
  assert.equal(evaluateTake(spec,1,{word:0.2,lift:0.24,rest:0.86}).status,'fail');
  assert.equal(evaluateTake(spec,1,{word:0.2,lift:null}).status,'fail');
  assert.equal(evaluateTake(spec,1,{word:0.2,lift:0.6}).status,'unreviewed');
  assert.throws(()=>evaluateTake(spec,1,{rest:1}),/越界/);
  const ownOnly = { events: [{ id: 'constructor', at: 0.2, frame: '入畫' }] };
  assert.equal(evaluateTake(ownOnly, 1, {}).status, 'unreviewed');
  assert.equal(evaluateTake(ownOnly, 1, { constructor: .2 }).status, 'pass');
});

test('建置匯出逐鏡預演資料，無效事件攔截建置',t=>{
  const dir=scratch(t),examples=exampleRoot;
  fs.copyFileSync(path.join(examples,'bible.json'),path.join(dir,'bible.json'));
  const episode=read(examples,'EP01.json');
  const shot=episode.shots[1];
  shot.take_review=spec;
  save(dir,'EP01.json',episode);
  const args=['bible.json','EP01.json','--production-plan','plan.json'];
  const build=node('build_storyboard.mjs',args,dir);
  assert.equal(build.status,0,build.stdout+build.stderr);
  assert.deepEqual(read(dir,'plan.json').shots[1].takeReview,spec);
  assert.match(fs.readFileSync(path.join(dir,'out','EP01-storyboard.md'),'utf8'),/關鍵姿勢與聲畫預演/);
  shot.take_review={...spec,before:[['unknown','rest']]};
  save(dir,'EP01.json',episode);
  const failure=node('build_storyboard.mjs',args,dir);
  assert.notEqual(failure.status,0);
  assert.match(failure.stdout+failure.stderr,/take_review.before/);
  assert.deepEqual(read(dir,'plan.json').shots[1].takeReview,spec);
});

mediaTest('從同一樣片擷取預演幀及音軌，驗收提早抬手',t=>{
  const dir=scratch(t), clip=path.join(dir,'sample.mp4');
  const made=spawnSync(getFfmpeg(),['-v','error','-f','lavfi','-i','color=c=black:s=32x32:r=25:d=1.25',
    '-f','lavfi','-i','sine=frequency=900:duration=1.75','-c:v','libx264','-c:a','aac',clip],{encoding:'utf8'});
  assert.equal(made.status,0,made.stderr);
  save(dir,'plan.json',{shots:[{id:'EP01-002',video:'EP01-002:video',takeReview:spec}],
    tasks:[{id:'EP01-002:video',duration:1.25,inputs:[]}]});
  const args=['plan.json','EP01-002','review'];
  const prepare=node('take_review.mjs',['prepare',...args],dir);
  assert.equal(prepare.status,0,prepare.stderr);
  const result=node('take_review.mjs',['sample',...args,'sample.mp4'],dir);
  assert.equal(result.status,0,result.stderr);
  const evidence=read(dir,'review/media-evidence.json');
  assert.ok(evidence.duration >= 1.25 && evidence.duration < 1.3, evidence.duration);
  assert.equal(evidence.frames.length,2);
  assert.ok(evidence.audio.sha256 && fs.existsSync(evidence.audio.file));
  save(dir,'observed.json',{clipSha256:evidence.clipSha256,observed:{word:0.62,lift:0.58,rest:0.87}});
  const audit=node('take_review.mjs',['audit',...args,'sample.mp4','observed.json'],dir);
  assert.equal(audit.status,0,audit.stderr);
  assert.equal(read(dir,'review/audit.json').status,'fail');
  save(dir, 'observed.json', { clipSha256: evidence.clipSha256, observed: { word: 1.5, lift: 0.58, rest: 0.87 } });
  const outsideFrameRange = node('take_review.mjs', ['audit', ...args, 'sample.mp4', 'observed.json'], dir);
  assert.equal(outsideFrameRange.status, 1);
  assert.match(outsideFrameRange.stderr, /越界.*word/);
  save(dir,'observed.json',{clipSha256:'wrong',observed:{}});
  assert.notEqual(node('take_review.mjs',['audit',...args,'sample.mp4','observed.json'],dir).status,0);
});

mediaTest('重用驗收目錄時，末幀區間的證據取自當次樣片', t => {
  const dir = scratch(t);
  const plan = { shots: [{ id: 'shot', video: 'video', takeReview: { events: [{ id: 'end', at: .93, frame: '末幀' }] } }],
    tasks: [{ id: 'video', duration: 2 }] };
  save(dir, 'plan.json', plan);
  function review(clip, folder) {
    const args = ['plan.json', 'shot', folder, clip];
    const sample = node('take_review.mjs', ['sample', ...args], dir);
    assert.equal(sample.status, 0, sample.stderr);
    const evidence = read(dir, folder + '/media-evidence.json');
    save(dir, 'notes.json', { clipSha256: evidence.clipSha256, observed: { end: .98 } });
    const audit = node('take_review.mjs', ['audit', ...args, 'notes.json'], dir);
    assert.equal(audit.status, 0, audit.stderr);
    const result = read(dir, folder + '/audit.json');
    assert.equal(result.status, 'pass');
    assert.equal(result.frames[0].sha256, evidence.frames[0].sha256);
    return result.frames[0];
  }
  for (const [color, fps] of [['red', 30], ['blue', 2]]) {
    const clip = spawnSync(getFfmpeg(), ['-v','error','-f','lavfi','-i',
      'color=' + color + ':s=64x64:r=' + fps + ':d=1','-c:v','libx264',path.join(dir, color + '.mp4')], { encoding: 'utf8' });
    assert.equal(clip.status, 0, clip.stderr);
  }
  const red = review('red.mp4', 'reuse');
  const blue = review('blue.mp4', 'reuse');
  assert.notEqual(blue.sha256, red.sha256);
  assert.equal(blue.sha256, review('blue.mp4', 'fresh').sha256);
  const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  assert.equal(digest(red.file), red.sha256);
  assert.equal(digest(blue.file), blue.sha256);
  assert.equal(digest(path.join(dir, 'reuse', 'observed-end.png')), blue.sha256);
  const evidence = read(dir, 'reuse/media-evidence.json');
  plan.shots[0].takeReview.events[0].at = 1;
  save(dir, 'plan.json', plan);
  const outside = node('take_review.mjs', ['sample','plan.json','shot','reuse','blue.mp4'], dir);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /越界/);
  assert.deepEqual(read(dir, 'reuse/media-evidence.json'), evidence);

  const changing = spawnSync(getFfmpeg(), ['-v','error','-f','lavfi','-i',
    "color=red:s=64x64:r=2:d=1,drawbox=color=blue:t=fill:enable='gte(t,0.5)'",
    '-c:v','libx264',path.join(dir, 'change.mp4')], { encoding: 'utf8' });
  assert.equal(changing.status, 0, changing.stderr);
  plan.shots[0].takeReview.events = [0, .499, .5, .93].map((at, i) => ({ id: 'frame' + i, at, frame: '顏色' }));
  save(dir, 'plan.json', plan);
  const sampled = node('take_review.mjs', ['sample','plan.json','shot','reuse','change.mp4'], dir);
  assert.equal(sampled.status, 0, sampled.stderr);
  const [first, beforeCut, atCut, last] = read(dir, 'reuse/media-evidence.json').frames.map(f => f.sha256);
  assert.equal(first, beforeCut);
  assert.notEqual(beforeCut, atCut);
  assert.equal(atCut, last);
});
