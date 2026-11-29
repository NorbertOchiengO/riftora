/**
 * Merge the built-in shop products with rows from public.products.
 * - A published row overrides the built-in product with the same id (name,
 *   price, category, image, alt) and adds stock/description.
 * - A published row with a new id adds a product.
 * - A row that is not published (draft/archived) hides the built-in product
 *   of that id; `hiddenIds` carries those ids for visitors who cannot read
 *   unpublished rows.
 * - Built-in products with no row stay live exactly as before.
 * `stock` is null when stock is not tracked.
 */
export function mergeProducts(builtIn, rows, hiddenIds = []) {
  const hidden = new Set(hiddenIds);
  const byRow = new Map();
  for (const r of rows ?? []) {
    if (r.status === "published") byRow.set(r.id, r);
    else hidden.add(r.id);
  }
  const out = [];
  for (const p of builtIn) {
    if (hidden.has(p.id) && !byRow.has(p.id)) continue;
    const r = byRow.get(p.id);
    out.push(r ? fromRow(r, p) : { ...p, stock: null, description: null, soldOut: false });
  }
  const known = new Set(builtIn.map((p) => p.id));
  const added = [...byRow.values()].filter((r) => !known.has(r.id));
  added.sort((a, b) => (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9) || String(a.name).localeCompare(String(b.name)));
  for (const r of added) out.push(fromRow(r, null));
  return out;
}

function fromRow(r, base) {
  const stock = r.stock === null || r.stock === undefined ? null : Number(r.stock);
  const name = r.name || base?.name || r.id;
  return {
    id: r.id,
    categoryId: r.category_id || base?.categoryId,
    name,
    price: r.price !== null && r.price !== undefined ? Number(r.price) : base?.price,
    image: r.image_url || base?.image || null,
    alt: r.image_alt || base?.alt || name,
    description: r.description || null,
    stock,
    soldOut: stock !== null && stock <= 0,
  };
}
