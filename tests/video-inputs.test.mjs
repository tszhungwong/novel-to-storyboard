import { examples as exampleRoot } from './fixtures/seed.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/', import.meta.url));
const builder = path.join(skill, 'scripts', 'build_storyboard.mjs');
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(exampleRoot, name), 'utf8'));

function build(t, edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-video-inputs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bible = fixture('bible.json');
  const episode = fixture('EP01.json');
  edit(bible, episode.shots);
  const plan = path.join(dir, 'plan.json');
  fs.writeFileSync(path.join(dir, 'bible.json'), JSON.stringify(bible));
  fs.writeFileSync(path.join(dir, 'EP01.json'), JSON.stringify(episode));
  const result = spawnSync(process.execPath, [builder, path.join(dir, 'bible.json'), path.join(dir, 'EP01.json'),
    '--production-plan', plan], { encoding: 'utf8' });
  return {
    ...result,
    output: result.stdout + result.stderr,
    plan: () => JSON.parse(fs.readFileSync(plan, 'utf8')),
    out: (name) => fs.readFileSync(path.join(dir, 'out', name), 'utf8'),
  };
}

test('單首幀覆寫專案首尾幀，影片只用列出的素材', (t) => {
  let shotId;
  const result = build(t, (bible, shots) => {
    bible.project.use_last_frame = true;
    bible.project.video_ref_syntax = '@圖片{n}';
    const s = shots.find((shot) => shot.render !== '靜幀' && shot.render !== '靜幀運鏡');
    shotId = s.id;
    s.end = '最後人物把右手穩穩停在櫃檯上';
    s.video_inputs = { mode: 'first_frame', first: { use: '鎖起點' },
      references: [{ asset: '外部制作圖', use: '鎖杯口形狀', ignore: '取景' }] };
  });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  const shot = plan.shots.find((s) => s.id === shotId);
  assert.equal(shot.tailFrame, null);
  assert.ok(!plan.tasks.some(t => t.id === shotId + ':tail'));
  const clip = plan.tasks.find((task) => task.id === shot.video);
  assert.deepEqual(clip.inputs.map((i) => i.role), ['first_frame', 'reference']);
  assert.deepEqual(clip.inputs[1].use, { zh: '鎖杯口形狀' });
  assert.match(clip.prompts.zh, /最後人物把右手穩穩停在櫃檯上/);
  const block = `素材引用（依輸入順序）\n1. 首幀（${shotId} 的首幀圖）控制鎖起點\n2. @圖片1（外部制作圖）只用於鎖杯口形狀，忽略取景`;
  assert.ok(clip.prompts.zh.startsWith(block + '\n\n'));
  assert.ok(result.out('EP01-storyboard.md').includes('```text\n' + clip.prompts.zh + '\n```'));
  assert.ok(result.out('EP01-shots.csv').replace(/\r\n/g, '\n').includes(block));
  assert.match(result.out('EP01-storyboard.md'), /影片輸入｜單首幀.*鎖杯口形狀/u);
  assert.match(result.out('EP01-shots.csv'), /"影片輸入模式","影片掛圖與用途"/u);
});

test('定稿首尾幀帶身分與用途，回用鏡只依賴先前影片', (t) => {
  let ids;
  const result = build(t, (bible, shots) => {
    bible.project.use_last_frame = false;
    const [a, b, c] = shots.filter((shot) => shot.render !== '靜幀' && shot.render !== '靜幀運鏡');
    ids = [a.id, b.id, c.id];
    a.video_inputs = { mode: 'first_last', first: { file: 'frames/first.png', use: '鎖起點' },
      last: { file: 'frames/tail.png', use: '固定停筆位置' },
      references: [{ asset: '連戲圖', use: '對齊背景' }] };
    b.video_inputs = { mode: 'reuse', from: a.id, use: '從手停住開始裁切' };
    c.video_inputs = { mode: 'reference', references: [{ asset: '外部攝影參考', use: '固定機位' }] };
  });
  assert.equal(result.status, 0, result.output);
  const plan = result.plan();
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  const [a, b, c] = ids.map((id) => byId.get(id + ':video'));
  assert.deepEqual(a.inputs.map((i) => [i.role, i.sourceFile]), [['first_frame', 'frames/first.png'], ['last_frame', 'frames/tail.png'], ['reference', undefined]]);
  assert.match(a.prompts.zh, /素材引用[^\n]*\n1\. 首幀（first\.png）控制鎖起點\n2\. 尾幀（tail\.png）控制固定停筆位置\n3\. 圖1（連戲圖）只用於對齊背景/);
  assert.equal(byId.get(a.inputs[0].taskId).kind, 'external');
  assert.equal(byId.get(a.inputs[1].taskId).kind, 'external');
  assert.equal(b.kind, 'still_post');
  assert.deepEqual(b.inputs.map((i) => [i.role, i.taskId]), [['source', a.id]]);
  assert.deepEqual(b.prompts, {});
  assert.equal(c.kind, 'video_t2v');
  assert.deepEqual(c.inputs.map((i) => i.role), ['reference']);
  assert.match(c.prompts.zh, /素材引用[^\n]*\n1\. 圖1（外部攝影參考）只用於固定機位/);
});

test('影片輸入用途缺漏或模式與素材不符時拒絕匯出製作清單', (t) => {
  const result = build(t, (_bible, shots) => {
    shots[0].video_inputs = { mode: 'first_frame', first: { use: '' }, last: { use: '多出的尾幀' },
      references: [{ asset: '圖 A', use: '左側' }, { asset: '圖 A', use: '右側' }] };
  });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /video_inputs.first/);
  assert.match(result.output, /video_inputs.last/);
  assert.match(result.output, /video_inputs.references 不可重複/);
});

test('模式、已定稿圖檔、參考圖及回用來源均需符合輸入規則', (t) => {
  const result = build(t, (_bible, shots) => {
    const [still, a, b, c, d, e, f, g] = shots;
    still.video_inputs = { mode: 'still', first: { use: '靜幀', file: 24 },
      model: '影片模型', references: [{ asset: '圖 A', use: '光線' }] };
    a.video_inputs = { mode: 'reference', references: [] };
    b.video_inputs = { mode: 'reference', references: [null] };
    c.video_inputs = { mode: 'reuse', from: g.id, use: '取全段' };
    d.video_inputs = { mode: 'unknown' };
    e.video_inputs = { mode: 'first_last', first: { use: '起點' }, last: { use: '終點' } };
    delete e.end;
    f.link = '接續';
    f.video_inputs = { mode: 'first_frame', first: { file: 'frames/alternate.png', use: '起點' } };
  });
  assert.notEqual(result.status, 0);
  for (const message of [/mode 請填/, /file 請填/, /references 每項需填/, /reference 模式至少/, /後製鏡的素材用途/,
    /reuse 模式需填/, /首尾幀模式需要/, /接續鏡的首幀/, /model 只填/]) assert.match(result.output, message);
});
