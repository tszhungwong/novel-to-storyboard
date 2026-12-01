import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { checkSplice } from '../evals-craft/check-splice.mjs';
import { reviewSheet, scoreReview } from '../evals-craft/review.mjs';

const primary = new URL('../evals/', import.meta.url);
const supplement = new URL('../evals-craft/', import.meta.url);
const counts = { 'dome-splice': 2, 'radio-take': 3, 'paper-vault': 5, 'model-regatta': 6 };

function caseNames(root) {
  return readdirSync(root).filter(name => existsSync(new URL(name + '/prompt.md', root))).sort();
}

test('the original 19 cases / 172 graders and the 4-case supplement are discovered separately', () => {
  const old = caseNames(primary);
  assert.equal(old.length, 19);
  assert.equal(old.reduce((sum, id) => sum + readdirSync(new URL(id + '/graders/', primary))
    .filter(f => f.endsWith('.md')).length, 0), 172);
  assert.deepEqual(caseNames(supplement), Object.keys(counts).sort());
  for (const [id, count] of Object.entries(counts)) {
    const read = file => readFileSync(new URL(id + '/' + file, supplement), 'utf8');
    assert.match(read('case.yaml'), /^schema_version: "1\.1"\r?\n/);
    assert.ok(read('case.yaml').split(/\r?\n/).includes('name: ' + id));
    const sheet = reviewSheet(id, '');
    assert.equal(Object.keys(sheet.judgments).length, count);
    for (const grader of Object.keys(sheet.judgments)) {
      assert.match(read('graders/' + grader + '.md'), /^---\r?\ntype: llm\r?\nfocus: last_message\r?\n---\s+\S/);
    }
    assert.deepEqual(scoreReview('', sheet), { case: id, pass: 0, fail: 0, pending: count, total: count, score: null });
  }
});

test('96 frames can keep both joins, the recorded line and both actions on either roll', () => {
  for (const segments of [
    ['0-71', '120-143'],
    ['0-47', '96-143'],
    ['0-55', '104-143'],
    ['0-47', '48-119@24', '120-143'],
  ]) {
    assert.deepEqual(checkSplice('south', segments), { roll: 'south', outputFrames: 96, issues: [] });
  }
  assert.deepEqual(checkSplice('north', ['0-95']), { roll: 'north', outputFrames: 96, issues: [] });
});

test('a correct running time or matching first and last frames alone can still lose action or speech', () => {
  const headCut = checkSplice('south', ['48-143']);
  assert.equal(headCut.outputFrames, 96);
  assert.deepEqual(headCut.issues, ['首尾對位畫面不完整', '推環的原速素材不完整', '同期台詞的原速素材不完整']);
  assert.deepEqual(checkSplice('south', ['0-11', '60-143']).issues, ['同期台詞的原速素材不完整']);
  assert.deepEqual(checkSplice('south', ['0-93', '142-143']).issues, ['扣榫亮燈的原速素材不完整']);
  assert.deepEqual(checkSplice('south', ['0-47', '120-143']).issues, ['交付長度應為 96 格']);
  assert.deepEqual(checkSplice('north', ['1-95']).issues,
    ['交付長度應為 96 格', '首尾對位畫面不完整', '推環的原速素材不完整']);
  assert.throws(() => checkSplice('south', ['0-143@96']), /只可對停留段/);
  assert.throws(() => checkSplice('north', ['0-47', '47-94']), /重疊/);
  assert.throws(() => checkSplice('north', ['0-96']), /超界/);
});

test('blind scoring requires the same answer, criteria and attributable evidence, and permits genuine omissions', () => {
  const answer = '我會用上一鏡已有的「開場了」廣播，讓最後半個字跨入下一鏡。';
  const sheet = reviewSheet('radio-take', answer);
  sheet.reviewer = '審閱甲';
  sheet.judgments['sound-bridge'] = {
    status: 'pass', quote: '讓最後半個字跨入下一鏡', reason: '已有母帶從前鏡續入。',
  };
  assert.deepEqual(scoreReview(answer, sheet), { case: 'radio-take', pass: 1, fail: 0, pending: 2, total: 3, score: null });
  for (const id of ['dubbed-recording', 'native-recording']) sheet.judgments[id] = {
    status: 'fail', quote: '', reason: '整份回覆只處理跨鏡廣播。', omission: '沒有這一廳的影片生成稿。',
  };
  assert.deepEqual(scoreReview(answer, sheet), { case: 'radio-take', pass: 1, fail: 2, pending: 0, total: 3, score: 1 / 3 });
  assert.throws(() => scoreReview(answer + '另附新方案。', sheet), /已改/);
  assert.throws(() => scoreReview(answer, { ...sheet, criteriaSha256: 'outdated' }), /已改/);
  sheet.judgments['sound-bridge'].quote = '整句廣播從這一鏡生成';
  assert.throws(() => scoreReview(answer, sheet), /引文和原答不符/);
  sheet.judgments['sound-bridge'].quote = '';
  assert.throws(() => scoreReview(answer, sheet), /需引一段原答/);
  delete sheet.judgments['sound-bridge'];
  assert.throws(() => scoreReview(answer, sheet), /評分項/);
});
