import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { conform } from '../plugin/shared/scripts/editorial_handoff.mjs';

const digest='1'.repeat(64);
const mock = {
  digest:()=>digest,
  checkDeliveryClip:file=>({ videoOffset:0, frameEdges:Array.from({length:path.basename(file)==='raw'?73:25},(_,i)=>i/24) })
};
const run=(shots,subtitles=[])=>conform({episode:'EP01',duration:2,shots,subtitles},'.',24,mock);
const first={id:'A',file:'cut',digest,start:0,end:1,duration:1};
const second={...first,start:1,end:2};
const cue={shotId:'A',text:'跨切',start:0.75,end:1.25};
test('舊案只可單鏡字幕，跨鏡要明指最後一次使用',()=>{
  const pair=[first,{...second,id:'B'}];
  assert.equal(run(pair).edits[1].sourceIn,0);
  assert.throws(()=>run(pair,[cue]),/字幕/);
  for(const endShotId of ['A','C',null])assert.throws(()=>run(pair,[{...cue,endShotId}]),/字幕/);
  assert.equal(run(pair,[{...cue,endShotId:'B'}]).subtitles[0].end,1.25);
  assert.throws(()=>run(pair,[{...cue,endShotId:'B',end:1}]),/字幕/);
  assert.throws(()=>run(pair,[{...cue,endShotId:'B',start:1}]),/字幕/);
});
test('重放沿用原鏡號，區分使用位置和原片幀界',()=>{
  const original={file:'raw',digest,startFrame:12,endFrame:36};
  const replay={...second,useId:'again',original};
  const cut=run([first,replay],[{...cue,endShotId:'again'}]);
  assert.deepEqual(cut.edits.map(e=>[e.id,e.useId,e.sourceIn,e.sourceOut,e.recordIn,e.tailFrames]),
    [['A',undefined,0,24,0,0],['A','again',12,36,24,36]]);
  assert.throws(()=>run([first,second]),/重複/);
  assert.throws(()=>run([first,{...replay,useId:'A'}]),/重複/);
  assert.throws(()=>run([first,{...replay,mergeId:'M',sourceStart:0,sourceEnd:1}]),/衝突/);
  for(const patch of [{startFrame:-1},{endFrame:36.1},{endFrame:37},{startFrame:49,endFrame:73},{digest:'0'.repeat(64)}])
    assert.throws(()=>run([first,{...replay,original:{...original,...patch}}]),/幀界|摘要/);
});
