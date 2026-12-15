// Read the published source fresh so each mutation remains isolated.
import {examples,readJson} from './seed.mjs';
import path from 'node:path';
import fs from 'node:fs';
export function pawn() {
  return readJson(path.join(examples,'pawnshop/script/choices.json'));
}
export function banquet() {
  const folder=path.join(examples,'live-action');
  const source=fs.readFileSync(path.join(folder,'story.md'),'utf8');
  const shots=readJson(path.join(folder,'EP01.json')).shots;
  const at=n=>shots.slice(0,n-1).reduce((t,s)=>t+s.duration,0);
  const actor='許曼',target='沈知意',goal='讓來客離開';
  const doc={duration:at(11),goals:{[actor]:goal,[target]:'留在廳內',周經理:'迎接來客'},
    events:[
      {id:'stay',actor:target,at:at(3),until:at(4),anchor:'沈知意沒說話。她身後兩扇門都開著。',seenBy:[actor],changes:[{key:'來客位置',to:'仍在門內'}]},
      {id:'wait',actor,at:at(3),until:at(4),anchor:'許曼等了一會兒'},
      {id:'splash',actor,at:at(4),until:at(5),anchor:'半杯香檳全潑在她的前襟上',requires:{來客位置:'仍在門內'},changes:[{key:'前襟',to:'沾酒'}],seenBy:[target]},
      {id:'look',actor:target,at:at(6),until:at(7),anchor:'沈知意低頭看了一眼，又抬起頭。',seenBy:[actor]},
      {id:'arrive',actor:'周經理',at:at(7),until:at(8),anchor:'周經理從廳裡快步走過來',seenBy:[actor],changes:[{key:'經理',to:'走近'}]},
      {id:'order',actor,at:at(7),until:at(8),anchor:'經理，把她趕出去。',line:'經理，把她趕出去。',seenBy:['周經理',target]},
      {id:'bow',actor:'周經理',at:at(8),until:at(9),anchor:'在沈知意面前停下，彎腰',seenBy:[actor,target],changes:[{key:'經理',from:'走近',to:'向來客致意'}]},
      {id:'cup',actor,at:at(10),until:at(11),anchor:'許曼手上的空杯子停在半空'}
    ],decisions:[
      {cue:'stay',act:'splash',during:['wait'],alternative:'讓開通道',reason:'話已說完，她仍不走',motive:{goal,basis:[{event:'stay',key:'來客位置'}],cost:'讓所有賓客看見羞辱',expect:'逼來客離開',result:'look'}},
      {cue:'arrive',act:'order',alternative:'自己繼續攔住她',reason:'對視後仍逼不走她',intent:'叫經理替她趕人',motive:{goal,basis:[{event:'arrive',key:'經理',as:'可使喚的人',why:'經理正朝兩人走來'}],cost:'把決定權交給經理',expect:'經理照辦',result:'bow'}}
    ]};
  return {source,doc};
}
