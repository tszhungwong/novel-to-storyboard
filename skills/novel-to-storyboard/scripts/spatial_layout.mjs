import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const point = p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const text = value => typeof value === 'string' && value.trim().length > 0;
const named = value => text(value) || (object(value) && (text(value.zh) || text(value.en)));
const label = (value, lang) => typeof value === 'string' ? value : value[lang] || value.zh || value.en;
const list = (value, where) => {
  if (!Array.isArray(value)) throw new Error(where + ' 請填清單');
  return value;
};
function unique(items, key, where) {
  const ids = items.map(item => item?.[key]);
  if (ids.some(id => !text(id)) || new Set(ids).size !== ids.length) throw new Error(where + ' 的 ' + key + ' 須為不重複的非空文字');
}
function position(value, where) {
  if (!point(value)) throw new Error(where + ' 請填 [x,y]，兩軸範圍均為 0 到 1');
  return value;
}
function direction(at, toward, where) {
  position(at, where + '.at');
  position(toward, where + '.toward');
  if (same(at, toward)) throw new Error(where + ' 的起點與指向點須不同');
}
function camera(input, where) {
  if (!object(input)) throw new Error(where + ' 請填含 at、toward 的物件');
  direction(input.at, input.toward, where);
  return { at: input.at, toward: input.toward };
}

function makeGuide(id, title, data, attach = false) {
  // The content address also changes when the drawing convention changes.
  const digest = createHash('sha256').update(JSON.stringify([1, id, data])).digest('hex').slice(0, 16);
  const slug = String(id).replace(/[^a-z0-9_-]+/gi, '-').slice(0, 55);
  return { label: id + ' ' + title, file: 'floorplan-' + slug + '-' + digest + '.png', data, attach };
}

export function sceneGuide(scene) {
  const floor = scene.floorplan;
  if (!object(floor)) throw new Error('請填含 landmarks 的物件');
  const landmarks = list(floor.landmarks, 'landmarks');
  if (!landmarks.length) throw new Error('landmarks 至少需要一個固定地標');
  unique(landmarks, 'id', 'landmarks');
  const fixed = landmarks.map((item, i) => {
    const where = 'landmarks[' + i + ']';
    if (!named(item.label)) throw new Error(where + '.label 請填地標名稱');
    const at = position(item.at, where + '.at');
    const outline = item.outline === undefined ? [] : list(item.outline, where + '.outline');
    if (item.outline !== undefined && outline.length < 2) throw new Error(where + '.outline 需要至少兩個點');
    outline.forEach(p => position(p, where + '.outline'));
    return { id: item.id, label: item.label, at, outline };
  });
  const cameras = list(floor.cameras ?? [], 'cameras');
  unique(cameras, 'id', 'cameras');
  const aspect = floor.aspect ?? 1;
  if (!Number.isFinite(aspect) || aspect < 0.125 || aspect > 8) throw new Error('aspect 請填 0.125 到 8 的場地寬高比');
  return makeGuide(scene.id, '場景平面圖', { aspect, fixed, cameras: cameras.map(c => ({ id: c.id, ...camera(c, 'cameras.' + c.id) })), actors: [], routes: [] });
}

export function shotGuide(shot, base) {
  const overlay = shot.blocking_plan;
  if (!base) throw new Error('請先填本場景的 floorplan');
  if (!object(overlay)) throw new Error('請填含 actors、camera 或 routes 的物件');
  if (overlay.attach !== undefined && typeof overlay.attach !== 'boolean') throw new Error('attach 請填 true 或 false');
  const actors = list(overlay.actors ?? [], 'actors');
  unique(actors, 'char', 'actors');
  const cast = new Set((shot.cast || []).map(entry => entry.char));
  const placed = actors.map(actor => {
    if (!cast.has(actor.char)) throw new Error('actors.' + actor.char + ' 未列在本鏡 cast');
    const at = position(actor.at, 'actors.' + actor.char + '.at');
    if (actor.facing !== undefined) direction(at, actor.facing, 'actors.' + actor.char + '.facing');
    return { char: actor.char, at, ...(actor.facing ? { facing: actor.facing } : {}) };
  });
  const cameras = [];
  if (typeof overlay.camera === 'string') {
    const selected = base.data.cameras.find(c => c.id === overlay.camera);
    if (!selected) throw new Error('camera 找不到場景機位 ' + overlay.camera);
    cameras.push(selected);
  } else if (overlay.camera !== undefined) {
    cameras.push({ id: shot.setup || shot.id, ...camera(overlay.camera, 'camera') });
  }
  const routes = list(overlay.routes ?? [], 'routes');
  unique(routes, 'char', 'routes');
  const paths = routes.map(route => {
    const actor = placed.find(p => p.char === route.char);
    if (!actor) throw new Error('routes.' + route.char + ' 需要對應的 actors 起點');
    const via = list(route.via, 'routes.' + route.char + '.via');
    if (!via.length) throw new Error('routes.' + route.char + '.via 至少需要一個終點');
    const points = [actor.at, ...via.map(p => position(p, 'routes.' + route.char + '.via'))];
    if (points.some((p, i) => i > 0 && same(p, points[i - 1]))) throw new Error('routes.' + route.char + ' 的相鄰路點重複');
    return { char: route.char, points };
  });
  return makeGuide(shot.id, '走位平面圖', { ...base.data, cameras, actors: placed, routes: paths }, overlay.attach === true);
}

export function guideLegend(guide, lang = 'zh') {
  const { fixed, cameras, actors, routes } = guide.data;
  return [
    ...fixed.map((v, i) => 'L' + (i + 1) + '=' + label(v.label, lang)),
    ...cameras.map((v, i) => 'C' + (i + 1) + '=' + v.id),
    ...actors.map((v, i) => 'A' + (i + 1) + '=' + v.char),
    ...routes.map((v, i) => 'R' + (i + 1) + '=' + v.char + (lang === 'en' ? ' movement' : ' 動線')),
  ].join(', ');
}

export function guideRole(guide) {
  const use = lang => (lang === 'en'
    ? 'the relative positions on the set, actor facing, travel and camera direction shown in the floor plan'
    : '俯視圖的地標相對位置、角色朝向、移動和機位視線') + ' (' + guideLegend(guide, lang) + ')';
  return { use: { zh: use('zh'), en: use('en') },
    ignore: { zh: '俯拍視角、圖例、線條、顏色及標字', en: 'the overhead viewpoint, diagram symbols, lines, colors and labels' } };
}

// Small bitmap labels keep the PNG portable across platforms without a font or graphics dependency.
const glyphs = {
  L: '100100100100111', C: '111100100100111', A: '010101111101101', R: '110101110101101',
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
  4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001111',
};
function chunk(kind, bytes) {
  const body = Buffer.concat([Buffer.from(kind), bytes]);
  let crc = -1;
  for (const byte of body) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length);
  body.copy(result, 4);
  result.writeUInt32BE((crc ^ -1) >>> 0, result.length - 4);
  return result;
}

export function drawGuide(guide) {
  const { aspect, fixed, actors, cameras, routes } = guide.data;
  const size = 720, stride = size * 3 + 1;
  const pixels = Buffer.alloc(stride * size, 252);
  for (let y = 0; y < size; y++) pixels[y * stride] = 0;
  const width = 604 * Math.min(1, aspect), height = 604 * Math.min(1, 1 / aspect);
  const xy = ([x, y]) => [(size - width) / 2 + x * width, (size - height) / 2 + y * height];
  const ink = [39, 48, 55], paper = [252, 252, 252], teal = [0, 113, 105], blue = [29, 69, 164], red = [170, 60, 30];
  function dot([x, y], color, radius) {
    const cx = Math.round(x), cy = Math.round(y);
    for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
      if (i*i + j*j > radius*radius || cx+i < 0 || cy+j < 0 || cx+i >= size || cy+j >= size) continue;
      const offset = (cy+j) * stride + (cx+i) * 3 + 1;
      for (let k = 0; k < 3; k++) pixels[offset+k] = color[k];
    }
  }
  function line(a, b, color, weight = 1) {
    const dx = b[0]-a[0], dy = b[1]-a[1], n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let i = 0; i <= n; i++) dot([a[0]+dx*i/n, a[1]+dy*i/n], color, weight);
  }
  function arrow(a, b, color, extent = Infinity) {
    const rad = Math.atan2(b[1]-a[1], b[0]-a[0]);
    const len = Math.min(extent, Math.hypot(b[0]-a[0], b[1]-a[1]));
    const end = [a[0]+len*Math.cos(rad), a[1]+len*Math.sin(rad)];
    line(a, end, color, 2);
    for (const d of [-0.55, 0.55]) {
      const r = Math.min(12, len * 0.6);
      line(end, [end[0]-r*Math.cos(rad+d), end[1]-r*Math.sin(rad+d)], color, 2);
    }
  }
  const labels = [];
  function marker(code, pos, color) {
    dot(pos, paper, 7);
    dot(pos, color, 5);
    labels.push({ code, pos, color });
  }
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    const color = k === 0 || k === 1 ? ink : [216, 221, 222];
    line(xy([k,0]), xy([k,1]), color);
    line(xy([0,k]), xy([1,k]), color);
  }
  fixed.forEach((v, i) => {
    v.outline.slice(1).forEach((p, k) => line(xy(v.outline[k]), xy(p), ink, 2));
    marker('L' + (i+1), xy(v.at), ink);
  });
  routes.forEach((v, i) => {
    v.points.slice(1).forEach((p, k) => arrow(xy(v.points[k]), xy(p), red));
    marker('R' + (i+1), xy(v.points.at(-1)), red);
  });
  actors.forEach((v, i) => {
    if (v.facing) arrow(xy(v.at), xy(v.facing), teal, 36);
    marker('A' + (i+1), xy(v.at), teal);
  });
  cameras.forEach((v, i) => {
    arrow(xy(v.at), xy(v.toward), blue);
    marker('C' + (i+1), xy(v.at), blue);
  });
  const occupied = [];
  for (const { code, pos, color } of labels) {
    const w = code.length * 12 + 6, h = 21;
    let box;
    for (let ring = 0; ring < 5; ring++) {
      for (const [dx, dy] of [[10,-h-3], [10,6], [-w-10,6], [-w-10,-h-3]]) {
        const x = Math.max(1, Math.min(size-w-1, Math.round(pos[0]+dx+Math.sign(dx)*ring*12)));
        const y = Math.max(1, Math.min(size-h-1, Math.round(pos[1]+dy+Math.sign(dy)*ring*12)));
        box = { x, y, w, h };
        if (occupied.every(b => b.x+b.w < x || x+w < b.x || b.y+b.h < y || y+h < b.y)) break;
        box = null;
      }
      if (box) break;
    }
    box ??= { x: Math.min(size-w, Math.round(pos[0])+8), y: Math.max(0, Math.round(pos[1])-h), w, h };
    occupied.push(box);
    const { x, y } = box;
    line(pos, [Math.max(x, Math.min(x+w-1, pos[0])), Math.max(y, Math.min(y+h-1, pos[1]))], color);
    for (let row=0; row<h; row++) line([x,y+row], [x+w-1,y+row], paper, 0);
    [...code].forEach((ch, i) => {
      [...glyphs[ch]].forEach((bit, k) => {
        if (bit === '1') for (let row=0; row<3; row++) {
          const sx = x+3+i*12+k%3*3, sy = y+3+Math.floor(k/3)*3+row;
          line([sx,sy], [sx+2,sy], color, 0);
        }
      });
    });
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size,4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
