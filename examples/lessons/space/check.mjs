import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';

const {landmarkDistance} = await import(pathToFileURL(join(process.argv[2], 'landmark_distance.mjs')));
const choices = JSON.parse(readFileSync(new URL('choices.json', import.meta.url), 'utf8'));
const at = id => choices.events.find(e=>e.id===id).at;
// 公分。門內緣 y=0，房內為正。僅估水平投影，方塊代表肩部投影最近邊。
function face(id,x,y,w,h) {
  return [[[x,y,0],[x+w,y,0],[x+w,y+h,0],[x,y+h,0]],null,id];
}
const model = {faces:[
  face('床腳右肩',0,108.5,10,8),face('前移右肩',0,48.5,10,8),
  face('近角',0,5,0.5,0.5),face('門板',-40,-4,80,4),
  face('轉角',-241,-25,1,1),face('門口',-40,-25,80,1)
]};
const gap = (a,b) => landmarkDistance(model,a,b).minimumXY;
const before = gap('床腳右肩','近角'), after = gap('前移右肩','近角');
assert.deepEqual([before,after,before-after],[103,43,60]);
assert.equal(gap('轉角','門口'),200);
assert.equal(at('paper')-choices.events.find(e=>e.id==='hide').until,2);
assert.equal(at('reach')-at('steps'),1);
assert.equal(at('drag')-at('reach'),3);
// 長邊 15，門厚 4，白摺痕起始離房內緣 1。正值向室內。
const thickness = 4, length = 15;
const positions = [0,1,1-3].map(d=>{
  const inside = (length-thickness)/2+d, outside = length-thickness-inside;
  return {inside,outside,crease:1+d};
});
assert.deepEqual(positions.map(p=>p.outside),[5.5,4.5,7.5]);
assert.ok(positions[2].crease<0 && positions[2].crease>-thickness);
assert.ok(positions[2].inside>0 && positions[2].inside<positions[1].inside-0.5);
console.log(JSON.stringify({unit:'cm',before,after,positions,note:'排演估值，平面間距不能證明伸手可及、摩擦或視線。'}));
