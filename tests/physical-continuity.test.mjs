import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePhysicalContinuity, visiblePhysicalFacts } from '../plugin/shared/scripts/physical_continuity.mjs';

function shot(id, entries, extra = {}) {
  return { id, scene: 'S01', cast: [{ char: 'C01' }], physical_continuity: entries, ...extra };
}
function resolve(shots) {
  const issues = [];
  const states = resolvePhysicalContinuity(shots, {
    characters: new Map([['C01', { c: { id: 'C01' } }]]), props: new Map([['P01', { id: 'P01' }]]),
    reusesLast: s => s.link === '接續', report: (where, text) => issues.push(where + ' ' + text),
  });
  return { issues, states };
}
function prompt(entries, stage) {
  return visiblePhysicalFacts(entries, stage, 'en', {
    subjectName: entry => entry.subject, render: value => value,
  });
}

test('continuity diagnostics distinguish malformed records, visibility and unsupported handoffs', () => {
  const actor = { subject: 'C01', start: { left_hand: 'empty' }, visible: ['left_hand'] };
  const cases = [
    [{}, /要填角色與道具的狀態清單/],
    [[null], /要填含 subject、狀態和可見欄位的物件/],
    [[{ ...actor, typo: true }], /不認得欄位 typo/],
    [[{ ...actor, subject: 'C99' }], /subject 要指向設定檔/],
    [[actor, actor], /在本鏡已登記/],
    [[{ ...actor, start: 'empty' }], /請用以身體或道具欄位為鍵的物件/],
    [[{ ...actor, start: { foot: 'right' } }], /不認得欄位 foot/],
    [[{ ...actor, start: { left_hand: 1 } }], /left_hand 要填可見狀態的文字/],
    [[{ ...actor, start: {} }], /初次登記須提供至少一項狀態/],
    [[{ ...actor, visible: { start: true, end: [] } }], /用欄位清單列出入畫部位/],
    [[{ ...actor, visible: { start: [], end: [], other: [] } }], /不認得階段 other/],
    [[{ ...actor, start_includes: 'motion' }], /要用 first_use 或 motion/],
    [[{ ...actor, start_includes: { typo: [] } }], /不認得起態文字來源 typo/],
    [[{ ...actor, inherit_from: 'earlier' }], /inherit_from 要指向同場同一對象最近一次/],
    [[{ ...actor, changes_at_cut: { left_hand: 'handoff' } }], /需要來源尾態及本鏡明填的起態/],
    [[{ ...actor, start: { left_hand: 'right hand holds {P01}' } }], /與欄位側別相反/],
    [[actor], /可見的角色 C01 須列入 cast/, { cast: [] }],
  ];
  for (const [rows, expected, extra] of cases) {
    assert.match(resolve([shot('A', rows, extra)]).issues.join('\n'), expected);
  }
});

test('持物手和承重腳各自辨字，雙手持物不容任一隻空手，反打不改左右', () => {
  const actor = start => ({ subject:'C01', start, visible:[] });
  const prop = hand => ({ subject:'P01', start:{ holder:'C01',hand }, visible:[] });
  const check = (...rows) => resolve([shot('A',rows)]).issues.join('\n');
  for (const both of ['雙手','双手','两手','both hands',{zh:'雙手',en:'both hands'}]) {
    for (const hand of ['left_hand','right_hand']) {
      assert.match(check(actor({[hand]:'空手'}),prop(both)), /P01.*衝突/);
      assert.equal(check(actor({[hand]:'握住{P01}'}),prop(both)), '');
    }
    assert.equal(check(actor({left_hand:'holding {P01}',right_hand:'拿着{P01}'}),prop(both)), '');
  }
  for (const hand of ['右脚','右腳','左足','right foot','both feet']) assert.match(check(prop(hand)), /hand.*手/);
  for (const support_foot of ['右手','双手','left hand']) assert.match(check(actor({support_foot})), /support_foot.*腳/);
  assert.match(check(actor({support_foot:{zh:'左脚',en:'right foot'}})), /相反/);
  assert.match(check(prop({zh:'雙手',en:'right hand'})), /相反|不一致/);
  for (const [a,b] of [['右腳','右脚'],['左脚','left foot'],['雙足','both feet'],['右足','右']]) {
    assert.deepEqual(resolve([shot('A',[actor({support_foot:a})]),shot('B',[actor({support_foot:b})])]).issues, []);
  }
  assert.equal(check(actor({support_foot:'側坐以胯承重',right_hand:'伸向{P01}，還沒握穩'}),prop('左手')), '');
  assert.equal(check(actor({left_hand:'empty',screen_direction:'畫左'}),prop('手被遮住')), '');
});

test('只露局部仍可查明寫的衝突，角色造型與交接取當下階段，不從伸手猜持有',()=>{
  const prop={subject:'P01',start:{holder:'C01-b',hand:'雙手'},visible:[]};
  function audit(hands) {
    const issues=[];
    resolvePhysicalContinuity([shot('A',[prop],{cast:[{char:'C01-a',partial:'手臂',hands}]})],{
      characters:new Map(['C01-a','C01-b'].map(k=>[k,{c:{id:'C01'}}])),
      props:new Map([['P01',{id:'P01'}]]),reusesLast:()=>false, report:(_w,m)=>issues.push(m),
    });
    return issues.join('\n');
  }
  for(const value of ['雙手皆空','双手空空','兩手空著','both hands empty','left hand empty']) assert.match(audit(value), /P01.*衝突/);
  for(const value of ['右手試探著伸向{P01}','雙手握住{P01}','握法被衣袖遮住','right hand reaching for {P01}']) assert.equal(audit(value),'');
  for(const value of ['双手中空无一物','右手中空無一物','雙手都是空的','both hands are empty.']) assert.match(audit(value), /P01.*衝突/);
  prop.start.hand='left';
  for(const value of ['his right hand is holding {P01}','右手握紧{P01}','右手持着{P01}']) assert.match(audit(value), /P01.*衝突/);
  for(const value of ['his right hand is reaching for {P01}','右手尚未握紧{P01}','左手拿着{P01}，右手是空的']) assert.equal(audit(value),'');
  const a=shot('A',[{subject:'P01',start:{holder:'C01',hand:'left'},end:{hand:'雙手'},visible:[]}]);
  const b=shot('B',[{subject:'P01',start:{hand:'right'},changes_at_cut:{hand:'左手已鬆開'},visible:[]}]);
  assert.deepEqual(resolve([a,b]).issues,[]);
  delete b.physical_continuity[0].changes_at_cut;
  assert.match(resolve([a,b]).issues.join(),/P01\.hand/);
});

test('landing changes the support foot at the end; cutaway and re-entry keep ankle and weight', () => {
  const landing = shot('A', [{ subject: 'C01', start: {
    support_foot: 'right', left_ankle: 'blue ribbon', right_hand: 'cup',
  }, end: { support_foot: 'left' }, visible: { start: ['right_hand'], end: ['support_foot'] } }]);
  const insert = shot('B', [], { cast: [] });
  const reentry = shot('C', [{ subject: 'C01', inherit_from: 'A', visible: ['left_ankle', 'support_foot'] }]);
  const { issues, states } = resolve([landing, insert, reentry]);
  assert.deepEqual(issues, []);
  assert.equal(states.get(landing)[0].start.support_foot, 'right');
  assert.equal(prompt(states.get(landing), 'start'), 'C01 — right hand: cup');
  assert.equal(prompt(states.get(landing), 'end'), 'C01 — weight-bearing foot: left');
  assert.equal(prompt(states.get(reentry), 'start'), 'C01 — left ankle: blue ribbon, weight-bearing foot: left');
  const missingSource = shot('C', [{ subject: 'C01', visible: ['left_ankle'] }]);
  assert.match(resolve([landing, insert, missingSource]).issues.join(' '), /inherit_from.*A/);
});
test('a silent switch of hands, ankle condition, prop hand or travel direction conflicts at the cut', () => {
  const a = shot('A', [
    { subject: 'C01', start: { left_hand: 'empty', right_ankle: 'tethered', direction: 'toward the door' }, visible: [] },
    { subject: 'P01', start: { holder: 'C01', hand: 'right' }, visible: ['hand'] },
  ]);
  const b = shot('B', [
    { subject: 'C01', start: { left_hand: 'holds the cup', right_ankle: 'free', direction: 'toward the window' }, visible: [] },
    { subject: 'P01', start: { hand: 'left' }, visible: ['hand'] },
  ]);
  const { issues } = resolve([a, b]);
  assert.equal(issues.length, 4);
  for (const field of ['C01.left_hand', 'C01.right_ankle', 'C01.direction', 'P01.hand'])
    assert.ok(issues.some(message => message.includes(field)), field);
});
test('a documented reverse angle changes the projected direction while the movement stays world-aligned', () => {
  const a = shot('A', [{ subject: 'C01', start: { direction: 'toward the door', screen_direction: 'right' }, visible: ['direction'] }]);
  const b = shot('B', [{ subject: 'C01', start: { screen_direction: 'left' },
    changes_at_cut: { screen_direction: 'Cut to the other side of the door.' }, visible: ['screen_direction', 'direction'] }]);
  assert.deepEqual(resolve([a, b]).issues, []);
  assert.match(resolve([a, { ...b, link: '接續' }]).issues.join(' '), /實際末幀/);
});
test('scale references on actors and props enter only the visible phase', () => {
  const s = shot('A', [
    { subject: 'C01', start: { scale_anchor: 'crown 5 cm above the other eye line' }, visible: { start: [], end: ['scale_anchor'] } },
    { subject: 'P01', start: { scale_anchor: '25–30% of the desk width at equal depth' }, visible: { start: ['scale_anchor'], end: [] } },
  ]);
  const { issues, states } = resolve([s]);
  assert.deepEqual(issues, []);
  assert.match(prompt(states.get(s), 'start'), /25–30%/);
  assert.doesNotMatch(prompt(states.get(s), 'start'), /crown/);
  assert.match(prompt(states.get(s), 'end'), /crown/);
  assert.doesNotMatch(prompt(states.get(s), 'end'), /desk/);
});

test('changing setup carries anatomy but requires a fresh visible screen projection', () => {
  const a = shot('A', [{ subject: 'C01', start: { left_ankle: 'tethered', screen_direction: 'right' }, visible: [] }], { setup: 'front' });
  const reverse = shot('B', [{ subject: 'C01', visible: ['left_ankle', 'screen_direction'] }], { setup: 'reverse' });
  assert.match(resolve([a, reverse]).issues.join(' '), /screen_direction/);
  reverse.physical_continuity[0].visible = ['left_ankle'];
  const { issues, states } = resolve([a, reverse]);
  assert.deepEqual(issues, []);
  assert.deepEqual(states.get(reverse)[0].start, { left_ankle: 'tethered' });
});
test('restating one translation of a hand does not flip it or discard its other translation', () => {
  const a = shot('A', [{ subject: 'P01', start: { hand: { zh: '右手', en: 'right hand' } }, visible: ['hand'] }]);
  const b = shot('B', [{ subject: 'P01', start: { hand: '右手' }, visible: ['hand'] }]);
  const { issues, states } = resolve([a, b]);
  assert.deepEqual(issues, []);
  assert.deepEqual(states.get(b)[0].start.hand, { zh: '右手', en: 'right hand' });
});
test('structured hand records agree across actor and prop at start and after a handoff', () => {
  const a = shot('A', [
    { subject: 'C01', start: { left_hand: '空手', right_hand: '握住{P01}' },
      end: { left_hand: '握住{P01}', right_hand: '空手' }, visible: ['left_hand', 'right_hand'] },
    { subject: 'P01', start: { holder: 'C01', hand: '右手' }, visible: ['hand'] },
  ]);
  assert.match(resolve([a]).issues.join(' '), /end.*P01.*C01/);
  a.physical_continuity[1].end = { hand: '左手' };
  assert.deepEqual(resolve([a]).issues, []);
  a.physical_continuity[0].start.right_hand = '空手';
  assert.match(resolve([a]).issues.join(' '), /start.*P01.*C01/);
});
test('bilingual statements that give opposite holding hands or support feet are rejected', () => {
  const s = shot('A', [
    { subject: 'C01', start: { support_foot: { zh: '左腳', en: 'right foot' } }, visible: [] },
    { subject: 'P01', start: { hand: { zh: '右手', en: 'left hand' } }, visible: [] },
  ]);
  const { issues } = resolve([s]);
  assert.ok(issues.some(x => x.includes('support_foot')));
  assert.ok(issues.some(x => x.includes('hand')));
});

test('放下道具清除舊手別，切後沿用落點；另有新主人不得猜原手',()=>{
  const a=shot('A',[{subject:'P01',start:{holder:'C01',hand:'左手',position:'桌前'},end:{holder:'无人持有',position:'桌角'},visible:{start:['hand'],end:['holder','position']}}]);
  const b=shot('B',[{subject:'P01',visible:['position']}]);
  for(const free of ['无人持有','無人持有','no one','not held','unheld',{zh:'無人持有',en:'nobody'}]){
    a.physical_continuity[0].end.holder=free;
    const {issues,states}=resolve([a,b]);
    assert.deepEqual(issues,[]);
    assert.equal(states.get(a)[0].start.hand,'左手');
    assert.equal('hand' in states.get(a)[0].end,false);
    assert.deepEqual(states.get(b)[0].start,{holder:free,position:'桌角'});
  }
  const register=new Map(['C01','C02','C01-b'].map(id=>[id,{c:{id:id.split('-')[0]}}]));
  for(const [holder,hand] of [['C01-b','左手'],['C02',undefined]]) {
    a.physical_continuity[0].end.holder=holder;
    const map=resolvePhysicalContinuity([a],{characters:register,props:new Map([['P01',{id:'P01'}]]),reusesLast:()=>false,report:assert.fail});
    assert.equal(map.get(a)[0].end.hand,hand);
  }
  // An unknown remark is not a release.
  a.physical_continuity[0].end.holder='看不清是否仍有人拿著';
  assert.equal(resolve([a]).states.get(a)[0].end.hand,'左手');
});

test('確定無人持有卻同時記錄握物或手別須報錯；伸手和未知不是握取',()=>{
  const a=shot('A',[{subject:'P01',start:{holder:'無人持有',hand:'right hand'},visible:[]}]);
  assert.match(resolve([a]).issues.join(),/P01.*無人持有/);
  delete a.physical_continuity[0].start.hand;
  a.cast[0].hands='左手握住{P01}';
  assert.match(resolve([a]).issues.join(),/P01.*無人持有/);
  a.cast[0].hands='左手伸向{P01}';
  assert.deepEqual(resolve([a]).issues,[]);
  a.physical_continuity[0].end={holder:'C01',hand:'左手'};
  assert.deepEqual(resolve([a]).issues,[]);
  a.physical_continuity[0].start.holder={zh:'無人持有',en:'C01'};
  assert.match(resolve([a]).issues.join(),/P01.*無人持有/);
});


function groupGrip(entries,cast=[],more=[]) {
  const issues=[],notes=[];
  const s=shot('A',entries,{cast:cast.map(([char,hands])=>({char,hands}))});
  const characters=new Map(['C01','C02','C03','C01-a','C01-b','C02-a'].map(id=>[id,{c:{id:id.split('-')[0]}}]));
  const states=resolvePhysicalContinuity([s,...more],{characters,props:new Map([['P01',{id:'P01'}]]),
    reusesLast:()=>false,report:(where,msg)=>issues.push(where+' '+msg),advise:(where,msg)=>notes.push(where+' '+msg)});
  return {issues,notes,states,first:states.get(s)};
}

test('共抬換人清掉單人舊手，交接時核對當下全體持有人',()=>{
  const lamp={subject:'P01',start:{holder:'C01-a',hand:'左手'},end:{holder:'C01、C02'},visible:[]};
  const b=shot('B',[{subject:'P01',visible:[]}],{cast:[
    {char:'C02',hands:'右手握住{P01}'},{char:'C01-b',hands:'左手握住{P01}'},{char:'C03',hands:'左手伸向{P01}'}]});
  const r=groupGrip([lamp],[],[b]);
  assert.deepEqual(r.issues,[]);
  assert.deepEqual(r.states.get(b)[0].start,{holder:'C01、C02'});
  b.cast[2].hands='左手握住{P01}';
  assert.match(groupGrip([lamp],[],[b]).issues.join(),/B.*start.*P01.*C03/);
  lamp.end={holder:'C01 或 C02'};
  assert.equal(groupGrip([lamp]).first[0].end.hand,'左手');
  lamp.start={holder:'C01、C02',hand:'兩端各握一下把手'};
  lamp.end={holder:'C02, C01-b'};
  assert.equal(groupGrip([lamp]).first[0].end.hand,lamp.start.hand);
  lamp.end={holder:'C02、C03'};
  assert.equal(groupGrip([lamp]).first[0].end.hand,undefined);
});

test('同一時間同一隻手明寫空手和確定抓握，無道具場記也退回',()=>{
  const hands={subject:'C02',start:{left_hand:'握住{P01}'},end:{left_hand:'空手'},visible:[]};
  assert.match(groupGrip([hands],[['C02-a','左手空着']]).issues.join(),/start.*C02.*左手.*P01/);
  assert.deepEqual(groupGrip([hands],[['C02-a','右手空着']]).issues,[]);
  hands.start.left_hand='空手';
  hands.end.left_hand='握住{P01}';
  assert.deepEqual(groupGrip([hands],[['C02-a','左手伸向{P01}']]).issues,[]);
  hands.end.left_hand={zh:'握住{P01}',en:'empty'};
  assert.match(groupGrip([hands]).issues.join(),/end.*C02.*左手.*P01/);
  hands.end.left_hand='握住{P01}';
  for (const pose of ['左手停在{P01}旁','左手尚未握緊{P01}','left hand reaching for {P01}'])
    assert.deepEqual(groupGrip([hands],[['C02',pose]]).issues,[]);
});

test('雙語持有人按本人合併造型，比對明確名單，保留未知或看不清',()=>{
  const hold=holder=>groupGrip([{subject:'P01',start:{holder},visible:[]}]).issues.join();
  for(const en of ['C02','C01, C03','C02 and C03'])
    assert.match(hold({zh:'C01',en}),/P01.*持有人.*不一致/);
  assert.match(hold({zh:'無人持有',en:'C01, C02'}),/P01.*無人持有/);
  for(const en of ['C01-a and C02','C02, C01','C01-b、C02','grip obscured'])
    assert.equal(hold({zh:'C02、C01',en}),'');
  assert.equal(hold({zh:'C01-b',en:'C01-a'}),'');
});

test('只知持有人雙手皆空時提示查驗其他支點，不把肩背當成握物',()=>{
  for(const holder of ['C02','C01、C02']){
    const prop={subject:'P01',start:{holder},visible:[]};
    const r=groupGrip([prop],[['C02-a','左手空着，右手空着']]);
    assert.deepEqual(r.issues,[]);
    assert.match(r.notes.join(),/P01.*C02.*雙手.*支點/);
    assert.deepEqual(groupGrip([prop],[['C02','右手空着']]).notes,[]);
    prop.start.hand='肩帶掛在左肩';
    assert.deepEqual(groupGrip([prop],[['C02','雙手皆空']]).notes,[]);
  }
});

test('同一批持有人換語序與造型不等於換人，切走其一仍須交代',()=>{
  const row={subject:'P01',start:{holder:'C01、C02'},visible:[]};
  const b=shot('B',[{...row,start:{holder:'C02-a, C01-b'}}]);
  assert.deepEqual(groupGrip([row],[],[b]).issues,[]);
  b.physical_continuity[0].start.holder='C01';
  assert.match(groupGrip([row],[],[b]).issues.join(),/B.*P01\.holder.*衝突/);
  b.physical_continuity[0].changes_at_cut={holder:'另一人先把手抽走'};
  assert.deepEqual(groupGrip([row],[],[b]).issues,[]);
});

test('手提、托捧與位置描寫分開，雙語重複的同一矛盾只報一次',()=>{
  const row={subject:'C01',start:{right_hand:'空手'},visible:[]};
  for(const hands of ['右手拎着{P01}','右手提著{P01}','右手攥紧{P01}','雙手捧住{P01}','右手托住{P01}',{zh:'右手握住{P01}',en:'right hand holding {P01}'}]){
    const issues=groupGrip([row],[['C01-a',hands]]).issues;
    assert.equal(issues.length,1,JSON.stringify(hands));
    assert.match(issues[0],/start.*C01.*右手.*P01/);
  }
  for(const hands of ['右手在{P01}下面','右手{P01}旁','右手托在{P01}下方，还没碰到','左手握住{P01}']){
    assert.deepEqual(groupGrip([row],[['C01',hands]]).issues,[]);
  }
});
