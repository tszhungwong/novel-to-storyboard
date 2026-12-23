import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getFfmpeg } from '../plugin/shared/scripts/check_media.mjs';
import { writeTimeline } from '../plugin/shared/scripts/merged_media.mjs';

const script = fileURLToPath(new URL('../plugin/shared/scripts/editorial_handoff.mjs', import.meta.url));
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file));
function run(command, args) {
  const result = spawnSync(command, args, {encoding:'utf8', windowsHide:true});
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout;
}

mediaTest('合併原片回連、逐鏡成片幀界、字幕與後期報告均綁定同版', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'otio-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'cut.mp4'), sourceFile = path.join(dir, '原片 #1.mp4');
  const audio = path.join(dir, 'dialogue.wav'), report = path.join(dir, 'review.txt');
  const out = path.join(dir, 'edit'), post = path.join(dir, 'post.json');
  const ffmpeg = getFfmpeg();
  run(ffmpeg, ['-v','error','-f','lavfi','-i','testsrc2=s=48x32:r=10:d=2','-c:v','libx264', sourceFile]);
  run(ffmpeg, ['-v','error','-i',sourceFile,'-ss','0.2','-t','1','-c:v','libx264', file]);
  run(ffmpeg, ['-v','error','-f','lavfi','-i','sine=d=2', audio]);
  fs.writeFileSync(report, '試聽前一秒');
  const clip = {file, digest: hash(file)};
  const { timelineFile } = writeTimeline(dir, 'EP01',
    ['A','B'].map(id => ({id, video:id, duration:1, subtitles:[{start:0,end:0.5,text:id}]})),
    new Map([['A', {...clip, sourceFile, sourceDigest:hash(sourceFile), mergeId:'G01',
      cut:{start:0.2,end:1.2,measuredSubtitles:[{start:0.1,end:0.6}]}}], ['B',clip]]));
  const record = {timelineSha256:hash(timelineFile), colorTransform:'待調色師確認',
    stems:[{role:'DX',file:'dialogue.wav',syncFrame:4}], reviews:[{file:'review.txt',startFrame:0,endFrame:10}]};
  fs.writeFileSync(post, JSON.stringify(record));
  const args = [timelineFile,out,'10',post], verify = ['--verify',timelineFile,out,post];
  const refuse = (argv, pattern) => {
    const res = spawnSync(process.execPath,[script,...argv],{encoding:'utf8'});
    assert.equal(res.status,1,res.stderr);
    assert.match(res.stderr,pattern);
  };
  run(process.execPath,[script,...args]);
  run(process.execPath,[script,...verify]);
  const manifest = read(path.join(out,'handoff.json')), edit = path.join(out,'edit.otio');
  const clips = read(edit).tracks.children[0].children;
  assert.equal(manifest.otioSha256, hash(edit));
  assert.equal(manifest.post.stems[0].digest, hash(audio));
  assert.equal(manifest.post.reviews[0].digest, hash(report));
  assert.deepEqual(manifest.subtitles.map(c => c.estimated),[false,true]);
  assert.deepEqual(manifest.edits.map(e => [e.recordIn,e.recordOut,e.headFrames,e.tailFrames]),[[0,10,2,8],[10,20,0,0]]);
  assert.deepEqual(clips.map(c => fileURLToPath(c.media_references.DEFAULT_MEDIA.target_url)),[sourceFile,file]);
  assert.deepEqual(clips.map(c => [c.source_range.start_time.value,c.source_range.duration.value]),[[2,10],[0,10]]);
  if (process.env.OTIO_PYTHON) {
    run(process.env.OTIO_PYTHON, ['-c', [
      'import opentimelineio as o, sys',
      'timeline = o.adapters.read_from_file(sys.argv[1])',
      'reloaded = o.adapters.read_from_string(o.adapters.write_to_string(timeline))',
      'track = reloaded.video_tracks()[0]',
      'assert reloaded.duration().to_seconds() == 2',
      'assert [(c.name, c.source_range.start_time.value, c.range_in_parent().start_time.value) for c in track] == [("A",2,0),("B",0,10)]',
      'assert track[0].media_reference.available_range.duration.value == 20',
      'assert track[0].media_reference.target_url == sys.argv[2]',
    ].join('\n'), edit, clips[0].media_references.DEFAULT_MEDIA.target_url]);
  }
  refuse(args,/EEXIST/);
  refuse([timelineFile,out,'24'],/固定幀率/);
  refuse([timelineFile,out,'10\/0'],/幀率/);
  fs.appendFileSync(report,'修訂');
  refuse(verify,/交接檔/);
  fs.writeFileSync(report,'試聽前一秒');
  fs.appendFileSync(edit,' ');
  refuse(verify,/交接檔/);
  fs.writeFileSync(post,JSON.stringify({...record,timelineSha256:'old'}));
  refuse(args,/版本不符/);
  const original = read(timelineFile);
  for (const [change, pattern] of [
    [x => delete x.shots[0].sourceDigest, /缺少來源/],
    [x => x.shots[0].sourceVideoOffset = 0.25, /偏移/],
    [x => x.shots[0].duration = 2, /成片剪點/],
    [x => Object.assign(x.shots[0], {sourceStart:0.21,sourceEnd:1.21}), /幀界/],
    [x => x.subtitles[0].end = 2, /字幕/],
  ]) {
    const timeline = structuredClone(original);
    change(timeline);
    fs.writeFileSync(timelineFile,JSON.stringify(timeline));
    refuse(args,pattern);
  }
  fs.writeFileSync(timelineFile,JSON.stringify(original,null,2)+'\n');
  fs.appendFileSync(sourceFile,'stale');
  refuse(verify,/摘要不符/);
  fs.appendFileSync(file,'stale');
  refuse(verify,/摘要不符.*cut.mp4/);
});
