import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {examples,readJson} from './fixtures/seed.mjs';
import {storyChoices} from '../plugin/skills/novel-to-storyboard/scripts/story_choices.mjs';
import {reviewCommand} from '../plugin/skills/novel-to-storyboard/scripts/review_stages.mjs';
import {creativeReview} from '../plugin/skills/novel-to-storyboard/scripts/director_supervision.mjs';

const source='看見信封。陳嶼：你還沒拆？';
const actor='陳嶼',shot='EP01-005';
const raw=readJson(path.join(examples,'EP01.json'));
raw.director_supervision={version:'1',blueprint:{theme:'信任',priority:'反應'},beats:[{shot,focus:'信封',purpose:'轉移視線',emotion:4}]};
raw.story_link={story:'story.md',choices:'choices.json'};
raw.film_review=[{id:'f1',story_id:'say',shot,track:'dialogue',cue:'試探',purpose:'讓她回話'}];
const data={duration:raw.shots.reduce((n,s)=>n+s.duration,0),goals:{陳嶼:'確認信還在',林晚:'收好信'},
  events:[{id:'see',actor,at:11.5,until:11.75,anchor:'看見信封'},
    {id:'say',actor,at:11.5,until:12.75,anchor:'陳嶼：你還沒拆？',line:'你還沒拆？',emotion:'試探',position:'桌邊',state:'收手',turn:true}],
  decisions:[{cue:'see',act:'say',alternative:'等她開口',reason:'看見信封未拆',intent:'讓她先說',newGoal:'探口風'}]};

test('拒絕沒有新目標的轉向、佔位字與錯誤說話者',()=>{
  for(const patch of [{newGoal:'確認信還在'},{newGoal:undefined},{intent:'待定'},{alternative:'TODO'}])
    assert.throws(()=>storyChoices({...data,decisions:[{...data.decisions[0],...patch}]},source),/轉向|目的|替代/);
  const other=JSON.parse(JSON.stringify(data).replace('陳嶼：','林晚：'));
  assert.throws(()=>storyChoices(other,source.replace('陳嶼：','林晚：')),/說話者/);
});

test('六種狀態分別有依據，保留不等於驗證',()=>{
  const d={notes:[],beats:[{shot,levels:[null,null,null,null],focus:'信'}],paper:[],
    reviews:[{shot,status:'accepted',proof:'保持未知'},{shot,status:'open'}]};
  const rows=['verified','conflict','review','na'].map(status=>({shot,status,problems:[],level:2,proof:'讀稿'}));
  assert.deepEqual(creativeReview(d,{rows}).map(r=>r.state),['verified','conflict','pending','kept','risk','unrated']);
});

test('人物對時、字幕和工作台同源，錯誤不覆寫，交付時重核原稿',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'story-link-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=f=>path.join(dir,f);
  for(const f of ['bible.json','director-plan.md','EP01-director-treatment.md','EP01-performance.md'])
    fs.copyFileSync(path.join(examples,f),file(f));
  const script=fileURLToPath(new URL('../plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs',import.meta.url));
  fs.writeFileSync(file('story.md'),source);
  fs.writeFileSync(file('choices.json'),'\uFEFF'+JSON.stringify(data));
  const run=(doc=raw,partial=false)=>{
    fs.writeFileSync(file('EP01.json'),JSON.stringify(doc));
    return spawnSync(process.execPath,[script,'bible.json','EP01.json',...partial?['--partial']:['--workbench','--production-plan','plan.json']],{cwd:dir,encoding:'utf8'});
  };
  const r=run();
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/未知欄位.*story_link/);
  const plan=readJson(file('plan.json')),ds=plan.directorSupervision;
  assert.equal(ds.people[0].outcome,'探口風');
  assert.ok(ds.quality.length);
  assert.equal(plan.filmReview.rows[0].at,.5);
  assert.deepEqual(plan.shots[4].subtitles,[{start:.5,end:1.75,text:'你還沒拆？'}]);
  const out=f=>fs.readFileSync(file('out/EP01'+f),'utf8');
  assert.match(out('.srt'),/00:00:11,500 --> 00:00:12,750/);
  const rendered=JSON.parse(out('-workbench.html').split('id="data">')[1].split('</script>')[0]);
  assert.deepEqual(rendered.directorSupervision.people,ds.people);
  assert.deepEqual(rendered.directorSupervision.quality,ds.quality);
  for(const patch of [{at:.1},{subject:'林晚'},{story_id:'bad'}]){
    const bad=run({...raw,film_review:[{...raw.film_review[0],...patch}]});
    assert.equal(bad.status,1);
    assert.match(bad.stdout+bad.stderr,/story_link/);
    assert.deepEqual(readJson(file('plan.json')),plan);
  }
  const draft=run(raw,true);
  assert.equal(draft.status,0,draft.stdout+draft.stderr);
  assert.match(draft.stdout+draft.stderr,/局部時鐘/);
  const call=(a,...args)=>reviewCommand(file('plan.json'),a,args);
  call('init','board');
  const files=['board='+file('plan.json'),'choices='+file('choices.json'),'story='+file('story.md')];
  assert.throws(()=>call('submit','board',...files.slice(0,2)),/故事或選擇/);
  assert.equal(call('submit','board',...files).current.state,'pending');
  fs.appendFileSync(file('story.md'),'她回頭。');
  assert.throws(()=>call('submit','board',...files),/故事或選擇/);
  assert.equal(call('status').current.state,'changed');
});
