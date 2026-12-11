import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { productionPreflight } from '../skills/novel-to-storyboard/scripts/production_preflight.mjs';

const skill = fileURLToPath(new URL('../skills/novel-to-storyboard/', import.meta.url));
const cli = path.join(skill, 'scripts/production_preflight.mjs');
const base = { title: '夜班巴士', image_tool: 'FLUX.1 dev', video_tool: 'Veo 3.1' };
const busPlan = '# 夜班巴士｜影片導演方案\n整集從司機的後視鏡看末班乘客，車門聲標出她決定留下的瞬間。';

function workspace(t, structured = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-preflight-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bibleFile = path.join(dir, structured ? 'shared/bible.json' : 'bible.json');
  const epFile = id => path.join(dir, structured ? 'episodes/' + id + '/source' : '', id + '.json');
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  };
  const run = (program, ...args) => {
    const result = spawnSync(process.execPath, [program, ...args], { cwd: dir, encoding: 'utf8' });
    assert.ifError(result.error);
    return { status: result.status, text: result.stdout + result.stderr };
  };
  write(bibleFile, { project: base });
  return { dir, bibleFile, epFile, write, run, preflight: (...args) => run(cli, bibleFile, ...args) };
}

test('模型先行檢查只追問有效設定中缺少的模型，支援尚無分鏡的集數', t => {
  const p = workspace(t, true);
  p.write(p.bibleFile, { project: { ...base, video_tool: '待確認' } });
  const missing = p.preflight();
  assert.equal(missing.status, 1);
  assert.match(missing.text, /project\.video_tool/u);
  assert.doesNotMatch(missing.text, /project\.image_tool|導演闡述/u);

  p.write(p.bibleFile, { project: base });
  assert.equal(p.preflight().status, 0);
  const first = p.preflight('--models-only', 'EP01');
  assert.equal(first.status, 0, first.text);
  assert.equal(fs.existsSync(p.epFile('EP01')), false);
  p.write(p.epFile('EP02'), { episode: 'EP02', tool_profile: { video_tool: 'Kling 3.0' } });
  const second = p.preflight('EP01', 'EP02', '--models-only');
  assert.equal(second.status, 1);
  assert.match(second.text, /\[EP01\].*FLUX\.1 dev/u);
  assert.match(second.text, /\[EP02\].*tool_profile\.image_tool/u);
  assert.doesNotMatch(second.text, /tool_profile\.video_tool/u);
  const custom = path.join(p.dir, '採用分鏡.json');
  p.write(custom, { episode: 'EP02', tool_profile: { image_tool: 'FLUX.1 dev', video_tool: 'Kling 3.0' } });
  const named = p.preflight('--models-only', custom);
  assert.equal(named.status, 0, named.text);
  assert.match(named.text, /EP02.*Kling 3\.0/u);
  p.write(custom, { tool_profile: base });
  assert.match(p.preflight('--models-only', custom).text, /標明 episode/u);
  p.write(p.epFile('EP02'), { episode: 'EP01' });
  assert.match(p.preflight('--models-only', 'EP02').text, /集數不符，文件標為 EP01，本次為 EP02/u);
  assert.notEqual(p.preflight('--models-only', path.join(p.dir, 'missing.json')).status, 0);
  for (const value of [null, {}, '  ', 'N/A', '[image]', 'ComfyUI', 'Flow', '即夢', '可靈', '豆包畫布', '豆包画布',
    'Doubao Canvas', 'LibTV AI 畫布', 'image-model', '3.1', 'TODO', '…']) {
    const { errors } = productionPreflight({ bibleFile: p.bibleFile, bible: { project: { ...base, image_tool: value } } });
    assert.equal(errors.length, 1, JSON.stringify(value));
    assert.match(errors[0], /project\.image_tool/u);
  }
  const choice = { ...base, image_tool: '豆包畫布 Seedream 5.5' };
  assert.deepEqual(productionPreflight({ bibleFile: p.bibleFile, bible: { project: choice } }).errors, []);
});

test('拆鏡前逐集讀分集稿件，沿用平面／分集目錄、共用手冊和工作台選段', t => {
  for (const structured of [false, true]) {
    const p = workspace(t, structured);
    const shared = path.dirname(p.bibleFile);
    const guide = path.join(p.dir, '劇本說明.md');
    const treatment = path.join(p.dir, '拍法.md');
    p.write(guide, '# 夜班巴士｜劇本說明\n## 人物\n末班乘客。\n## 影片導演方案\n全片以後視鏡建立乘客視點，雨刷聲在車門關閉時中斷。');
    p.write(p.bibleFile, { project: { ...base, director_plan: { file: path.relative(shared, guide), heading: '## 影片導演方案' } } });
    p.write(treatment, '# 全季拍法\n## 第 1 集\n乘客坐下才看見司機緊握失物。\n## 第 2 集\n先看水痕露出車票，再聽到乘客按鈴。');
    for (const id of ['EP01', 'EP02']) {
      const folder = path.dirname(p.epFile(id));
      p.write(path.join(folder, id + '-workbench.json'), { documents: { treatment: path.relative(folder, treatment) } });
      const filename = structured ? id + '-performance.md' : path.join('表演稿', id + '-表演稿.md');
      p.write(path.join(folder, filename), '# ' + id + ' 表演稿\n她捏住車票後才拉住停車繩，視線仍留在後視鏡裡。');
    }
    const result = p.preflight('EP01', 'EP02');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /劇本說明\.md ## 影片導演方案/u);
    assert.match(result.text, /\[EP02\]/u);
    assert.equal(fs.existsSync(p.epFile('EP02')), false);

    p.write(treatment, '# 全季拍法\n## 第 1 集\n司機聽見車門聲。\n## 第 2 集\nTODO');
    const emptySecond = p.preflight('EP01', 'EP02');
    assert.equal(emptySecond.status, 1);
    assert.match(emptySecond.text, /\[EP02\] 導演闡述：缺少可閱讀的正文/u);
    assert.match(emptySecond.text, /\[EP01\] 圖片模型/u);
  }
});

test('拒絕錯集、更名但寫錯集、錯選上層、失效的明確路徑和空殼文件', t => {
  const p = workspace(t);
  const at = name => path.join(p.dir, name);
  p.write(at('director-plan.md'), busPlan);
  p.write(at('EP01-performance.md'), '# EP01 表演稿\n她先收緊握票的指尖，再看向司機。');
  p.write(at('EP01-director-treatment.md'), '# EP01 導演闡述\n末班乘客的視線停在後視鏡。');
  const manifest = entry => p.write(at('EP01-workbench.json'), { documents: { treatment: entry } });
  const status = pattern => {
    const result = p.preflight('EP01');
    assert.equal(result.status, 1, result.text);
    assert.match(result.text, pattern);
  };
  p.write(at('EP02-notes.md'), '# EP01 導演闡述\n要先看見車票。');
  manifest('EP02-notes.md');
  status(/集數不符/u);
  p.write(at('采用版.md'), '# EP02 導演闡述\n要先看見車票。');
  manifest('采用版.md');
  status(/EP01.*EP02/u);
  p.write(at('定版.txt'), '第二集 導演闡述\n要先看見車票。');
  manifest('定版.txt');
  status(/EP01.*第2集/u);
  p.write(at('定版.txt'), '第一集 導演闡述');
  status(/可閱讀的正文/u);
  p.write(at('採用版.md'), '# 兩集\n## EP02\n### 第二場的燈光\n燈掃過票根才讓觀眾看到日期。');
  manifest({ file: '採用版.md', heading: '### 第二場的燈光' });
  status(/集數不符/u);
  manifest({ file: '採用版.md', heading: '### 不存在' });
  status(/找不到文件標題/u);
  manifest('missing.md');
  status(/找不到.*missing\.md/u);
  for (const body of [' \n', '# EP01\n## 核心命題\n……', '# EP01\n<!-- 只留備忘 -->\n原稿：EP01-script.md\n節奏：待補']) {
    p.write(at('空稿.md'), body);
    manifest('空稿.md');
    status(/可閱讀的正文/u);
  }
  p.write(at('空稿.md'), Buffer.from([0xff, 0xfe, 0x41, 0x00]));
  status(/UTF-8|utf-8/iu);
  manifest('EP01-performance.md');
  status(/用途與本項不符|同一份內容/u);
  manifest('EP01-director-treatment.md');
  p.write(at('director-plan.md'), '# 全片導演規則\n每場都要先定視點，重要物件拍特寫。');
  status(/原稿依據/u);
  p.write(p.bibleFile, { project: { ...base, director_plan: '' } });
  status(/影片導演方案/u);
});

test('同一份手冊可分別引用各集的獨立稿件段落，同一段不能代替三份稿件', t => {
  const p = workspace(t);
  const guide = '拍攝手冊.md';
  p.write(path.join(p.dir, guide), '# 夜班巴士\n## 本劇拍法\n以車窗倒影保持乘客視點。\n## EP01\n' +
    '### 導演闡述\n乘客看到倒影時才發現車外還有人。\n### 表演稿\n她收回按鈴的指尖，望向窗外。\n' +
    '## EP02\n### 導演闡述\n從後視鏡望向空站牌，等到雨聲弱下來才看見鞋尖。\n### 表演稿\n司機握緊方向盤，遲一拍才踏下剎車。');
  p.write(p.bibleFile, { project: { ...base, director_plan: { file: guide, heading: '## 本劇拍法' } } });
  const documents = {
    treatment: { file: guide, heading: '### 導演闡述' }, performance: { file: guide, heading: '### 表演稿' },
  };
  const manifest = path.join(p.dir, 'EP01-workbench.json');
  const second = path.join(p.dir, 'EP02-workbench.json');
  p.write(manifest, { documents });
  p.write(second, { documents });
  const valid = p.preflight('EP01', 'EP02');
  assert.equal(valid.status, 0, valid.text);
  // A generic heading has no role-specific title to detect. It still cannot satisfy both roles.
  p.write(manifest, { documents: { treatment: { file: guide, heading: '## EP01' }, performance: { file: guide, heading: '## EP01' } } });
  const invalid = p.preflight('EP01');
  assert.equal(invalid.status, 1);
  assert.match(invalid.text, /同一份內容/u);
  p.write(path.join(p.dir, '表演採用版.md'), '# 最後一拍\n她把車票放回口袋，坐回靠窗的位置。');
  for (const file of [manifest, second]) p.write(file, { documents: { ...documents, performance: '表演採用版.md' } });
  const shared = p.preflight('EP01', 'EP02');
  assert.equal(shared.status, 1);
  assert.match(shared.text, /EP02.*表演稿與 EP01 使用同一段/u);
});
