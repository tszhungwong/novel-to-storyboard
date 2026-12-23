import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaEnabled } from './fixtures/media-suite.mjs';

test('影音測試須明確啟用，GitHub Actions 另須手動觸發', () => {
  assert.equal(mediaEnabled({}), false);
  assert.equal(mediaEnabled({ STORYBOARD_MEDIA_TESTS: '1' }), true);
  const github = { GITHUB_ACTIONS: 'true', STORYBOARD_MEDIA_TESTS: '1' };
  for (const event of ['push', 'pull_request', 'pull_request_target', 'schedule', undefined]) {
    assert.equal(mediaEnabled({ ...github, GITHUB_EVENT_NAME: event }), false);
  }
  const manual = { ...github, GITHUB_EVENT_NAME: 'workflow_dispatch' };
  assert.equal(mediaEnabled({ ...manual, STORYBOARD_MEDIA_TESTS: '0' }), false);
  assert.equal(mediaEnabled(manual), true);
});
