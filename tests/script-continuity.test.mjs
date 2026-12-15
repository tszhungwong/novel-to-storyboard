import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reviewCommand, productionReview } from '../plugin/shared/scripts/review_stages.mjs';

const check = fileURLToPath(new URL('../plugin/shared/scripts/check_script.mjs', import.meta.url));
const guide = `## 規格
兩集短劇
## 故事核心
一句話劇情：父親回家。主題：信任。結局：拿回鑰匙。
## 分幕
| 幕 | 結尾的轉折 |
|---|---|
| 一 | 開門 |
| 二 | 交還 |
## 角色速查
| 角色 | 說話方式 |
|---|---|
| 姊姊 | 直說 |
## 劇本格式
△ 動作
## 敘事接續
`;
const table = `| 場號 | 時序 | 追蹤項 | 進場 | 離場 | 原文 |
|---|---|---|---|---|---|
| 2-1 | 放映 | 觀眾：來源 | 未明 | 弟弟 | 弟弟交出鑰匙 |
| 1-1 | 20 | 鑰匙 | 姊姊 | 門上 | 姊姊把鑰匙插進後門 |
| 2-1 | 10 | 鑰匙 | 弟弟 | 姊姊 | 弟弟交出鑰匙 |
| 1-1 | 放映 | 觀眾：來源 | 尚未出現 | 未明 | 姊姊把鑰匙插進後門 |
| 2-2 | 30 | 鑰匙 | 門上 | 父親 | 父親拔下鑰匙 |
| 2-2 | 30 | 父親以為的來源 | 鄰居 | 鄰居 | 父親向鄰居道謝 |`;

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-memory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '00_script-guide.md');
  const acts = ['1-1 夜．內．後門\n△ 姊姊把鑰匙插進後門。',
    '2-1 日．回憶．街口\n△ 弟弟交出鑰匙。\n2-2 夜．內．後門\n△ 父親拔下鑰匙。父親向鄰居道謝。'];
  acts.forEach((body, index) => {
    const n = index + 1;
    fs.writeFileSync(path.join(dir, `0${n}_act.md`), `| 集 | 鉤子 | 核心事件 | 卡點 |\n|---|---|---|---|\n| ${n} | 門 | 交接 | 門響 |\n## 第 ${n} 集｜鑰匙\n${body}\n【卡點】門響。\n`);
  });
  function run(rows) {
    fs.writeFileSync(file, guide + rows);
    const result = spawnSync(process.execPath, [check, dir], { encoding: 'utf8' });
    return { code: result.status, out: result.stdout + result.stderr };
  }
  return { dir, file, run };
}

test('回憶按故事時間，觀眾按放映順序，角色誤信不覆蓋事實；修訂能定位前後場', t => {
  const { run } = project(t);
  const ok = run(table);
  assert.equal(ok.code, 0, ok.out);
  const broken = run(table.replace('門上 | 父親', '弟弟 | 父親').replace('未明 | 弟弟', '已知 | 弟弟'));
  assert.equal(broken.code, 1, broken.out);
  assert.match(broken.out, /「鑰匙」第 1-1 場 → 第 2-2 場.*門上.*弟弟/);
  assert.match(broken.out, /「觀眾：來源」第 1-1 場 → 第 2-1 場.*未明.*已知/);
});

test('接續表不默認通過缺欄、錯場、過期原文、重複及錯置的時間', t => {
  const { run } = project(t);
  for (const [rows, expected] of [
    [table.replace('追蹤項', '時序'), /欄名/],
    [table.replace('父親拔下鑰匙', ''), /缺少必要內容/],
    [table.replace('2-2', '3-1'), /第 3-1 場.*找不到唯一/],
    [table.replace('父親拔下鑰匙', '弟弟交出鑰匙'), /第 2-2 場.*找不到原文/],
    [table.replace('20 | 鑰匙', '10 | 鑰匙'), /時序重複/],
    [table.replace('放映', '10'), /正整數/],
    [table.replace('20 | 鑰匙', '0 | 鑰匙'), /正整數/],
  ]) {
    const bad = run(rows);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, expected);
  }
});

test('純劇本專案不需設定或製作清單；接續改版要重審劇本，不能製作媒體', t => {
  const { dir, file, run } = project(t);
  const story = path.join(dir, 'story.md');
  fs.writeFileSync(story, '姊姊不告訴父親鑰匙來自誰。');
  const call = (action, ...args) => reviewCommand(file, action, args).current;
  call('init', 'story', 'script');
  const first = call('submit', 'story', 'story=' + story);
  assert.equal(call('approve', 'story', first.version, '故事通過', 'story').stage, 'script');
  const result = run(table);
  assert.equal(result.code, 0, result.out);
  const script = call('submit', 'script', 'guide=' + file, 'a=' + path.join(dir, '01_act.md'), 'b=' + path.join(dir, '02_act.md'));
  assert.equal(call('approve', 'script', script.version, '兩幕及說明通過', 'guide', 'a', 'b').state, 'complete');
  assert.equal(productionReview(file).allowed('sample'), false);
  fs.appendFileSync(file, '\n## 待確認\n來源提前揭曉？');
  const changed = call('status');
  assert.equal(changed.stage, 'script');
  assert.deepEqual(changed.stale, ['guide']);
});
