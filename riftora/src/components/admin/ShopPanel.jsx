import { useMemo, useRef, useState } from "react";
import { CreditCard, ImagePlus, Package, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { callStaffFunction } from "../../lib/opsApi.js";
import { products as builtIn, shopCategories, formatKES } from "../../data/products.js";
import { removeMedia, uploadProductImage, pathFromUrl } from "../../lib/mediaUpload.js";
import { SafeImage } from "../SafeImage.jsx";
import {
  Btn, ConfirmDialog, EmptyState, FormField, Modal, Notice, PageHeader, Pagination, Pills, SearchInput, Spinner, StatusBadge,
  TableWrap, fmtDateTime, inputCls, likeSafe, td, th, useDebounced, usePaged, useRows, useToast,
} from "./ui.jsx";

const PRODUCT_COLUMNS = "id, status, name, category_id, description, price, currency, stock, image_url, poster_path, image_alt, sort_order, updated_at";
const catName = (id) => shopCategories.find((c) => c.id === id)?.name ?? "—";
const slugify = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Shop management: products (add, edit, archive) and orders (view, fulfil). */
export function ShopPanel() {
  const [tab, setTab] = useState("products");
  return (
    <section className="space-y-4">
      <PageHeader title="Shop" subtitle="Manage the products customers can buy and follow their orders. Payments are recorded automatically and cannot be edited here." />
      <Pills label="Shop section" value={tab} onChange={setTab} options={[{ value: "products", label: "Products" }, { value: "orders", label: "Orders" }, { value: "payments", label: "Payments" }]} />
      {tab === "products" ? <Products /> : tab === "orders" ? <Orders /> : <Payments />}
    </section>
  );
}

/* ----------------------------------------------------------------- products */
const FILTERS = ["all", "published", "draft", "archived", "built-in"];

function Products() {
  const toast = useToast();
  const { rows, error, reload } = useRows(() => supabase.from("products").select(PRODUCT_COLUMNS).order("created_at", { ascending: false }));
  const [filter, setFilter] = useState("all");
  const [cat, setCat] = useState("all");
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState(null); // { row, builtIn } | { row:null } for new
  const [page, setPage] = useState(1);
  const PAGE = 12;

  const list = useMemo(() => {
    if (!rows) return null;
    const ids = new Set(rows.map((r) => r.id));
    const rowItems = rows.map((r) => ({ key: r.id, id: r.id, status: r.status, name: r.name || builtIn.find((b) => b.id === r.id)?.name || r.id, categoryId: r.category_id || builtIn.find((b) => b.id === r.id)?.categoryId, price: r.price, stock: r.stock, image: r.image_url || builtIn.find((b) => b.id === r.id)?.image, row: r, builtIn: builtIn.find((b) => b.id === r.id) ?? null }));
    const bi = builtIn.filter((b) => !ids.has(b.id)).map((b) => ({ key: b.id, id: b.id, status: "built-in", name: b.name, categoryId: b.categoryId, price: b.price, stock: null, image: b.image, row: null, builtIn: b }));
    return [...rowItems, ...bi];
  }, [rows]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (list ?? []).filter((p) => (filter === "all" || p.status === filter) && (cat === "all" || p.categoryId === cat) && (!q || p.name.toLowerCase().includes(q) || p.id.includes(q)));
  }, [list, filter, cat, search]);
  const pageRows = shown.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="max-w-md flex-1" value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Product name" label="Search products" />
        <label className="text-sm font-semibold text-forest-800">
          <span className="sr-only">Category</span>
          <select aria-label="Filter by category" className={inputCls(false)} value={cat} onChange={(e) => { setCat(e.target.value); setPage(1); }}>
            <option value="all">All categories</option>
            {shopCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <Btn tone="gold" onClick={() => setEdit({ row: null, builtIn: null })}><Plus size={16} aria-hidden="true" /> Add product</Btn>
      </div>
      <Pills label="Filter by status" value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={FILTERS.map((f) => ({ value: f, label: f }))} />
      <p className="text-xs text-forest-700">“Built-in” products come with the site and are live until you bring them into the dashboard. Removing a product archives it: nothing is ever deleted.</p>
      {error && <Notice tone="error">{error}</Notice>}
      {!list && !error && <Spinner />}
      {list && shown.length === 0 && <EmptyState icon={Package} title="No products match">Try another filter, or add a product.</EmptyState>}
      {pageRows.length > 0 && (
        <TableWrap label="Products">
            <thead><tr><th className={th}>Product</th><th className={th}>Category</th><th className={th}>Price</th><th className={th}>Stock</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-forest-800/10">
              {pageRows.map((p) => (
                <tr key={p.key}>
                  <td className={td}>
                    <div className="flex items-center gap-3">
                      <SafeImage src={p.image} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-sand-300 object-cover" />
                      <span className="min-w-0 font-semibold">{p.name}</span>
                    </div>
                  </td>
                  <td className={td}>{catName(p.categoryId)}</td>
                  <td className={`${td} tabular-nums`}>{p.price != null ? formatKES(Number(p.price)) : "—"}</td>
                  <td className={`${td} tabular-nums`}>{p.stock == null ? <span className="text-forest-700">Not tracked</span> : p.stock === 0 ? <span className="font-semibold text-clay-700">Sold out</span> : p.stock}</td>
                  <td className={td}><StatusBadge status={p.status} /></td>
                  <td className={td}><Btn tone="quiet" size="sm" onClick={() => setEdit({ row: p.row, builtIn: p.builtIn })} aria-label={`${p.status === "built-in" ? "Bring into dashboard" : "Edit"} ${p.name}`}>{p.status === "built-in" ? "Manage" : "Edit"}</Btn></td>
                </tr>
              ))}
            </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={PAGE} total={shown.length} onPage={setPage} />
      {edit && <ProductEditor key={edit.row?.id ?? edit.builtIn?.id ?? "new"} {...edit} existingIds={new Set((rows ?? []).map((r) => r.id))} onClose={() => setEdit(null)} onSaved={(msg) => { toast.success(msg); setEdit(null); reload(); }} />}
    </div>
  );
}

function ProductEditor({ row, builtIn: base, existingIds, onClose, onSaved }) {
  const isNew = !row && !base;
  const fromBuiltIn = !row && !!base;
  const [f, setF] = useState(() => ({
    id: row?.id ?? base?.id ?? "",
    name: row?.name ?? base?.name ?? "",
    category_id: row?.category_id ?? base?.categoryId ?? "",
    price: row?.price ?? base?.price ?? "",
    stock: row?.stock ?? "",
    description: row?.description ?? "",
    image_url: row?.image_url ?? "",
    image_alt: row?.image_alt ?? base?.alt ?? "",
    sort_order: row?.sort_order ?? "",
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [progress, setProgress] = useState(null);
  const [imgError, setImgError] = useState(null);
  const track = useRef({ uploaded: [], replaced: [] });
  const fileRef = useRef(null);
  const idEditable = isNew;
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => ({ ...p, [k]: undefined })); };
  const effectiveId = idEditable ? (f.id || slugify(f.name)) : f.id;
  const status = row?.status ?? (fromBuiltIn ? "built-in" : "draft");

  function validate(forPublish) {
    const e = {};
    if (!f.name.trim()) e.name = "Enter a product name.";
    else if (f.name.trim().length > 160) e.name = "Keep the name under 160 characters.";
    if (!ID_RE.test(effectiveId) || effectiveId.length > 80) e.id = "Use lower-case letters, numbers and single hyphens.";
    else if (idEditable && existingIds.has(effectiveId)) e.id = "A product with this ID already exists.";
    const price = f.price === "" ? null : Number(f.price);
    if (price === null) { if (forPublish) e.price = "A price is required before publishing."; }
    else if (!Number.isFinite(price) || price <= 0 || price >= 10000000) e.price = "Enter a price above 0 in KES.";
    if (forPublish && !f.category_id) e.category_id = "Choose a category before publishing.";
    if (f.stock !== "" && (!/^\d{1,6}$/.test(String(f.stock)) || Number(f.stock) > 100000)) e.stock = "Whole number from 0 to 100000, or leave blank if you don't track stock.";
    if (f.description.length > 2000) e.description = "Keep the description under 2000 characters.";
    if (f.image_alt.length > 200) e.image_alt = "Keep the image description under 200 characters.";
    if (f.sort_order !== "" && !/^-?\d{1,6}$/.test(String(f.sort_order))) e.sort_order = "Whole number, or leave blank.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  const body = () => ({
    name: f.name.trim(),
    category_id: f.category_id || null,
    price: f.price === "" ? null : Number(f.price),
    currency: "KES",
    stock: f.stock === "" ? null : Number(f.stock),
    description: f.description.trim() || null,
    image_url: f.image_url || null,
    poster_path: pathFromUrl(f.image_url),
    image_alt: f.image_alt.trim() || null,
    sort_order: f.sort_order === "" ? null : Number(f.sort_order),
  });

  async function cleanupReplaced() { for (const p of track.current.replaced) await removeMedia(p); }
  async function discardUploads() { for (const p of track.current.uploaded) await removeMedia(p); }
  async function close() { await discardUploads(); onClose(); }

  /** nextStatus: null keeps the current status. */
  async function save(nextStatus, okMessage) {
    const target = nextStatus ?? (status === "built-in" ? "published" : status);
    if (!validate(target === "published")) { setConfirm(null); return; }
    setBusy(true); setFormError(null);
    const payload = body();
    let error;
    if (row) ({ error } = await supabase.from("products").update({ ...payload, ...(nextStatus ? { status: nextStatus } : {}) }).eq("id", row.id));
    else ({ error } = await supabase.from("products").insert({ id: effectiveId, status: target, ...payload }));
    setBusy(false); setConfirm(null);
    if (error) { setFormError(error.message?.includes("required before publishing") ? "A name, a price and a category are required before publishing." : "Couldn't save. Check the fields and your permission, then try again."); return; }
    await cleanupReplaced();
    track.current = { uploaded: [], replaced: [] };
    onSaved(okMessage);
  }

  async function onFile(ev) {
    const file = ev.target.files?.[0]; ev.target.value = "";
    if (!file) return;
    if (!ID_RE.test(effectiveId)) { setImgError("Enter a product name first; it creates the product's ID."); return; }
    setImgError(null);
    const res = await uploadProductImage(effectiveId, file, setProgress);
    setProgress(null);
    if (res.error) { setImgError(res.error); return; }
    track.current.uploaded.push(res.path);
    const old = pathFromUrl(f.image_url); if (old) track.current.replaced.push(old);
    set("image_url", res.url);
  }
  function dropImage() { const old = pathFromUrl(f.image_url); if (old) track.current.replaced.push(old); set("image_url", ""); }

  const err = (k) => errors[k];
  const title = isNew ? "Add product" : fromBuiltIn ? `Bring “${base.name}” into the dashboard` : `Edit product`;
  const actions = [];
  if (status === "draft") actions.push({ label: "Publish", tone: "gold", to: "published", msg: "Product published." });
  if (status === "published") actions.push({ label: "Unpublish", tone: "quiet", to: "draft", msg: "Product unpublished (saved as a draft)." }, { label: "Archive (remove)", tone: "clay", to: "archived", msg: "Product archived." });
  if (status === "draft" && row) actions.push({ label: "Archive (remove)", tone: "clay", to: "archived", msg: "Product archived." });
  if (fromBuiltIn) actions.push({ label: "Remove from shop (archive)", tone: "clay", to: "archived", msg: "Product removed from the shop (archived)." });
  if (status === "archived") actions.push({ label: "Restore as draft", tone: "quiet", to: "draft", msg: "Product restored as a draft." });

  return (
    <>
      <Modal open onClose={close} title={title} size="lg" labelledBy="product-title"
        footer={<>
          <Btn tone="quiet" onClick={close} disabled={busy}>Cancel</Btn>
          {actions.map((a) => <Btn key={a.label} tone={a.tone} disabled={busy} onClick={() => (a.tone === "clay" ? setConfirm(a) : save(a.to, a.msg))}>{a.label}</Btn>)}
          <Btn tone="forest" loading={busy} onClick={() => save(null, isNew ? "Draft saved." : fromBuiltIn ? "Product is now managed here and stays live." : "Changes saved.")}>{isNew ? "Save as draft" : fromBuiltIn ? "Save and keep live" : "Save changes"}</Btn>
        </>}>
        <div className="space-y-5">
          {fromBuiltIn && <Notice tone="info">This product comes with the site and is live now. Saving creates a dashboard record with the same ID that keeps it live and lets you change its price, stock and image.</Notice>}
          {formError && <Notice tone="error">{formError}</Notice>}
          <div className="flex items-center gap-2 text-sm text-forest-800">Status: <StatusBadge status={status} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="p-name" label="Name" required error={err("name")}>
              <input id="p-name" className={inputCls(!!err("name"))} value={f.name} maxLength={160} onChange={(e) => set("name", e.target.value)} aria-invalid={!!err("name")} />
            </FormField>
            <FormField id="p-id" label="ID" error={err("id")} hint={idEditable ? "Created from the name; cannot be changed later." : "Fixed once created."}>
              <input id="p-id" className={inputCls(!!err("id"))} value={f.id} placeholder={slugify(f.name)} disabled={!idEditable} onChange={(e) => set("id", e.target.value)} aria-invalid={!!err("id")} />
            </FormField>
            <FormField id="p-cat" label="Category" error={err("category_id")} hint="Required to publish.">
              <select id="p-cat" className={inputCls(!!err("category_id"))} value={f.category_id} onChange={(e) => set("category_id", e.target.value)}>
                <option value="">Choose…</option>
                {shopCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </FormField>
            <FormField id="p-price" label="Price (KES)" error={err("price")} hint="Required to publish. Customers are always charged this price.">
              <input id="p-price" inputMode="decimal" className={inputCls(!!err("price"))} value={f.price} onChange={(e) => set("price", e.target.value)} aria-invalid={!!err("price")} />
            </FormField>
            <FormField id="p-stock" label="Stock on hand" error={err("stock")} hint="Leave blank if you don't track stock. Paid orders reduce it automatically; 0 shows “Sold out”.">
              <input id="p-stock" inputMode="numeric" className={inputCls(!!err("stock"))} value={f.stock} onChange={(e) => set("stock", e.target.value)} aria-invalid={!!err("stock")} />
            </FormField>
            <FormField id="p-sort" label="Display order" error={err("sort_order")} hint="Optional. Smaller numbers appear first among added products.">
              <input id="p-sort" inputMode="numeric" className={inputCls(!!err("sort_order"))} value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
            </FormField>
          </div>
          <FormField id="p-desc" label="Description" error={err("description")} hint="Optional, up to 2000 characters.">
            <textarea id="p-desc" rows={3} className={inputCls(!!err("description"))} value={f.description} onChange={(e) => set("description", e.target.value)} />
          </FormField>
          <div>
            <p className="mb-2 text-sm font-semibold text-forest-800">Product image</p>
            <div className="flex flex-wrap items-start gap-4">
              <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-forest-800/10"><SafeImage src={f.image_url || base?.image} alt={f.image_alt || "Product preview"} className="h-full w-full object-cover" /></div>
              <div className="min-w-0 flex-1 space-y-3">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} className="sr-only" aria-label="Choose product image" tabIndex={-1} />
                <div className="flex flex-wrap gap-2">
                  <Btn tone="quiet" size="sm" disabled={progress !== null} onClick={() => fileRef.current?.click()}><ImagePlus size={15} aria-hidden="true" /> {f.image_url ? "Replace image" : "Upload image"}</Btn>
                  {f.image_url && <Btn tone="quiet" size="sm" onClick={dropImage}><Trash2 size={15} aria-hidden="true" /> Remove</Btn>}
                </div>
                {progress !== null && <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress" className="h-2 overflow-hidden rounded-full bg-forest-800/10"><div className="h-full rounded-full bg-gold-400" style={{ width: `${progress}%` }} /></div>}
                {imgError && <p role="alert" className="text-sm font-medium text-clay-700">{imgError}</p>}
                <FormField id="p-alt" label="Image description (for screen readers)" error={err("image_alt")}>
                  <input id="p-alt" className={inputCls(!!err("image_alt"))} value={f.image_alt} maxLength={200} onChange={(e) => set("image_alt", e.target.value)} />
                </FormField>
                <p className="text-xs text-forest-700">JPG, PNG or WebP. Large images are resized and compressed automatically. Without an upload, a built-in product keeps its current image.</p>
              </div>
            </div>
          </div>
        </div>
      </Modal>
      <ConfirmDialog open={!!confirm} title="Archive this product?" tone="clay" busy={busy} confirmLabel="Archive" onCancel={() => setConfirm(null)} onConfirm={() => save(confirm.to, confirm.msg)}>
        <p>It will disappear from the shop straight away. Past orders keep their record, and you can restore it later.</p>
      </ConfirmDialog>
    </>
  );
}


/* ----------------------------------------------------------------- payments */
// Every payment attempt, including ones that never went through. Read-only.
const PAYMENT_STATUS = { initiated: "awaiting_payment", succeeded: "paid", failed: "payment_failed", cancelled: "payment_failed" };
const PAYMENT_FILTERS = [["all", "All"], ["initiated", "Pending"], ["succeeded", "Paid"], ["failed", "Failed"]];
const PAYMENT_COLUMNS = "id, order_id, provider, status, amount, currency, provider_ref, receipt, result_code, result_desc, created_at, shop_orders(reference, customer_name, customer_email)";

function Payments() {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const [opening, setOpening] = useState(false);
  const [err, setErr] = useState(null);
  const debounced = useDebounced(search);
  const { rows, total, error, loading, page, pageSize, setPage, reload } = usePaged(async (from, to) => {
    let q = supabase.from("payments").select(PAYMENT_COLUMNS, { count: "exact" });
    if (filter === "failed") q = q.in("status", ["failed", "cancelled"]);
    else if (filter !== "all") q = q.eq("status", filter);
    const s = likeSafe(debounced);
    if (s) {
      const { data: ords } = await supabase.from("shop_orders").select("id").ilike("reference", `%${s}%`).limit(50);
      const ids = (ords ?? []).map((o) => o.id);
      q = q.or([`provider_ref.ilike.%${s}%`, `receipt.ilike.%${s}%`, ids.length ? `order_id.in.(${ids.join(",")})` : null].filter(Boolean).join(","));
    }
    return q.order("created_at", { ascending: false }).range(from, to);
  }, [filter, debounced], 15);
  const { rows: claims } = useRows(() => supabase.from("payment_claims").select("order_id, code").eq("status", "pending"), [rows?.length, page]);
  const codeFor = (orderId) => (claims ?? []).filter((c) => c.order_id === orderId).map((c) => c.code).join(", ");

  async function openOrder(orderId) {
    setOpening(true); setErr(null);
    const { data, error: e } = await supabase.from("shop_orders").select(ORDER_COLUMNS).eq("id", orderId).maybeSingle();
    setOpening(false);
    if (e || !data) { setErr("Couldn't open that order. Try again."); return; }
    setOpen(data);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="max-w-md flex-1" value={search} onChange={setSearch} placeholder="Order number or transaction ID" label="Search payments" />
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
      </div>
      <Pills label="Filter by payment status" value={filter} onChange={setFilter} options={PAYMENT_FILTERS.map(([value, label]) => ({ value, label }))} />
      <p className="text-sm text-forest-700">Every attempt is listed, including ones that did not go through. Pending means the customer has not completed it yet, or it is waiting for you to check a code they entered.</p>
      {(error || err) && <Notice tone="error">{error || err}</Notice>}
      {loading && !rows && <Spinner />}
      {rows?.length === 0 && <EmptyState icon={CreditCard} title="No payments here yet">Payment attempts appear when a customer pays at checkout. Nothing is invented.</EmptyState>}
      {rows?.length > 0 && (
        <TableWrap label="Payments">
          <thead><tr><th className={th}>Date</th><th className={th}>Order no.</th><th className={th}>Customer</th><th className={th}>Method</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Transaction ID</th><th className={th}>Transaction message</th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {rows.map((p) => {
              const code = codeFor(p.order_id);
              return (
                <tr key={p.id}>
                  <td className={td}>{fmtDateTime(p.created_at)}</td>
                  <td className={td}><button type="button" disabled={opening} onClick={() => openOrder(p.order_id)} className="font-semibold text-forest-800 underline-offset-2 hover:underline">{p.shop_orders?.reference ?? "—"}</button></td>
                  <td className={td}><span className="block font-semibold">{p.shop_orders?.customer_name ?? "—"}</span><span className="block text-xs text-forest-700">{p.shop_orders?.customer_email}</span></td>
                  <td className={td}>{p.provider === "mpesa" ? "M-Pesa" : "Card (Stripe)"}</td>
                  <td className={`${td} tabular-nums`}>{formatKES(Number(p.amount))}</td>
                  <td className={td}><StatusBadge status={PAYMENT_STATUS[p.status] ?? p.status} />{code && <span className="mt-1 block text-xs font-semibold text-clay-700">Code entered: {code}</span>}</td>
                  <td className={`${td} font-mono text-xs`}>{p.receipt || p.provider_ref || "—"}</td>
                  <td className={`${td} max-w-xs text-xs text-forest-700`}>{p.result_desc ? <span title={p.result_desc}>{p.result_code ? `${p.result_code}: ` : ""}{p.result_desc}</span> : p.status === "initiated" ? "Waiting for the customer" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
      {open && <OrderModal order={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------- orders */
const PAY_FILTERS = ["all", "paid", "awaiting_payment", "payment_failed"];
const FULFIL = ["new", "packed", "dispatched", "delivered", "cancelled"];
const ORDER_COLUMNS = "id, reference, status, fulfilment_status, customer_name, customer_email, customer_phone, delivery_note, subtotal, currency, payment_method, staff_note, created_at, paid_at";

function Orders() {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const debounced = useDebounced(search);
  const { rows, total, error, loading, page, pageSize, setPage, reload } = usePaged((from, to) => {
    let q = supabase.from("shop_orders").select(ORDER_COLUMNS, { count: "exact" });
    if (filter !== "all") q = q.eq("status", filter);
    const s = likeSafe(debounced);
    if (s) q = q.or(`reference.ilike.%${s}%,customer_name.ilike.%${s}%,customer_email.ilike.%${s}%`);
    return q.order("created_at", { ascending: false }).range(from, to);
  }, [filter, debounced], 15);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="max-w-md flex-1" value={search} onChange={setSearch} placeholder="Reference, name or email" label="Search orders" />
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
      </div>
      <Pills label="Filter by payment" value={filter} onChange={setFilter} options={PAY_FILTERS.map((f) => ({ value: f, label: f.replace(/_/g, " ") }))} />
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !rows && <Spinner />}
      {rows?.length === 0 && <EmptyState icon={ShoppingBag} title="No orders here yet">Orders appear after a customer starts checkout. Only real checkouts are listed; none are invented.</EmptyState>}
      {rows?.length > 0 && (
        <TableWrap label="Orders">
            <thead><tr><th className={th}>Reference</th><th className={th}>Customer</th><th className={th}>Total</th><th className={th}>Paid with</th><th className={th}>Payment</th><th className={th}>Fulfilment</th><th className={th}>Placed</th></tr></thead>
            <tbody className="divide-y divide-forest-800/10">
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className={td}><button type="button" onClick={() => setOpen(o)} className="font-semibold text-forest-800 underline-offset-2 hover:underline">{o.reference}</button></td>
                  <td className={td}><span className="block font-semibold">{o.customer_name}</span><span className="block text-xs text-forest-700">{o.customer_email}</span></td>
                  <td className={`${td} tabular-nums`}>{formatKES(Number(o.subtotal))}</td>
                  <td className={td}>{o.payment_method === "mpesa" ? "M-Pesa" : "Card"}</td>
                  <td className={td}><StatusBadge status={o.status} /></td>
                  <td className={td}>{o.status === "paid" ? <StatusBadge status={o.fulfilment_status} /> : <span className="text-forest-700">—</span>}</td>
                  <td className={td}>{fmtDateTime(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
      {open && <OrderModal order={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function OrderModal({ order, onClose, onSaved }) {
  const toast = useToast();
  const { rows: items } = useRows(() => supabase.from("shop_order_items").select("id, product_id, name, unit_price, qty").eq("order_id", order.id), [order.id]);
  const { rows: payments } = useRows(() => supabase.from("payments").select("id, provider, status, amount, currency, receipt, result_desc, created_at").eq("order_id", order.id).order("created_at"), [order.id]);
  const { rows: claims, reload: reloadClaims } = useRows(() => supabase.from("payment_claims").select("id, code, status, created_at").eq("order_id", order.id).order("created_at"), [order.id]);
  const [reviewing, setReviewing] = useState(null);
  async function review(claim, approve) {
    setReviewing(claim.id); setErr(null);
    const { error } = await supabase.rpc("review_payment_claim", { p_claim: claim.id, p_approve: approve });
    if (error) { setReviewing(null); setErr("Couldn't update that code. Check your permission and try again."); return; }
    if (approve) {
      const r = await callStaffFunction("order-notify", { orderId: order.id }).catch(() => null);
      toast.success(r?.ok === false ? "Marked paid. The confirmation email could not be sent." : "Marked paid. The customer has been emailed.");
    } else toast.success("Code rejected.");
    setReviewing(null); reloadClaims(); onSaved();
  }
  const [manual, setManual] = useState({ open: false, ref: "", note: "", busy: false });
  async function confirmManually() {
    setManual((m) => ({ ...m, busy: true })); setErr(null);
    const { error } = await supabase.rpc("staff_mark_order_paid", { p_order: order.id, p_reference: manual.ref, p_note: manual.note });
    if (error) { setManual((m) => ({ ...m, busy: false })); setErr(error.message?.replace(/^.*?:\s*/, "") || "Couldn't confirm this payment."); return; }
    const r = await callStaffFunction("order-notify", { orderId: order.id }).catch(() => null);
    toast.success(r?.ok === false ? "Marked paid. The confirmation email could not be sent." : "Marked paid. The customer has been emailed.");
    onSaved();
  }
  const [fulfil, setFulfil] = useState(order.fulfilment_status);
  const [note, setNote] = useState(order.staff_note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const paid = order.status === "paid";
  async function save() {
    setBusy(true); setErr(null);
    const patch = { staff_note: note.trim() || null };
    if (fulfil !== order.fulfilment_status) patch.fulfilment_status = fulfil;
    const { error } = await supabase.from("shop_orders").update(patch).eq("id", order.id);
    setBusy(false);
    if (error) { setErr(error.message?.includes("must be paid") ? "An order must be paid before it can be packed, dispatched or delivered." : "Couldn't save. Check your permission and try again."); return; }
    toast.success("Order updated.");
    onSaved();
  }
  return (
    <Modal open onClose={onClose} title={`Order ${order.reference}`} size="lg" labelledBy="order-title"
      footer={<><Btn tone="quiet" onClick={onClose} disabled={busy}>Close</Btn><Btn tone="forest" loading={busy} onClick={save}>Save</Btn></>}>
      <div className="space-y-5 text-sm text-forest-900">
        {err && <Notice tone="error">{err}</Notice>}
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={order.status} />{paid && <StatusBadge status={order.fulfilment_status} />}<span className="text-forest-700">Placed {fmtDateTime(order.created_at)}{order.paid_at ? ` · paid ${fmtDateTime(order.paid_at)}` : ""}</span></div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="font-semibold">Customer</dt><dd>{order.customer_name}<br />{order.customer_email}{order.customer_phone && <><br />{order.customer_phone}</>}</dd></div>
          <div><dt className="font-semibold">Delivery notes</dt><dd className="whitespace-pre-wrap">{order.delivery_note || <span className="text-forest-700">None given</span>}</dd></div>
        </dl>
        <div>
          <p className="mb-1 font-semibold">Items</p>
          {!items ? <Spinner /> : (
            <ul className="divide-y divide-forest-800/10 rounded-xl border border-forest-800/10">
              {items.map((i) => <li key={i.id} className="flex justify-between gap-3 px-3 py-2"><span>{i.qty} × {i.name}</span><span className="tabular-nums">{formatKES(i.qty * Number(i.unit_price))}</span></li>)}
              <li className="flex justify-between gap-3 px-3 py-2 font-bold"><span>Total</span><span className="tabular-nums">{formatKES(Number(order.subtotal))}</span></li>
            </ul>
          )}
        </div>
        <div>
          <p className="mb-1 font-semibold">Payment</p>
          {!payments ? <Spinner /> : payments.length === 0 ? <p className="text-forest-700">No payment attempt recorded.</p> : (
            <ul className="space-y-1">
              {payments.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-2"><StatusBadge status={p.status} /><span>{p.provider === "mpesa" ? "M-Pesa" : "Card (Stripe)"} · {formatKES(Number(p.amount))}</span>{p.receipt && <span className="text-forest-700">Receipt {p.receipt}</span>}{p.status !== "succeeded" && p.result_desc && <span className="text-forest-700">{p.result_desc}</span>}</li>)}
            </ul>
          )}
        </div>
        {!paid && (
          <div className="rounded-xl border border-gold-500/40 bg-gold-400/10 p-3">
            <p className="font-semibold">Payment received but this order has not updated?</p>
            {!manual.open ? (
              <>
                <p className="mt-1 text-xs text-forest-700">If you can see the money on your M-Pesa statement or Stripe dashboard, you can confirm it here. The action is recorded under your name.</p>
                <div className="mt-2"><Btn tone="forest" onClick={() => setManual((m) => ({ ...m, open: true }))}>Confirm payment manually</Btn></div>
              </>
            ) : (
              <div className="mt-2 space-y-3">
                <FormField id="m-ref" label={order.payment_method === "mpesa" ? "M-Pesa transaction ID" : "Stripe payment reference"} hint={`Check the amount is ${formatKES(Number(order.subtotal))} and the transaction ID is from your own statement.`}>
                  <input id="m-ref" className={inputCls} value={manual.ref} onChange={(e) => setManual((m) => ({ ...m, ref: e.target.value.toUpperCase() }))} maxLength={100} autoComplete="off" />
                </FormField>
                <FormField id="m-note" label="Note (optional)">
                  <input id="m-note" className={inputCls} value={manual.note} onChange={(e) => setManual((m) => ({ ...m, note: e.target.value }))} maxLength={200} placeholder="For example: seen on statement, customer called" />
                </FormField>
                <div className="flex gap-2">
                  <Btn tone="quiet" onClick={() => setManual({ open: false, ref: "", note: "", busy: false })}>Cancel</Btn>
                  <Btn tone="forest" loading={manual.busy} disabled={manual.ref.trim().length < 6} onClick={confirmManually}>Mark as paid</Btn>
                </div>
              </div>
            )}
          </div>
        )}
        {claims && claims.length > 0 && (
          <div>
            <p className="mb-1 font-semibold">M-Pesa codes entered by the customer</p>
            <ul className="space-y-2">
              {claims.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-forest-800/10 px-3 py-2">
                  <span className="font-mono tracking-wider">{c.code}</span><StatusBadge status={c.status} />
                  {c.status === "pending" && !paid && (
                    <span className="ml-auto flex gap-2">
                      <Btn tone="quiet" loading={reviewing === c.id} onClick={() => review(c, false)}>Reject</Btn>
                      <Btn tone="forest" loading={reviewing === c.id} onClick={() => review(c, true)}>Confirm payment</Btn>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-forest-700">Only confirm after you have found this code, with the right amount ({formatKES(Number(order.subtotal))}), in your M-Pesa statement.</p>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="o-fulfil" label="Fulfilment" hint={paid ? undefined : "Available once the order is paid."}>
            <select id="o-fulfil" className={inputCls(false)} value={fulfil} disabled={!paid} onChange={(e) => setFulfil(e.target.value)}>
              {FULFIL.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </FormField>
          <FormField id="o-note" label="Internal note">
            <textarea id="o-note" rows={3} maxLength={2000} className={inputCls(false)} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
