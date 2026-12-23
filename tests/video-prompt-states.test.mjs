import { examples as exampleRoot } from './fixtures/seed.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const sharedDir = fileURLToPath(new URL('../plugin/shared/', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function build(t, edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = read(path.join(exampleRoot, 'bible.json'));
  const episode = read(path.join(exampleRoot, 'EP01.json'));
  const shot = n => episode.shots[n-1];
  Object.assign(shot(5).line, {type:'對白',who:'C01'});
  edit(bible, shot);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(episode));
  const result = spawnSync(process.execPath, [path.join(sharedDir, 'scripts/build_storyboard.mjs'),
    'bible.json', 'EP01.json', '--production-plan', 'production.json'], { cwd: dir, encoding: 'utf8' });
  assert.ifError(result.error);
  const file = path.join(dir, 'production.json');
  const plan = fs.existsSync(file) ? read(file) : null;
  const task = (n, step = 'video') => plan?.tasks.find(x => x.id === `EP01-00${n}:${step}`);
  return { code: result.status, log: result.stdout + result.stderr, task, video: n => task(n)?.prompts.zh };
}

test('影片分句保留成對引號，卡字段落的逗號不加句號', t => {
  const r = build(t, (b, shot) => {
    b.project.audio_plan = '原生音訊';
    shot(5).motion = '林晚抬眼。『未拆』兩字讓她下眼瞼收緊。';
    shot(5).line.text = '你還沒拆，是真的嗎？';
    shot(5).line.cues = [{after:'你還沒拆，', action:'林晚眨眼。'}];
  });
  assert.equal(r.code, 0, r.log);
  assert.match(r.video(5), /。\n\n『未拆』兩字/);
  assert.match(r.video(5), /你還沒拆，”\n\n林晚眨眼/);
});

test('時間碼越界不輸出，明寫停頓會加進時間估算', t => {
  const r = build(t, (b, shot) => {
    b.project.audio_plan = '原生音訊';
    shot(5).duration = 4;
    shot(5).motion = '0–1秒｜陳嶼抬眼。\n9–10秒｜陳嶼低頭。';
    shot(5).line.cues = [{ after:shot(5).line.text, action:'陳嶼靜停四秒，右手放下。' }];
  });
  assert.notEqual(r.code, 0, r.log);
  assert.match(r.log, /超過生成時長 4 秒/);
  assert.match(r.log, /明寫停頓約需/);
  assert.equal(r.task(5), undefined);
});

test('原生音效省去人聲、用後配動作，舊稿混寫警告', t => {
  const r = build(t, (b, shot) => {
    b.project.audio_plan = '原生音效';
    shot(2).line.native_audio = {entry:'信封入畫後有畫外聲。'};
    shot(2).line.text = '她不敢拆開那封信。';
    shot(3).line = {type:'旁白',who:'旁白',text:'她還沒敢拆開信封。'};
    shot(3).sound = `門外有人說：「${shot(3).line.text}」`;
    shot(2).sound = '紙張沙沙響';
    shot(5).line.cues = [{after:shot(5).line.text,action:'林晚說完抬眼。',dub_action:'林晚把視線從信封抬向對方。'}];
    shot(6).line.cues = [{after:shot(6).line.text,action:'林晚說完抬眼。'}];
  });
  assert.equal(r.code, 0, r.log);
  assert.match(r.video(2), /紙張沙沙響/);
  assert.doesNotMatch(r.video(2), /她不敢拆開那封信|信封入畫後有畫外聲/);
  assert.doesNotMatch(r.video(3), /她還沒敢拆開信封/);
  assert.match(r.video(5), /從信封抬向對方/);
  assert.doesNotMatch(r.video(5), /說完抬眼/);
  assert.match(r.log, /sound 混入了 line 台詞/);
  assert.match(r.log, /後配卡字動作仍依賴人聲/);
});

test('原生音訊只在選用時生成明確的畫外台詞', t => {
  const r = build(t, (b, shot) => {
    b.project.audio_plan = '原生音訊';
    shot(2).line.native_audio = {entry:'信封入畫後有畫外聲。'};
    shot(2).sound = '紙張沙沙響';
    shot(3).line = {type:'旁白',who:'旁白',text:'她還沒敢拆開信封。'};
  });
  assert.equal(r.code, 0, r.log);
  assert.match(r.video(2), /信封入畫後有畫外聲。.*“她不敢拆。/);
  assert.doesNotMatch(r.video(3), /她還沒敢拆開信封/);
});

test('後配卡字動作不能是空文', t => {
  const r = build(t, (b, shot) => {
    shot(5).line.cues = [{after:shot(5).line.text,action:'林晚抬眼。',dub_action:'  '}];
  });
  assert.notEqual(r.code, 0, r.log);
  assert.match(r.log, /line\.cues\[0\]\.dub_action：須提供各提示詞語言的後配可見動作/);
});

test('拉遠時局部角色在尾幀取得造型參考，首幀只借衣料', t => {
  const r = build(t, (b, shot) => {
    const s = shot(5);
    s.line = null;
    s.camera = '變焦拉遠';
    s.end = '拉遠到整張桌子，陳嶼露出側臉並望向林晚。';
    s.cast[0] = {char:'C02-a',partial:'畫右露出陳嶼的外套肩線',pos:'桌右側',reveal_in_end:true};
  });
  assert.equal(r.code, 0, r.log);
  assert.ok(r.task(5,'tail').inputs.some(x=>x.taskId?.includes('C02-a 設定圖')));
  assert.match(r.task(5,'tail').prompts.zh, /陳嶼（參照圖\d+）露出側臉/);
  assert.match(r.task(5,'first').prompts.zh, /外套肩線（顏色與質感參照圖\d+）/);
});

test('雙寫視線及重做右手張開會提示作者核對', t => {
  const r = build(t, (b, shot) => {
    Object.assign(shot(5).cast[0],{gaze:'看信封',face:'瞳孔往門側偏',hands:'右手掌已張開'});
    shot(5).motion = '陳嶼的右手打開，眼睛抬起。';
  });
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /在 face 和 gaze 都指定視線/);
  assert.match(r.log, /右手在首幀已張開/);
});

test('本鏡起算的口語標籤、畫外進聲也須遵守成片時間與起訖',t=>{
  for (const [slot,text] of [['voice','本鏡起算 9 至 10 秒，門外傳來問話'],
    ['cue','本镜起算2.0至1.0秒，手放回桌上'],['motion','shot-local 9s, she stops']]) {
    const r=build(t,(b,shot)=>{
      b.project.audio_plan='原生音訊';
      const s=shot(5);
      s.duration=4;
      if (slot==='motion') s.motion=text;
      else if (slot==='cue') s.line.cues=[{after:s.line.text,action:text}];
      else {s.line.type='畫外音';s.line.native_audio={entry:text};}
    });
    assert.notEqual(r.code,0,r.log);
    assert.match(r.log,/倒序、重疊或超過生成時長 4 秒/);
    assert.equal(r.task(5),undefined);
  }
});
