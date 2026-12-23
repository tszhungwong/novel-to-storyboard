import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { checkReading } from '../../plugin/shared/scripts/audience_check.mjs';

function inspect(t, source, forecast, evidence, text) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'reading-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = ['receipt', 'response', 'reading'].map(key => {
    const file = join(dir, key + '.json');
    fs.writeFileSync(file, JSON.stringify(evidence[key]));
    return file;
  });
  const report = checkReading(source, forecast, ...files);
  assert.equal(report.method, 'model');
  assert.equal(report.reader, createHash('sha256').update(text.trim() + '\n').digest('hex'));
  return report;
}

export function verifyReading(t, source, forecast, evidence, text) {
  const report = inspect(t,source,forecast,evidence,text);
  assert.equal(report.status, 'compared', report.first);
}

// Replayed once with their original plugin and manifest, never re-signed.
export function verifyEarlierReading(t, source, forecast, evidence, text, archived, expected='compared') {
  const sha = x => createHash('sha256').update(x).digest('hex');
  const {receipt,response} = evidence;
  assert.equal(archived.record,sha(JSON.stringify(evidence)));
  assert.equal(archived.source,receipt.source);
  assert.equal(archived.response,response.hash);
  assert.equal(response.receipt,sha(JSON.stringify(receipt)));
  assert.equal(response.hash,sha(JSON.stringify(receipt)+response.method+response.answer));
  assert.equal(archived.report.method,'model');
  assert.equal(archived.report.status,expected);
  assert.equal(archived.status,expected);
  assert.equal(archived.reader,receipt.reader);
  assert.equal(archived.report.reader,sha(text.trim()+'\n'));
  assert.equal(receipt.reader,archived.report.reader);
  assert.equal(receipt.forecast,sha(fs.readFileSync(forecast,'utf8').replaceAll('\r\n','\n')));
  const results=archived.report.results.filter(r=>!r.id.startsWith('?'));
  if(expected==='pending') {
    assert.equal(results.length,4);
    assert.equal(results.filter(r=>r.status==='aligned').length,3);
    assert.deepEqual(results.filter(r=>r.status==='pending').map(r=>[r.id,r.reading]),[['stop','absent']]);
    assert.ok(!archived.report.first);
  } else {
    assert.equal(expected,'compared');
    assert.deepEqual(results.map(r=>r.status),['aligned','aligned','aligned','aligned']);
  }
  assert.throws(()=>inspect(t,source,forecast,evidence,text),/版本不符/);
}

export function verifyUnmentioned(t, source, forecast, evidence, text) {
  const report=inspect(t,source,forecast,evidence,text);
  assert.equal(report.status,'pending');
  assert.deepEqual(report.results.filter(r=>r.status==='pending').map(r=>[r.id,r.reading]),[['stop','absent']]);
  assert.equal(report.results.filter(r=>r.status==='aligned').length,3);
  assert.ok(!report.first);
}
