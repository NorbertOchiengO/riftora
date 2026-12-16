/** { categoryId: number of listed experiences } */
export function countByCategory(experiences) {
  const out = {};
  for (const e of experiences) if (e.categoryId) out[e.categoryId] = (out[e.categoryId] ?? 0) + 1;
  return out;
}
