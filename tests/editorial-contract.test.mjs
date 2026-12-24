import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stages } from '../plugin/shared/scripts/review_stages.mjs';
import { directorMarkdown } from '../plugin/shared/scripts/director_supervision.mjs';

const root = new URL('../', import.meta.url);
const skills = 'plugin/skills/';
const shared = 'plugin/shared/';
const read = name => fs.readFileSync(new URL(name, root), 'utf8').replace(/\r\n/g, '\n');
const panel = read(shared + 'scripts/workbench/workbench.js');
const entries = fs.readdirSync(new URL(skills, root), {withFileTypes:true}).filter(e => e.isDirectory()).map(e => e.name);
const docs = {};
for (const dir of [skills + 'novel-to-storyboard/references/', skills + 'direct-scenes/references/', skills + 'develop-story/references/', ...['workflow', 'directing', 'production', 'review', 'specifications'].map(d => shared + d + '/')]) {
  for (const file of fs.readdirSync(new URL(dir, root)).filter(f => f.endsWith('.md'))) {
    assert.ok(!Object.hasOwn(docs, file), '重複規格：' + file);
    docs[file] = read(dir + file);
  }
}
const owners = re => Object.keys(docs).filter(k => re.test(docs[k]));

test('倉庫與安裝版入門、停點、操作和驗證限制一致，工作台只顯示對應階段', () => {
  const version = JSON.parse(read('plugin/.codex-plugin/plugin.json')).version;
  const [a, b] = ['README.md', 'plugin/README.md'].map(f => {
    const text = read(f);
    assert.ok(text.includes('**v' + version + '**'));
    assert.doesNotMatch(text, /第.位審查角色/);
    const section = text.slice(text.indexOf('## 第一次用'), text.indexOf('### 需要自己查進度'));
    assert.ok(section.includes('知情自查') && section.includes('逐鏡表'));
    return section.replaceAll('](plugin/', '](');
  });
  assert.equal(a, b);
  const approvals = [...docs['user-review.md'].matchAll(/^\| ([1-7]) (\S+) (\w+) \|/gm)];
  assert.deepEqual(approvals.map(m => m[3]), stages);
  const labels = { story:'故事', script:'剧本', assets:'资产', direction:'导演', board:'分镜与送件', trial:'试制', final:'终审' };
  for (const [,n,label,key] of approvals) {
    assert.ok(a.includes('| ' + n + ' ' + label + ' |'), key);
    assert.ok(panel.includes(key + ": '" + labels[key] + "'"), key);
  }
});

test('獨立入口保留必要限制，闡述、分審與命令各有唯一規格', () => {
  for (const name of entries) {
    const s = read(skills + name + '/SKILL.md').replace(/^---\n[\s\S]*?\n---\n/, '');
    for (const target of ['user-review.md','intake.md','film-workflow.md']) assert.ok(s.includes('../../shared/workflow/' + target + ')'), name + target);
    assert.match(s,/全自動.*批准.*文字.*不啟動媒體/);
  }
  assert.deepEqual(owners(/^## 八項決定$|^\| 八項決定 \|/m), ['director-treatment.md']);
  assert.equal(docs['director-treatment.md'].split('## 存檔')[0].split('\n').filter(l => l.startsWith('| '+String.fromCharCode(96))).length, 8);
  assert.deepEqual(owners(/^## 專業審查分工$/m), ['paper-edit.md']);
  const paper = docs['paper-edit.md'];
  assert.ok(paper.indexOf('review-audience.md') < paper.indexOf('## 專業審查分工'));
  for (const role of ['audience','acting','action','camera','art','editing','sound']) {
    assert.ok(paper.includes('(review-' + role + '.md)'), role);
  }
  assert.deepEqual(owners(/export_director_review\.mjs .*--view/), ['paper-edit.md']);
  assert.deepEqual([...paper.matchAll(/--view (\w+)/g)].map(m => m[1]), ['audience','picture','sound','continuous','feasibility']);
  assert.deepEqual(owners(/export_director_review\.mjs .*--compare/), ['director-supervision.md']);
});

test('文字和工作台不得把未註明方式的回饋或知情自查標為盲讀', () => {
  for (const audience of ['曾讀過劇本','知情自查','獨立初讀']) {
    const d = {version:'1', audience, blueprint:[],arcs:[],beats:[],choices:[],reviews:[],notes:[]};
    for (const lang of ['zh','en']) {
      const text = directorMarkdown(d,lang);
      assert.ok(text.includes(audience));
      assert.doesNotMatch(text,/觀眾盲讀|Blind read/);
    }
  }
  assert.match(panel,/观众视角反馈/);
  assert.doesNotMatch(panel,/观众盲读反馈/);
});

test('一個故事可直達成套文字稿，分段送審和媒體權限仍分開',()=>{
  const rules=docs['user-review.md'], flow=docs['film-workflow.md'];
  assert.deepEqual(owners(/^## 一次完成文字稿$/m),['user-review.md']);
  for(const k of ['一次完成文字稿','分段送審','不代簽','不寫入畫布','費用']) assert.ok(rules.includes(k),k);
  assert.match(flow,/一次完成文字稿.*故事.*劇本.*表演.*分鏡.*提示詞/);
  assert.match(docs['intake.md'],/文字規劃.*暫選.*get_model/);
  for (const name of entries){
    const skill=read(skills+name+'/SKILL.md');
    assert.ok(skill.includes('user-review.md#一次完成文字稿'),name);
    assert.doesNotMatch(skill,/全自動也依.*逐站等本版批准/);
  }
  for(const file of ['README.md','plugin/README.md']){
    assert.ok(read(file).includes('一次完成文字稿'));
    assert.doesNotMatch(read(file),/全自動也要等你回覆/);
  }
  assert.match(read(shared+'workflow/revision.md'),/受影響.*合併段.*未變/);
});

test('原稿交接保留小說直拆、採用劇本及三份前置稿的不同查法', () => {
  const board = read(skills + 'novel-to-storyboard/SKILL.md');
  const performance = read(skills + 'direct-scenes/references/performance.md');
  const flow = docs['film-workflow.md'];
  assert.match(flow, /一句話與大綱.*小說.*指定章段.*採用劇本/);
  assert.match(board, /小說直拆[\s\S]*導演方案[\s\S]*當集導演闡述[\s\S]*當集表演稿[\s\S]*production_preflight\.mjs/);
  assert.ok(board.includes('direct-scenes/references/performance.md#5-驗收'));
  assert.match(performance, /check_performance\.mjs.*<劇本檔>.*<表演稿檔>/);
  assert.match(performance, /小說直拆且沒有劇本檔.*逐拍人工核對.*不改走小說路線/);
});

test('分鏡與返修引用同一套合併條件，試排及離線綁定各有唯一規格', () => {
  assert.deepEqual(owners(/^### merges$/m), ['fields-shots.md']);
  assert.deepEqual(owners(/^### 合併生成前的工具核對$/m), ['tool-capabilities.md']);
  assert.deepEqual(owners(/^### 在 LibTV 綁定參考圖$/m), ['prompt-writing.md']);
  for (const file of [skills + 'novel-to-storyboard/SKILL.md', shared + 'workflow/revision.md']) {
    assert.ok(read(file).includes('fields-shots.md#merges'), file);
  }
  assert.ok(docs['fields-shots.md'].includes('tool-capabilities.md#合併生成前的工具核對'));
  assert.match(docs['tool-capabilities.md'], /multi_shot_reference.*false.*未填.*"plan".*不可綁定或投入製作/);
  assert.match(read(shared + 'workflow/revision.md'), /build_storyboard\.mjs.*--check-only/);
});
