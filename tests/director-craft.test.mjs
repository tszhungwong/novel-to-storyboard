import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewSheet, scoreReview } from './fixtures/storyboard-craft/review.mjs';

const root = new URL('./fixtures/director-craft/', import.meta.url);

test('eight director cases keep 16 independent, evidence-bound judgments outside the plugin', () => {
  const cases = ['flask', 'glass', 'lunch', 'market', 'platform', 'sky', 'studio', 'violin'];
  const names = readdirSync(root).filter(name => existsSync(new URL(name + '/prompt.md', root)));
  assert.deepEqual(names.sort(), cases);
  const hashes = new Set();
  for (const name of cases) {
    const id = 'director-' + name;
    const sheet = reviewSheet(id, '');
    hashes.add(sheet.criteriaSha256);
    assert.deepEqual(Object.keys(sheet.judgments), ['a', 'b']);
    for (const file of ['prompt.md', 'graders/a.md', 'graders/b.md']) {
      assert.match(readFileSync(new URL(name + '/' + file, root), 'utf8'), /\S/);
    }
    assert.deepEqual(scoreReview('', sheet), { case: id, pass: 0, fail: 0, pending: 2, total: 2, score: null });
    assert.throws(() => scoreReview('變更', sheet), /原判讀不適用/);
  }
  assert.equal(hashes.size, cases.length);
  assert.throws(() => reviewSheet('director-../sky', ''), /題名無效/);
});
