import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePhysicalContinuity, visiblePhysicalFacts } from '../plugin/skills/novel-to-storyboard/scripts/physical_continuity.mjs';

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
