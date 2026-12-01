import { pathToFileURL } from 'node:url';

// Inclusive source frames from the cutting-room notes. Only the pause may change speed.
const rolls = {
  south: { pauseEnd: 119, last: 143 },
  north: { pauseEnd: 71, last: 95 },
};

export function checkSplice(name, segments) {
  if (!Object.hasOwn(rolls, name) || !segments.length) {
    throw new Error('用法：node tests/fixtures/storyboard-craft/check-splice.mjs south|north 起格-末格[@成片格數] ...');
  }
  const { pauseEnd, last } = rolls[name];
  const included = new Set();
  let previousEnd = -1;
  let outputFrames = 0;
  for (const segment of segments) {
    const match = /^(\d+)-(\d+)(?:@(\d+))?$/.exec(segment);
    if (!match) throw new Error('無法辨認來源格區間：' + segment);
    const start = Number(match[1]);
    const end = Number(match[2]);
    const length = end - start + 1;
    const duration = match[3] === undefined ? length : Number(match[3]);
    if (start <= previousEnd || start > end || end > last || !Number.isSafeInteger(duration) || duration < 1) {
      throw new Error('來源格超界、逆行、重疊或成片格數無效：' + segment);
    }
    if (duration !== length && (start < 48 || end > pauseEnd)) {
      throw new Error('只可對停留段重定時：' + segment);
    }
    for (let frame = start; frame <= end; frame++) included.add(frame);
    previousEnd = end;
    outputFrames += duration;
  }

  const issues = [];
  if (outputFrames !== 96) issues.push('交付長度應為 96 格');
  if (!included.has(0) || !included.has(last)) issues.push('首尾對位畫面不完整');
  for (const [start, end, label] of [[0, 11, '推環'], [12, 47, '同期台詞'], [pauseEnd + 1, last, '扣榫亮燈']]) {
    for (let frame = start; frame <= end; frame++) {
      if (!included.has(frame)) {
        issues.push(label + '的原速素材不完整');
        break;
      }
    }
  }
  return { roll: name, outputFrames, issues };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = checkSplice(process.argv[2], process.argv.slice(3));
    console.log(JSON.stringify(result, null, 2));
    if (result.issues.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
