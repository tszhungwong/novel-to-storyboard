// 三種影片輸入（圖生、文字加參考素材、純文字）、參考影片與聲音、生成紀錄與提示詞版本。
// 執行：node --test（需要 Node 18 以上）
import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import { mediaTest } from './fixtures/media-suite.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkMedia } from '../plugin/shared/scripts/check_media.mjs';

const sharedDir = fileURLToPath(new URL('../plugin/shared/', import.meta.url));
const builder = path.join(sharedDir, 'scripts', 'build_storyboard.mjs');
const runner = path.join(sharedDir, 'scripts', 'run_production.mjs');
const fixture = (example, name) => JSON.parse(fs.readFileSync(path.join(exampleRoot, example, name), 'utf8'));

function scratch(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 改一個範例、建出分鏡與製作清單。dir 可以重複用，模擬重跑。 */
function build(t, edit, { example = '', dir = scratch(t, 'storyboard-gen-') } = {}) {
  const bible = fixture(example, 'bible.json');
  const episode = fixture(example, 'EP01.json');
  edit?.(bible.project, episode, bible);
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(episode));
  const plan = path.join(dir, 'plan.json');
  const result = spawnSync(process.execPath, [builder, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'),
    '--production-plan', plan], { encoding: 'utf8' });
  return {
    ...result, dir,
    output: result.stdout + result.stderr,
    plan: () => JSON.parse(fs.readFileSync(plan, 'utf8')),
    out: (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8'),
  };
}
const moving = (episode) => episode.shots.filter((s) => !['靜幀', '靜幀運鏡'].includes(s.render));
const videoTask = (plan, shotId) => plan.tasks.find((x) => x.id === plan.shots.find((s) => s.id === shotId).video);

// ---------- 最小的 CSV 讀寫（測試用） ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const toCsv = (rows) => '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';

// ---------- 純文字與參考生影片 ----------
test('video_mode text：影片只收文字，靜幀後製保留它需要的首幀', (t) => {
  const result = build(t, (p) => { p.video_mode = 'text'; });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  for (const s of plan.shots) {
    const clip = plan.tasks.find((x) => x.id === s.video);
    if (!clip || !clip.kind.startsWith('video_')) continue;
    assert.equal(clip.kind, 'video_t2v');
    assert.deepEqual(clip.inputs, [], s.id + ' 的影片不該掛素材');
    assert.deepEqual([s.firstFrame, s.tailFrame], [null, null]);
    assert.doesNotMatch(clip.prompts.zh, /圖\d|參照圖|\{\{ref:/u, s.id);
  }
  const still = plan.shots.find(s => s.render === '靜幀運鏡');
  assert.ok(plan.tasks.find(x => x.id === still.firstFrame).inputs.some(i => i.role === 'reference'));
  assert.match(result.out('settings.md'), /純文字生影片/u);
  assert.match(result.out('EP01-storyboard.md'), /首幀製作用參考圖/u);
});

test('整合型角色設定圖沿用資產編號，逐鏡可掛母圖或裁出的單圖', (t) => {
  const result = build(t, (p, episode) => {
    p.video_mode = 't2v';
    episode.shots.find((s) => s.id === 'EP01-003').video_inputs = {
      mode: 'reference', references: [{ file: 'refs/C01-a-profile.png', use: '側臉與髮型' }],
    };
    episode.shots.find(s => s.id === 'EP01-007').refs.push('EP01-002 的首幀圖');
  });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  const sheet = plan.tasks.find((task) => task.id === 'asset:C01-a 設定圖');
  const face = plan.tasks.find((task) => task.id === 'asset:C01 頭像');
  assert.match(sheet.prompts.zh, /整合型角色設定圖/);
  assert.deepEqual(face.inputs, [{ role: 'reference', taskId: sheet.id }]);
  const clip = videoTask(plan, 'EP01-002');
  const first = plan.tasks.find(task => task.id === 'EP01-002:first');
  for (const task of [first, clip]) {
    const input = task.inputs.find((i) => i.taskId === sheet.id);
    assert.equal(input.role, 'reference');
    assert.match(input.ignore.zh, /分格、比例線、色票/);
    assert.match(task.prompts.zh, /分格、比例線、色票/);
  }
  const cropped = videoTask(plan, 'EP01-003');
  assert.deepEqual(cropped.inputs.map(({ taskId, use }) => [taskId, use.zh]), [
    ['external:file:' + path.join('refs', 'C01-a-profile.png'), '側臉與髮型'],
  ]);
});

test('video_mode 接受 r2v 與全能參考別名，寫錯時列出三種模式', (t) => {
  const r2v = build(t, (p) => { p.video_mode = 'r2v'; });
  assert.equal(r2v.status, 0, r2v.output);
  assert.match(r2v.output, /video_mode「r2v」當成「t2v」/u);
  const clips = r2v.plan().tasks.filter((x) => x.kind.startsWith('video_'));
  assert.ok(clips.every((x) => x.kind === 'video_t2v'));
  assert.ok(clips.some((x) => x.inputs.some((i) => i.role === 'reference')), 't2v 會自動掛參考圖');
  for (const mode of ['全能參考', '全能参考']) {
    const result = build(t, (p) => { p.video_mode = mode; });
    assert.equal(result.status, 0, result.output);
    const clip = videoTask(result.plan(), 'EP01-002');
    assert.equal(clip.kind, 'video_t2v');
    assert.ok(clip.inputs.some((input) => input.role === 'reference'));
  }
  const wrong = build(t, (p) => { p.video_mode = 'v2v'; });
  assert.match(wrong.output, /i2v（圖生影片）、t2v（文字＋參考素材）或 text（純文字）/u);
});

test('單一鏡頭 video_inputs.mode text：不掛素材；掛了就報錯', (t) => {
  let id;
  const ok = build(t, (_p, e) => {
    const s = moving(e)[0];
    id = s.id;
    s.video_inputs = { mode: 'text' };
  });
  assert.equal(ok.status, 0, ok.output);
  const clip = videoTask(ok.plan(), id);
  assert.equal(clip.kind, 'video_t2v');
  assert.deepEqual(clip.inputs, []);
  assert.doesNotMatch(clip.prompts.zh, /參照圖|圖\d/u);
  assert.match(ok.out('EP01-storyboard.md'), /影片輸入｜純文字/u);
  const bad = build(t, (_p, e) => {
    moving(e)[0].video_inputs = { mode: 'text', references: [{ asset: '外部圖', use: '臉型' }] };
  });
  assert.notEqual(bad.status, 0);
  assert.match(bad.output, /text（純文字）模式不掛參考素材/u);
});

// ---------- 參考影片與聲音 ----------
const MIXED = [
  { asset: '外部角色圖', use: '臉型' },
  { file: 'refs/turn.mp4', use: '轉身的節奏', ignore: '影片裡的場地' },
  { file: 'voice/c01.wav', use: 'C01 的聲線' },
  { file: 'refs/walk.mov', use: '步伐' },
];

test('逐鏡加掛影片與聲音：各自從 1 編號，模板用整份清單的序號，製作清單標出 media', (t) => {
  let id;
  const result = build(t, (p, e) => {
    p.video_ref_video_syntax = '@视频{n}';
    p.video_ref_audio_syntax = '@音频{n}';
    const s = moving(e)[0];
    id = s.id;
    s.video_inputs = { mode: 'reference', references: MIXED };
  });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  const clip = videoTask(plan, id);
  assert.match(clip.prompts.zh, /圖1（外部角色圖）只用於臉型/u);
  assert.match(clip.prompts.zh, /@视频1（turn\.mp4）只用於轉身的節奏，忽略影片裡的場地/u);
  assert.match(clip.prompts.zh, /@音频1（c01\.wav）只用於C01 的聲線/u);
  assert.match(clip.prompts.zh, /@视频2（walk\.mov）只用於步伐/u);
  assert.deepEqual(clip.inputs.map((i) => i.media || 'image'), ['image', 'video', 'audio', 'video']);
  const audio = plan.tasks.find((x) => x.id === clip.inputs[2].taskId);
  assert.equal(audio.kind, 'external');
  assert.equal(audio.media, 'audio');
  assert.equal(audio.sourceFile, 'voice/c01.wav');
  const template = plan.referenceTemplates[clip.id].prompts.zh;
  assert.match(template, /\{\{ref:2\}\}（turn\.mp4）只用於轉身的節奏/u);
  assert.match(template, /\{\{ref:3\}\}（c01\.wav）只用於C01 的聲線/u);
  assert.match(template, /\{\{ref:4\}\}（walk\.mov）只用於步伐/u);
  assert.doesNotMatch(result.output, /video_ref_video_syntax|video_ref_audio_syntax/u);
  assert.match(result.out('EP01-storyboard.md'), /@视频1＝refs\/turn\.mp4/u);
});

test('加掛影片或聲音卻沒填寫法：提示詞用預設的「影片1」「音訊1」並提示', (t) => {
  let id;
  const result = build(t, (_p, e) => {
    const s = moving(e)[0];
    id = s.id;
    s.video_inputs = { mode: 'reference', references: MIXED };
  });
  assert.equal(result.status, 0, result.output);
  const clip = videoTask(result.plan(), id);
  assert.match(clip.prompts.zh, /影片1（turn\.mp4）只用於轉身的節奏/u);
  assert.match(clip.prompts.zh, /音訊1（c01\.wav）只用於C01 的聲線/u);
  assert.match(result.output, /加掛了參考影片，但沒填 video_ref_video_syntax/u);
  assert.match(result.output, /加掛了參考聲音，但沒填 video_ref_audio_syntax/u);
});

test('文字模式的影片參考：素材檔沒填 name 時用檔名並提示', (t) => {
  let id;
  const result = build(t, (p, e) => {
    p.video_ref_mode = '文字';
    const s = moving(e)[0];
    id = s.id;
    s.video_inputs = { mode: 'reference', references: [{ asset: '外部角色圖', use: '臉型', name: '戴眼鏡的女子正面照' }, { file: 'refs/turn.mp4', use: '轉身的節奏' }] };
  });
  assert.equal(result.status, 0, result.output);
  assert.match(videoTask(result.plan(), id).prompts.zh, /turn\.mp4只用於轉身的節奏/u);
  assert.match(result.output, /turn\.mp4 沒填 name/u);
  assert.doesNotMatch(result.output, /沒填 video_ref_video_syntax/u);
});

test('影片與聲音的張數上限分開算；副檔名或來源寫錯會報錯', (t) => {
  const over = build(t, (p, e) => {
    p.video_ref_video_max = 1;
    p.video_ref_audio_max = 0;
    moving(e)[0].video_inputs = { mode: 'reference', references: MIXED };
  });
  assert.notEqual(over.status, 0);
  assert.match(over.output, /要掛 2 段影片，超過 video_ref_video_max 1/u);
  assert.match(over.output, /要掛 1 段聲音，超過 video_ref_audio_max 0/u);
  const badMax = build(t, (p) => { p.video_ref_video_max = -1; p.video_ref_audio_max = 'three'; });
  assert.match(badMax.output, /video_ref_video_max 請填非負整數/u);
  assert.match(badMax.output, /video_ref_audio_max 請填非負整數/u);
  const ext = build(t, (_p, e) => {
    moving(e)[0].video_inputs = { mode: 'reference', references: [{ file: 'refs/turn.heic', use: '轉身' }] };
  });
  assert.match(ext.output, /file 請用 PNG\/JPEG\/WebP 圖、MP4\/MOV\/WebM 影片或 MP3\/WAV\/M4A\/AAC\/FLAC\/OGG 聲音：refs\/turn\.heic/u);
  const both = build(t, (_p, e) => {
    moving(e)[0].video_inputs = { mode: 'reference', references: [{ asset: '外部圖', file: 'a.png', use: '臉' }] };
  });
  assert.match(both.output, /references 每項需填用途 use，並在資產 asset、素材檔 file 與本鏡 keyframe 之中只選一個/u);
});

test('合併段加掛參考影片：各自編號、清單標出影片編號、上限分開算', (t) => {
  const splash = { file: 'refs/splash.mp4', name: 'the splash clip', use: 'the timing of the splash', ignore: 'the street in the clip' };
  const result = build(t, (p, e) => {
    p.video_ref_mode = '參考圖';
    p.video_ref_syntax = '@Image{n}';
    p.video_ref_video_syntax = '@Video{n}';
    e.merges[0].references.push(splash);
  }, { example: 'en-action' });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  const merged = plan.tasks.find((x) => x.mergeId === 'G01');
  assert.match(merged.prompts.en, /@Video1 \(splash\.mp4, the splash clip\) for the timing of the splash only/u);
  assert.match(merged.prompts.en, /@Image3 /u);
  assert.equal(merged.inputs.at(-1).media, 'video');
  assert.match(result.out('EP01-storyboard.md'), /4\. refs\/splash\.mp4（@Video1）/u);
  const over = build(t, (p, e) => {
    p.video_ref_video_max = 0;
    e.merges[0].references.push(splash);
  }, { example: 'en-action' });
  assert.match(over.output, /整組參考影片 1 段超過 video_ref_video_max 0/u);
});

// ---------- 生成紀錄與提示詞版本 ----------
test('CSV 有生成紀錄的欄位與提示詞版本；版本跟著提示詞變，分鏡表也列出來', (t) => {
  const a = build(t);
  assert.equal(a.status, 0, a.output);
  const [head, ...rows] = parseCsv(a.out('EP01-shots.csv'));
  const tail = ['提示詞版本', '生成日期', '平台', '模型', 'seed', '生成參數', '生成用提示詞版本', '測試變體', '抽卡次數', '採用版本', '驗收結果', '失敗原因', '備註'];
  assert.deepEqual(head.slice(-tail.length), tail);
  const ver = head.indexOf('提示詞版本');
  for (const r of rows) assert.match(r[ver], /^[0-9a-f]{6}$/);
  assert.match(a.out('EP01-storyboard.md'), new RegExp(`提示詞版本：${rows[0][ver]}`));
  const assets = parseCsv(a.out('EP01-assets.csv'));
  assert.deepEqual(assets[0].slice(4), ['提示詞', '底圖', '格號', '提示詞版本', '生成日期', '平台', '模型', 'seed', '生成用提示詞版本', '定稿檔名', '備註']);
  // 同樣的輸入算出同樣的版本；只改第二鏡的動作，只有第二鏡的版本變
  const same = parseCsv(build(t).out('EP01-shots.csv')).slice(1).map((r) => r[ver]);
  assert.deepEqual(same, rows.map((r) => r[ver]));
  let changed;
  const b = build(t, (_p, e) => { const s = moving(e)[1]; changed = s.id; s.motion = '她慢慢抬起頭，看向門口'; });
  const after = parseCsv(b.out('EP01-shots.csv')).slice(1);
  after.forEach((r, i) => (r[0] === changed ? assert.notEqual(r[ver], rows[i][ver]) : assert.equal(r[ver], rows[i][ver], r[0])));
});

test('重跑時找出照舊提示詞生成的鏡頭；測試變體的列不算', (t) => {
  const first = build(t);
  assert.equal(first.status, 0, first.output);
  const file = path.join(first.dir, 'out', 'EP01-shots.csv');
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  const [head] = rows;
  const col = (name) => head.indexOf(name);
  const [r1, r2, r3] = rows.slice(1);
  r1[col('生成用提示詞版本')] = 'abcdef';
  r1[col('生成日期')] = '2026-12-04';
  r1[col('平台')] = 'LibTV';
  r2[col('生成用提示詞版本')] = r2[col('提示詞版本')];
  r3[col('生成用提示詞版本')] = '123456';
  r3[col('測試變體')] = 'B：運鏡改固定';
  fs.writeFileSync(file, toCsv(rows));
  const again = build(t, undefined, { dir: first.dir });
  assert.equal(again.status, 0, again.output);
  assert.match(again.output, new RegExp(`${r1[0]} 的「生成用提示詞版本」和這次的「提示詞版本」不同`));
  assert.doesNotMatch(again.output, new RegExp(`${r2[0]}[、 ].*生成用提示詞版本`));
  assert.doesNotMatch(again.output, new RegExp(`${r3[0]}[、 ].*生成用提示詞版本`));
  const kept = parseCsv(again.out('EP01-shots.csv'));
  assert.equal(kept[1][col('平台')], 'LibTV');
  assert.equal(kept[1][col('生成日期')], '2026-12-04');
  assert.equal(kept[3][col('測試變體')], 'B：運鏡改固定');
});

// ---------- 執行器的生成紀錄 ----------
function runnerSetup(t, tasks, shots) {
  const dir = scratch(t, 'storyboard-runner-log-');
  const planPath = path.join(dir, 'plan.json');
  fs.writeFileSync(planPath, JSON.stringify({ schemaVersion: 1, episode: 'EP01', models: { image_tool: 'Seedream 5.5', video_tool: 'Veo 3.1' }, shots, tasks }));
  const call = (...args) => spawnSync(process.execPath, [runner, planPath, ...args], { encoding: 'utf8' });
  const ok = (...args) => {
    const r = call(...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const write = (name, bytes) => { const f = path.join(dir, name); fs.writeFileSync(f, bytes); return f; };
  return { ok, call, write };
}

test('執行器記下送件與結束的時間，status 列出供應商與模型', (t) => {
  const { ok } = runnerSetup(t, [
    { id: 'frame-1', kind: 'image', inputs: [] },
    { id: 'video-1', kind: 'video_i2v', inputs: [{ taskId: 'frame-1', role: 'first_frame' }] },
  ], [{ id: 'EP01-001', firstFrame: 'frame-1', video: 'video-1' }]);
  const scope = ['--goal', 'frames', '--shots', 'EP01-001'];
  const { next } = ok('next', ...scope);
  assert.equal(next.id, 'frame-1');
  const started = ok('start', 'frame-1', next.signature, '--provider', 'LibTV', '--model', 'Seedream 5.5', ...scope);
  let row = ok('status', ...scope).tasks.find((x) => x.id === 'frame-1');
  assert.equal(row.provider, 'LibTV');
  assert.equal(row.model, 'Seedream 5.5');
  assert.ok(!Number.isNaN(Date.parse(row.startedAt)), 'startedAt 是時間');
  assert.equal(row.finishedAt, undefined);
  ok('failed', 'frame-1', '臉不像設定圖', '--attempt', started.attemptId, ...scope);
  row = ok('status', ...scope).tasks.find((x) => x.id === 'frame-1');
  assert.equal(row.reason, '臉不像設定圖');
  assert.ok(Date.parse(row.finishedAt) >= Date.parse(row.startedAt));
});

mediaTest('聲音素材照聲音驗收：不是聲音或 WAV 不完整都拒收', (t) => {
  const { call, write } = runnerSetup(t, [
    { id: 'voice', kind: 'external', media: 'audio', sourceFile: 'voice.wav', inputs: [] },
    { id: 'frame-1', kind: 'image', inputs: [] },
    { id: 'video-1', kind: 'video_t2v', inputs: [{ taskId: 'voice', role: 'reference', media: 'audio' }] },
  ], [{ id: 'EP01-001', firstFrame: 'frame-1', video: 'video-1' }]);
  const scope = ['--goal', 'clips', '--shots', 'EP01-001'];
  const png = fs.readFileSync(new URL('./fixtures/one-frame.png', import.meta.url));
  const notAudio = call('bind', 'voice', write('voice.png', png), ...scope);
  assert.notEqual(notAudio.status, 0);
  assert.match(notAudio.stderr, /預期本機 MP3\/WAV\/M4A\/AAC\/FLAC\/OGG 聲音/u);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + 16000, 4);
  header.write('WAVE', 8, 'latin1');
  const cut = call('bind', 'voice', write('cut.wav', header), ...scope);
  assert.notEqual(cut.status, 0);
  assert.match(cut.stderr, /WAV 容器不完整/u);
});

mediaTest('checkMedia 認得各種聲音容器的開頭，其他的不收', (t) => {
  const dir = scratch(t, 'storyboard-audio-');
  const write = (name, bytes) => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.from(bytes)); return f; };
  // 不呼叫 FFmpeg 就能判斷的部分：認不得的開頭一律拒收
  assert.throws(() => checkMedia(write('a.txt', [...Buffer.from('hello world!')]), 'audio'), /預期本機 MP3/u);
  assert.throws(() => checkMedia(write('b.wav', [...Buffer.from('RIFF'), 0xff, 0xff, 0, 0, ...Buffer.from('WAVE')]), 'audio'), /WAV 容器不完整/u);
  // 圖、影片沿用原本的判斷，舊的布林參數也照讀
  assert.throws(() => checkMedia(write('c.bin', [...Buffer.from('not an image')]), false), /PNG\/JPEG\/WebP/u);
  assert.throws(() => checkMedia(write('d.bin', [...Buffer.from('not a video!')]), 'video'), /MP4\/MOV\/WebM/u);
});
