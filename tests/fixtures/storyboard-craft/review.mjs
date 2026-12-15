import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const suite = fileURLToPath(new URL('./', import.meta.url));
const read = file => fs.readFileSync(file, 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');

export function reviewSheet(name, answer) {
  if (typeof name !== 'string' || !/^[a-z0-9-]+$/.test(name)) throw new Error('題名無效');
  const category = /^(director|story)-([a-z0-9-]+)$/.exec(name);
  const dir = category ? path.join(suite, '..', category[1] + '-craft', category[2]) : path.join(suite, name);
  const prompt = read(path.join(dir, 'prompt.md'));
  const graders = path.join(dir, 'graders');
  const sources = fs.readdirSync(graders).filter(f => f.endsWith('.md')).sort()
    .map(file => [file.slice(0, -3), read(path.join(graders, file))]);
  if (!sources.length) throw new Error('此題沒有評分項');
  return {
    case: name,
    answerSha256: sha(answer),
    criteriaSha256: sha(JSON.stringify([prompt, sources])),
    reviewer: '',
    judgments: Object.fromEntries(sources.map(([id]) => [id, { status: 'pending', quote: '', reason: '' }])),
  };
}

// The reviewer makes the semantic decision. This calculation binds that decision to its actual evidence.
export function scoreReview(answer, review) {
  const expected = reviewSheet(review.case, answer);
  if (review.answerSha256 !== expected.answerSha256 || review.criteriaSha256 !== expected.criteriaSha256) {
    throw new Error('原答、題目或評分鍵已改，原判讀不適用');
  }
  const ids = Object.keys(expected.judgments);
  if (!review.judgments || Object.keys(review.judgments).length !== ids.length
    || ids.some(id => !Object.hasOwn(review.judgments, id))) {
    throw new Error('評分項與本題不符；尚未判讀的項目請保留 pending');
  }
  const totals = { pass: 0, fail: 0, pending: 0 };
  for (const id of ids) {
    const { status, quote, reason, omission } = review.judgments[id];
    if (!Object.hasOwn(totals, status)) throw new Error(id + '：未知判定');
    if (status !== 'pending') {
      if (!review.reviewer?.trim() || !reason?.trim()) throw new Error(id + '：需填審閱者和判讀理由');
      if (quote?.trim()) {
        if (!answer.replace(/\r\n/g, '\n').includes(quote.replace(/\r\n/g, '\n'))) {
          throw new Error(id + '：引文和原答不符');
        }
      } else if (status !== 'fail' || !omission?.trim()) {
        throw new Error(id + '：需引一段原答；完整漏答可在 fail 項補 omission 說明');
      }
    }
    totals[status]++;
  }
  return { case: review.case, ...totals, total: ids.length, score: totals.pending ? null : totals.pass / ids.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, first, second, destination, ...extra] = process.argv.slice(2);
    if (!first || !second || extra.length || !['sheet', 'score'].includes(command) || (command === 'score' && destination)) {
      throw new Error('用法：review.mjs sheet 題名 原答.md [新判讀.json]，或 review.mjs score 原答.md 判讀.json');
    }
    if (command === 'sheet') {
      const template = JSON.stringify(reviewSheet(first, read(second)), null, 2);
      if (destination) fs.writeFileSync(destination, template + '\n', { flag: 'wx' });
      else console.log(template);
    } else {
      const result = scoreReview(read(first), JSON.parse(read(second).replace(/^\uFEFF/, '')));
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.pending ? 2 : Number(result.fail > 0);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 3;
  }
}
