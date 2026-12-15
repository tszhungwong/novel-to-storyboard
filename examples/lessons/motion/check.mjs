import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';

const {actionDirection} = await import(pathToFileURL(join(process.argv[2], 'action_direction.mjs')));
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const choices = JSON.parse(read('choices.json'));
const cast = Object.keys(choices.goals).map(char => ({char}));
const characters = new Map(cast.map(({char:id}) => [id,{c:{id,name:id}}]));
const beats = read('reader.txt').trim().split(/\r?\n\r?\n/);
let end = 0;
const shots = beats.map((part,i) => {
  const [,a,b,motion] = part.match(/^([\d.]+)–([\d.]+)s\r?\n(.+)$/u);
  assert.equal(+a,end);
  assert.ok(+b>+a);
  end = +b;
  return {id:'M'+(i+1),scene:'河道',cast,motion,duration:end-a};
});
assert.equal(end,choices.duration);
const styles = {鼓手:'右腕縮短槌程',少年:'急送，後來懸槳等肩',老人:'探肩送足'};
const rounds = [
  {from:'M1',to:'M1',lead:'鼓手',pattern:'扭頭折腕',result:'低鼓搶先'},
  {from:'M2',to:'M3',lead:'少年',pattern:'短送拍水，白布槳後到',result:'兩響分開，鼓手煞住'},
  {from:'M4',to:'M5',lead:'老人',pattern:'探肩領少年一起送槳',result:'先齊水，槌再起'}
];
const fail = (where,msg) => assert.fail(where+' '+msg);
const result = actionDirection({styles,rounds},shots,{characters,effects:new Map(),language:'zh',sceneId:s=>s.scene,err:fail,warn:fail});
assert.deepEqual(result.rounds.map(r=>[r.start,r.end]),[[0,3],[3,6.5],[6.5,10]]);
const at = id => choices.events.find(e=>e.id===id).at;
const rear = [0,1,2,3,4,5,6,7.25,8.25,9.25];
const front = [0,1,2,3.25,4.25,5.25,6.25,7.25,8.25,9.25];
const drum = [0,1,2,at('rush'),at('miss'),8.25,9.25];
assert.ok(at('rush')<rear[3]);
assert.ok(at('miss')>rear[3]+0.5 && at('miss')<front[3]+0.55);
assert.ok(at('hold')>drum[4] && at('hold')<rear[5]);
assert.equal(at('wait'),rear[6]+0.5);
assert.equal(at('join'),front[7]);
assert.equal(at('back'),front[7]+0.55);
assert.equal(drum[5]-at('join'),1);
assert.deepEqual(rear.filter(t=>front.includes(t)),[0,1,2,7.25,8.25,9.25]);
assert.deepEqual(drum.filter(t=>front.includes(t)&&rear.includes(t)),[0,1,2,8.25,9.25]);
console.log(JSON.stringify({rounds:result.rounds.map(({start,end,lead})=>({start,end,lead})),front,rear,drum}));
