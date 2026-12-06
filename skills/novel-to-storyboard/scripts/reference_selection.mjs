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
