/** 只比對劇本說明中明示的接續。故事時序由作者給定，觀眾按場次出現順序讀。 */
const fields = ['場號', '時序', '追蹤項', '進場', '離場', '原文'];

export function checkContinuity(table, scenes, items) {
  if (table === undefined) return;
  const err = (where, msg) => items.push({ level: '錯誤', where: '敘事接續' + where, msg });
  if (!table?.rows.length || fields.some(field => !table.header.includes(field)) ||
      new Set(table.header).size !== table.header.length) {
    err('', `請用一張有內容的表，欄名不能重複：${fields.join('、')}`);
    return;
  }
  const columns = fields.map(field => table.header.indexOf(field));
  const byScene = new Map();
  for (const [index, scene] of scenes.entries()) {
    byScene.set(scene.id, byScene.has(scene.id) ? null : { scene, index });
  }
  const tracks = new Map();
  for (const [i, row] of table.rows.entries()) {
    if (row.length !== table.header.length || columns.some(col => !row[col])) {
      err(`第 ${i + 1} 筆`, '欄數與表頭不符或缺少必要內容');
      continue;
    }
    const [id, time, key, before, after, quote] = columns.map(col => row[col]);
    const where = `「${key}」第 ${id} 場`;
    const source = byScene.get(id);
    if (!source) {
      err(where, '找不到唯一對應的已寫場號，請用分幕檔的完整原場號');
      continue;
    }
    if (!source.scene.lines.some(line => line.raw.includes(quote))) {
      err(where, `本場找不到原文「${quote}」，請重查改稿後的依據`);
    }
    const audience = key.startsWith('觀眾：');
    if (audience ? time !== '放映' : !/^[1-9]\d*$/.test(time) || !Number.isSafeInteger(Number(time))) {
      err(where, '觀眾：開頭的項目填「放映」，其餘填故事發生先後的正整數');
      continue;
    }
    if (!tracks.has(key)) tracks.set(key, []);
    tracks.get(key).push({ id, order: audience ? source.index : Number(time), before, after });
  }
  for (const [key, rows] of tracks) {
    rows.sort((a, b) => a.order - b.order);
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1], next = rows[i];
      const where = `「${key}」第 ${prev.id} 場 → 第 ${next.id} 場`;
      if (prev.order === next.order) {
        err(where, '同一項時序重複，請合併同一刻的狀態或區分先後');
      } else if (prev.after !== next.before) {
        err(where, `前次離場「${prev.after}」接不上本次進場「${next.before}」；核對原稿、時序或中間的轉變`);
      }
    }
  }
}
