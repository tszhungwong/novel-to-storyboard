import { test } from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';
import { editList, renderAnimatic } from '../plugin/shared/scripts/render_animatic.mjs';

const plan = { episode: 'EP01', aspect: '16:9', shots: ['a','b','c'].map(id => ({ id, duration: .5 })) };
const edit = { episode: 'EP01', fps: 24, shots: [{ shot: 'b', image: '紅.png' }, { shot: 'c', video: '藍.mp4', inFrame: 3 }],
  audio: '聲.wav', compare: { after: 'b', shiftFrames: -2 } };

test('只移一個剪點，維持原速和兩端位置，拒絕跳鏡、變速與超界', () => {
  const { A, B } = editList(plan, edit);
  assert.deepEqual(A.map(r => [r.start,r.end,r.inFrame]), [[0,12,0],[12,24,3]]);
  assert.deepEqual(B.map(r => [r.start,r.end,r.inFrame]), [[0,10,0],[10,24,1]]);
  for (const change of [{ episode:'X' }, { fps:25 }, { shots: edit.shots.slice().reverse() },
    { shots: [{shot:'b',image:'x',video:'y'}] }, { speed:2 }, ...[-4,0,12,1.5].map(shiftFrames => ({compare:{after:'b',shiftFrames}}))])
    assert.throws(() => editList(plan, { ...edit, ...change }));
  assert.throws(() => editList({ ...plan, shots:[{id:'b'}] }, edit), /正整數幀/);
});

mediaTest('原速試剪實測逐幀切換、相同聲軌、版本和素材不足', t => {
  let bin;
  try { bin = getFfmpeg(); } catch (e) { if (e.code === 'DECODER_UNAVAILABLE') return t.skip(e.message); throw e; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'animatic-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  const file = name => path.join(dir, name);
  const ff = (...args) => execFileSync(bin, ['-nostdin','-v','error',...args], {cwd:dir, windowsHide:true});
  const make = (source, ...args) => ff('-f','lavfi','-i',source,...args);
  make('color=red:s=64x36','-frames:v','1','紅.png');
  make('color=blue:s=64x36:r=24:d=1','-c:v','libx264','藍.mp4');
  make('sine=duration=1.2','聲.wav');
  fs.writeFileSync(file('plan.json'),JSON.stringify(plan));
  function render(name, changes={}) {
    fs.writeFileSync(file('edit.json'),JSON.stringify({ ...edit,...changes }));
    return renderAnimatic(file('plan.json'),file('edit.json'),file(name));
  }
  const { cuts } = render('out');
  const audios = [];
  for (const [name, boundary] of [['A',12],['B',10]]) {
    const movie = file('out/' + cuts[name].file);
    assert.equal(cuts[name].sha256, createHash('sha256').update(fs.readFileSync(movie)).digest('hex'));
    const pixels = ff('-i',movie,'-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-');
    assert.equal(pixels.length,72);
    for (let i=0;i<24;i++) assert.equal(pixels[i*3] > pixels[i*3+2], i < boundary);
    audios.push(ff('-i',movie,'-map','0:a:0','-f','s16le','-'));
  }
  assert.deepEqual(audios[0],audios[1]);
  assert.throws(() => render('out'), /不覆寫/);
  assert.throws(() => render('missing',{ audio:'absent.wav' }), /找不到/);
  assert.throws(() => render('bad',{ audio:'紅.png' }), /驗收失敗/);
  make('sine=duration=0.3','short.wav');
  assert.throws(() => render('short',{ audio:'short.wav' }), /暫聲不足/);
  assert.throws(() => render('over',{ shots:[edit.shots[0],{...edit.shots[1],inFrame:15}] }), /餘量/);
  assert.equal(fs.existsSync(file('over/animatic.json')),false);
  assert.equal(render('silent',{ audio:undefined, compare:undefined, shots:edit.shots.slice(0,1) }).audio,null);
  const flash = render('flash',{ fps:60, audio:undefined, compare:{after:'b',shiftFrames:29} });
  assert.equal(flash.cuts.B.rows[1].start,59);
  assert.equal(flash.cuts.B.rows[1].end,60);
  for (const [name, boundary] of [['A',30],['B',59]]) {
    const pixels = ff('-i',file('flash/' + flash.cuts[name].file),'-vf','scale=1:1',
      '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-');
    assert.equal(pixels.length,60 * 3);
    for (let i=0;i<60;i++) assert.equal(pixels[i*3] > pixels[i*3+2], i < boundary);
  }
  assert.equal(render('still60',{fps:60, audio:undefined, compare:undefined, shots:edit.shots.slice(0,1)}).frames,30);
});
