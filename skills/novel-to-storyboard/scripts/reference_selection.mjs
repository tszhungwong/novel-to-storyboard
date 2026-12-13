/** Select optional guides by importance, retaining original order for prompt numbering. */
export function selectReferences(entries, roles, limit) {
  if (limit == null || entries.length <= limit) return entries;
  const optional = entries.filter(entry => roles?.[entry.label]?.optional === true);
  if (!optional.length) return entries;
  const slots = Math.max(0, limit - (entries.length - optional.length));
  const rank = entry => roles[entry.label].priority ?? 0;
  const chosen = new Set(optional.sort((a, b) => rank(b) - rank(a)).slice(0, slots));
  return entries.filter(entry => roles?.[entry.label]?.optional !== true || chosen.has(entry));
}

/** Index final task IDs, not prompt substrings or the number of times a group appears in the UI. */
export function assetUsageIndex(tasks, merges, declared, postImages) {
  const usage = new Map();
  for (const t of tasks) {
    if (!['asset', 'setup', 'first_frame', 'last_frame', 'keyframe'].includes(t.stage) ||
        (t.media && t.media !== 'image')) continue;
    usage.set(t.id, {
      mode: postImages.has(t.id) ? 'post' : declared[t.id] || null,
      shots: [], merges: [], consumers: [], optional: [],
    });
  }
  const append = (a, id) => { if (id && !a.includes(id)) a.push(id); };
  const problems = [];
  for (const [id, mode] of Object.entries(declared)) {
    if (!usage.has(id) || !['image', 'text', 'post', 'spare'].includes(mode) ||
        (postImages.has(id) && mode !== 'post')) {
      problems.push(id + ' 請核對圖片任務 ID 與用途 image、text、post、spare；後製設計圖只可用 post');
    }
  }
  for (const task of tasks) {
    for (const { taskId } of task.inputs) {
      const row = usage.get(taskId);
      if (!row) continue;
      if (task.stage !== 'video') {
        append(row.consumers, task.id);
        continue;
      }
      if (row.mode && row.mode !== 'image') {
        problems.push(task.id + ' 引用 ' + taskId + '，與用途 ' + row.mode + ' 衝突，請核對送件素材');
      }
      if (task.mergeId) append(row.merges, task.mergeId);
      else append(row.shots, task.shotId);
    }
    for (const { taskId } of task.optionalReferences || []) {
      if (usage.has(taskId)) append(usage.get(taskId).optional, task.id);
    }
  }
  // Compare the actual group inputs against reference-mode shot inputs after resolving aliases.
  const byShot = new Map(tasks.filter(t => t.stage === 'video' && t.shotId).map(t => [t.shotId, t]));
  for (const group of merges) {
    for (const { id } of group.shots) {
      const video = byShot.get(id);
      if (video?.kind !== 'video_t2v') continue;
      for (const { taskId } of video.inputs) {
        const row = usage.get(taskId);
        if (row && taskId.startsWith('asset:') && !row.merges.includes(group.id)) {
          problems.push(group.id + ' 合併後缺少 ' + id + ' 的參考圖 ' + taskId);
        }
      }
    }
  }
  for (const [id, row] of usage) {
    row.count = row.shots.length + row.merges.length;
    if (!row.mode) row.mode = row.count ? 'image' : row.consumers.length ? 'source' :
      row.optional.length ? 'optional' : 'unassigned';
    if (row.mode === 'image' && !row.count && !row.consumers.length && !row.optional.length) {
      problems.push(id + ' 指定圖片參考但沒有使用者，請在對應鏡頭或合併段掛圖');
    }
  }
  return { usage: Object.fromEntries(usage), problems };
}
