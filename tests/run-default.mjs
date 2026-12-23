// Keep the guard local to the test process and its children, including the coverage run.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const guard = new URL('./fixtures/no-av.mjs', import.meta.url).href;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-default-'));
const blocked = path.join(dir, 'blocked.log');
try {
  const args = process.argv.includes('--coverage') ? ['tests/coverage-gate.mjs'] : ['--test'];
  const run = spawnSync(process.execPath, args, {
    cwd, stdio: 'inherit',
    env: {
      ...process.env, STORYBOARD_MEDIA_TESTS: '0', STORYBOARD_BLOCKED_MEDIA: blocked,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=' + guard].filter(Boolean).join(' '),
    },
  });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
  // A negative test may catch an exception. Still fail if it tried to create media.
  if (fs.existsSync(blocked)) {
    console.error(fs.readFileSync(blocked, 'utf8'));
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
