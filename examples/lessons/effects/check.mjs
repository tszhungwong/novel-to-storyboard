// Rehearsal cues in seconds, story years in light-travel intervals.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const {distanceLy,period,cues,end}=JSON.parse(read('score.json'));
const reader=read('reader.txt').trim().split(/\r?\n\r?\n/);
const choices=JSON.parse(read('choices.json'));
const beat=id=>choices.events.find(e=>e.id===id).at;
assert.equal(end,choices.duration);
assert.equal(cues.length,4);
assert.equal(reader.length,cues.length);
assert.equal(distanceLy,10);
// Anchor the timing independently of score.json and the reader's prose.
assert.deepEqual(cues.map(c=>[c.receive,c.send]),[[null,4.5],[6.5,9],[13.5,17.5],[23.5,29]]);
for (const [i,c] of cues.entries()) {
  const stop=cues[i+1]?.start??end;
  assert.ok(reader[i].startsWith(c.start+'–'+stop+'s'));
  assert.ok(reader[i].includes(String(c.year)));
  assert.ok(reader[i].includes('「'+c.notes.slice(-1)+'」'));
  assert.equal(c.notes.length,2*i+1);
  assert.ok(c.send+c.notes.length*period<=stop);
  if(i===0){assert.equal(c.receive,null);assert.equal(c.send,beat('first'));continue;}
  const prev=cues[i-1];
  assert.equal(c.year-prev.year,2*distanceLy);
  assert.equal(c.receive,c.start+0.5);
  const incoming=c.notes.slice(0,-1);
  assert.equal(incoming.slice(0,-1),prev.notes);
  assert.ok(reader[i].includes([...incoming].join('、')));
  assert.ok(c.receive+incoming.length*period<=c.send);
}
const final=cues[3];
assert.equal(final.receive+5*period,beat('six'));
assert.equal(final.send,beat('repeat'));
assert.equal(final.send+5*period,beat('raised'));
assert.ok(beat('raised')<beat('pass') && beat('pass')<beat('join'));
assert.equal(final.send+6*period,beat('join'));
assert.equal(end-beat('join'),2.5);
