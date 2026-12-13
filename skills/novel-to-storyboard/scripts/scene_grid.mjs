// Grid positions are read across each row, from top left to bottom right.
const views = {
  zh: ['從母圖機位看全景', '從母圖機位左前方斜拍', '從母圖機位右前方斜拍',
    '從場景左側橫拍', '從母圖對面反打全景', '從場景右側橫拍',
    '從較高處拍攝全景', '從低機位看向場景深處', '近看最重要的固定陳設及相鄰背景'],
  en: ['wide establishing view from the master camera', 'front-left three-quarter view', 'front-right three-quarter view',
    'side view from the left', 'reverse wide view opposite the master camera', 'side view from the right',
    'elevated wide view', 'low camera looking into the depth of the set', 'close view of the principal fixed feature and its surroundings'],
};

export function gridPrompt(lang, master, cells, anchors) {
  const directions = views[lang].map((fallback, i) => (i + 1) + '. ' + (cells[i] || fallback)).join('\n');
  const brief = lang === 'zh'
    ? '以已定稿的' + master + '作為同一實景的唯一母圖。製作三列三欄、九格等大、邊緣相接的無人空景圖。依下列順序從左到右、從上到下取景。門窗、固定陳設、材質及主光在場地中的位置一致，反打時依新視角呈現遮擋與透視。每格都是可獨立裁取的滿版清晰畫面，畫內無文字、格號、框線或留白。'
    : 'Use the approved ' + master + ' as the reference for one physical set. Make a 3-by-3 contact sheet of nine equal edge-to-edge, unoccupied camera views, in row-major order. Keep the doors, windows, fixed furnishings, materials and light sources in their physical locations. Show the appropriate occlusion and perspective in reverse views. Each panel is a sharp, full-bleed camera plate without captions, numerals, borders or gutters.';
  return [brief, sceneAnchors(lang, anchors), directions].filter(Boolean).join('\n');
}

function sceneAnchors(lang, anchors) {
  if (!anchors) return '';
  return lang === 'zh' ? '全場固定的空間與光線。' + anchors : 'Set layout and lighting for every view. ' + anchors;
}

export function sceneViewPrompt(lang, { master, layout, guide, anchors, camera, blockout }) {
  if (blockout) {
    const marks = Object.values(blockout.points).map(({ name,xy }) =>
      name + (xy ? ' (' + xy[0] + '%, ' + xy[1] + '%)' : lang === 'zh' ? ' 不入画' : ' out of view')).join(' / ');
    return (lang === 'zh' ? [
      '将' + guide + '原位渲染成一张电影实拍感的无人物空景。锁定白模轮廓、透视、遮挡、裁边和相机。只替换表面材质、雕饰与环境光。底图里的每块色面对应最终场景的同一物件，保持原有大小和角度。',
      master + '仅供建筑细节、材质和光色参考，不借用它的构图。' + layout + '仅用于核实地理关系，取景以第一张白模为准。',
      camera, '按左上角起算的可见部分中心坐标（横向、纵向）固定位置。' + marks,
      '场地资料只用于识别白模内可见的物件，画外物件保持画外。' + anchors,
      '自然光影，真实纹理。单张满版，保持原画幅，无文字无标记。'
    ] : [
      'Render '+guide+' in place as a single cinematic photograph. Lock silhouettes, perspective, occlusion and crop.',
      'Use '+master+' only for materials and lighting. '+layout+' identifies the geography. Follow the first image for framing.',
      camera, 'Visible bounding box centers from upper left in percent (x,y). '+marks,
      'Only render what is in frame. '+anchors,'Full bleed. No labels or characters.'
    ]).join('\n');
  }
  const brief = lang === 'zh' ? [
    '拍攝同一個已定稿場景的一張滿版無人空鏡。',
    '沿用' + master + '的美術、建築造型、材質與主光。' + layout + '只提供地標的實際位置、相機站位與朝向。',
    guide && '以' + guide + '決定這一鏡的透視、取景和遮擋。',
    sceneAnchors(lang, anchors),
    '這一鏡的取景。' + camera,
    '讓可見的固定地標出現在從指定機位實際看得到的位置，使用這個機位的自然透視和遮擋。輸出一張照片式空景。',
  ] : [
    'Photograph one full-bleed, unoccupied view of the same approved set.',
    'Match the art direction, architectural design, materials and key lighting in ' + master + '. Use ' + layout + ' for the landmarks, camera station and bearing.',
    guide && 'Use ' + guide + ' for this shot’s perspective, framing and occlusion.',
    sceneAnchors(lang, anchors),
    'Camera and framing for this view. ' + camera,
    'Place visible fixed landmarks where this camera would see them, with physically plausible perspective and occlusion. Deliver one photographic environment plate.',
  ];
  return brief.filter(Boolean).join('\n');
}
import { deflateSync } from 'node:zlib';


const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value & 1 ? 0xedb88320 : 0) ^ (value >>> 1);
  return value;
});

function pngChunk(type, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4, 'ascii');
  data.copy(bytes, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < bytes.length - 4; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  bytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0, bytes.length - 4);
  return bytes;
}

// FFmpeg supplies the assembled RGB frame, including on builds without a PNG encoder.
export function sceneGridPng(pixels, width, height) {
  const stride = width * 3;
  if (pixels.length !== stride * height) throw new Error('拼版後的像素大小與畫幅不符');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row++) {
    pixels.copy(scanlines, row * (stride + 1) + 1, row * stride, (row + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(scanlines)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
