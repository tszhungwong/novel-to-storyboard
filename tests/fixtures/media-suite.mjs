import { test } from 'node:test';

// Local runs need an explicit opt-in. CI additionally requires a manual dispatch.
export function mediaEnabled(env) {
  return env.STORYBOARD_MEDIA_TESTS === '1' &&
    (!env.GITHUB_ACTIONS || env.GITHUB_EVENT_NAME === 'workflow_dispatch');
}

export function mediaTest(name, ...args) {
  const register = mediaEnabled(process.env) ? test : test.skip;
  return register('media: ' + name, ...args);
}
