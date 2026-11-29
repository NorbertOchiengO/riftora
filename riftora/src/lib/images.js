// Helper to build Pexels image URLs at a chosen width while keeping the
// on-theme stock photography used as placeholder brand visuals.
export function px(id, { w = 1600, h } = {}) {
  const base = `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;
  return h ? `${base}&h=${h}&fit=crop` : base;
}
