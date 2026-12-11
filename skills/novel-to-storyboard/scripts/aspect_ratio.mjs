// Scale both decimal strings to integers before reducing, so 2.39:1 stays exactly 239:100.
export function parseAspect(value) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(String(value));
  if (!match) return null;
  const pair = match.slice(1);
  const ratio = Number(pair[0]) / Number(pair[1]);
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  const parts = pair.map(part => part.split('.'));
  const places = Math.max(...parts.map(([, fraction = '']) => fraction.length));
  const [width, height] = parts.map(([whole, fraction = '']) => BigInt(whole + fraction.padEnd(places, '0')));
  let a = width, b = height;
  while (b) [a, b] = [b, a % b];
  const units = [width / a, height / a];
  return { ratio, integerRatio: (places ? units : pair).join(':'), units: units.map(Number) };
}

export function solidFrameSize(aspect) {
  const parsed = parseAspect(aspect);
  if (!parsed) return null;
  let [w, h] = parsed.integerRatio.split(':').map(Number);
  const limit = 1920;
  if (Math.max(w, h) > limit) [w, h] = parsed.units;
  const scale = Math.floor(limit / Math.max(w, h));
  if (scale) return [w * scale, h * scale];
  // An exact integer multiple will not fit. Use the nearest pixel on the short side.
  const size = parsed.ratio >= 1 ? [limit, Math.round(limit / parsed.ratio)] : [Math.round(limit * parsed.ratio), limit];
  return size.includes(0) ? null : size;
}
