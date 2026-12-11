// Grid positions are read across each row, from top left to bottom right.
const views = {
  zh: ['從母圖機位看全景', '從母圖機位左前方斜拍', '從母圖機位右前方斜拍',
    '從場景左側橫拍', '從母圖對面反打全景', '從場景右側橫拍',
    '從較高處拍攝全景', '從低機位看向場景深處', '近看最重要的固定陳設及相鄰背景'],
  en: ['wide establishing view from the master camera', 'front-left three-quarter view', 'front-right three-quarter view',
    'side view from the left', 'reverse wide view opposite the master camera', 'side view from the right',
    'elevated wide view', 'low camera looking into the depth of the set', 'close view of the principal fixed feature and its surroundings'],
};

export function gridPrompt(lang, master, cells) {
  const directions = views[lang].map((fallback, i) => (i + 1) + '. ' + (cells[i] || fallback)).join('\n');
  const brief = lang === 'zh'
    ? '以已定稿的' + master + '作為同一實景的唯一母圖。製作三列三欄、九格等大、邊緣相接的無人空景圖。依下列順序從左到右、從上到下取景。門窗、固定陳設、材質及主光在場地中的位置一致，反打時依新視角呈現遮擋與透視。每格都是可獨立裁取的滿版清晰畫面，畫內無文字、格號、框線或留白。'
    : 'Use the approved ' + master + ' as the reference for one physical set. Make a 3-by-3 contact sheet of nine equal edge-to-edge, unoccupied camera views, in row-major order. Keep the doors, windows, fixed furnishings, materials and light sources in their physical locations. Show the appropriate occlusion and perspective in reverse views. Each panel is a sharp, full-bleed camera plate without captions, numerals, borders or gutters.';
  return brief + '\n' + directions;
}
