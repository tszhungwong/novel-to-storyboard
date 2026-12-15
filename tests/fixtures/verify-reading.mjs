import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { checkReading } from '../../plugin/shared/scripts/audience_check.mjs';

export function verifyReading(t, source, forecast, evidence, text) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'reading-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = ['receipt', 'response', 'reading'].map(key => {
    const file = join(dir, key + '.json');
    fs.writeFileSync(file, JSON.stringify(evidence[key]));
    return file;
  });
  const report = checkReading(source, forecast, ...files);
  assert.equal(report.method, 'model');
  assert.equal(report.status, 'compared', report.first);
  assert.equal(report.reader, createHash('sha256').update(text.trim() + '\n').digest('hex'));
}
