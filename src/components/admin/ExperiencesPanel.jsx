import { useEffect, useMemo, useRef, useState } from "react";
import { Compass, Eye, Plus } from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useSearchParams } from "../../lib/router.jsx";
import { useAuth } from "../../lib/auth.jsx";
import { experiences as builtIn, BOOKING_MODES } from "../../data/experiences.js";
import { categories } from "../../data/categories.js";
import { experienceFromRow, mergeExperience } from "../../lib/experienceMerge.js";
import { removeMedia } from "../../lib/mediaUpload.js";
import { ExperienceModal } from "../ExperienceModal.jsx";
import { SafeImage } from "../SafeImage.jsx";
import { MediaField } from "./MediaField.jsx";
import {
  Btn, ConfirmDialog, EmptyState, FormField, Modal, Notice, PageHeader, Pagination, Pills, SearchInput, Spinner, StatusBadge,
  TableWrap, inputCls, td, th, useRows, useToast,
} from "./ui.jsx";

// Only columns granted to the dashboard role (select * is refused by column grants).
const EXPERIENCE_COLUMNS =
  "id, slug, status, title, tagline, description, full_description, category, category_slug, booking_mode, is_active, duration_label, price_from, price_currency, price_note, pricing_unit, availability_note, available_from, available_to, min_group_size, max_group_size, sort_order, itinerary, gallery, hero_image, card_image, poster_path, poster_alt, destination, location, highlights, includes, excludes, important_info, published_at, updated_at";
const STATUS_FILTERS = ["all", "draft", "review", "published", "unpublished", "archived"];
const MODE_HELP = {
  enquiry: "Visitors can send an enquiry only.",
  booking: "Visitors can send a booking request (needs open dates in Availability).",
  both: "Visitors can enquire or send a booking request.",
};
const PAGE = 10;

const slugify = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const lines = (t) => String(t ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
const blank = (v) => (v === "" || v === null || v === undefined ? null : v);
const catName = (slug) => categories.find((c) => c.id === slug)?.name ?? null;

function toForm(merged, row) {
  const m = merged;
  return {
    id: m.id ?? "",
    slug: m.slug ?? m.id ?? "",
    title: m.title ?? "",
    category_slug: m.categoryId ?? "",
    tagline: m.tagline ?? "",
    description: m.description ?? "",
    full_description: m.fullDescription ?? "",
    destination: m.destination ?? "",
    location: m.location ?? "",
    duration_label: m.durationLabel ?? "",
    price_from: m.priceFrom ?? "",
    price_currency: m.priceCurrency ?? "",
    pricing_unit: m.pricingUnit ?? "",
    price_note: m.priceNote ?? "",
    booking_mode: m.bookingMode ?? "enquiry",
    availability_note: m.availabilityNote ?? "",
    available_from: m.availableFrom ?? "",
    available_to: m.availableTo ?? "",
    min_group_size: m.minGroupSize ?? "",
    max_group_size: m.maxGroupSize ?? "",
    sort_order: row?.sort_order ?? "",
    highlights: (m.highlights ?? []).join("\n"),
    includes: (m.includes ?? []).join("\n"),
    excludes: (m.excludes ?? []).join("\n"),
    important_info: m.importantInfo ?? "",
    itinerary: (m.itinerary ?? []).map((d) => ({ day: d.day ?? "", title: d.title ?? "", body: d.body ?? "" })),
    poster: row?.card_image ?? m.image ?? "",
    poster_path: row?.poster_path ?? "",
    poster_alt: m.alt ?? "",
    gallery: (m.gallery ?? []).map((g) => ({ src: g.src, alt: g.alt ?? "" })),
  };
}

function validate(f, isNew) {
  const e = {};
  if (!f.title.trim()) e.title = "Give the experience a title.";
  else if (f.title.length > 120) e.title = "Keep the title under 120 characters.";
  if (isNew && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id)) e.title = e.title ?? "The title needs letters or numbers (it becomes the ID).";
  if (f.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug)) e.slug = "Lowercase letters, numbers and single hyphens only.";
  if (f.description.length > 2000) e.description = "Keep the short description under 2000 characters.";
  if (f.tagline.length > 200) e.tagline = "Keep the tagline under 200 characters.";
  const price = blank(f.price_from);
  if (price !== null && (!Number.isFinite(Number(price)) || Number(price) < 0)) e.price_from = "Enter a price of 0 or more.";
  if (price !== null && !/^[A-Z]{3}$/.test(String(f.price_currency).trim())) e.price_currency = "A price needs a 3-letter currency code, e.g. KES.";
  if (price === null && String(f.price_currency).trim() && !/^[A-Z]{3}$/.test(String(f.price_currency).trim())) e.price_currency = "Use a 3-letter code, e.g. KES.";
  if (f.available_from && f.available_to && f.available_from > f.available_to) e.available_to = "End date must be on or after the start date.";
  for (const k of ["min_group_size", "max_group_size"]) {
    const v = blank(f[k]);
    if (v !== null && (!/^\d+$/.test(String(v)) || Number(v) < 1 || Number(v) > 500)) e[k] = "Whole number from 1 to 500.";
  }
  if (!e.min_group_size && !e.max_group_size && blank(f.min_group_size) !== null && blank(f.max_group_size) !== null && Number(f.min_group_size) > Number(f.max_group_size)) e.max_group_size = "Capacity must be at least the smallest group.";
  if (blank(f.sort_order) !== null && !/^-?\d+$/.test(String(f.sort_order))) e.sort_order = "Whole number.";
  if (lines(f.highlights).length > 20) e.highlights = "Up to 20 highlights.";
  if (lines(f.includes).length > 30) e.includes = "Up to 30 lines.";
  if (lines(f.excludes).length > 30) e.excludes = "Up to 30 lines.";
  if (f.important_info.length > 3000) e.important_info = "Keep this under 3000 characters.";
  if (f.full_description.length > 8000) e.full_description = "Keep the full description under 8000 characters.";
  if (f.itinerary.some((d) => (d.title.trim() || d.body.trim()) && (!d.day.trim() || !d.title.trim() || !d.body.trim()))) e.itinerary = "Each itinerary day needs a label, a title and a description.";
  if (f.gallery.some((g) => !g.alt.trim())) e.gallery = "Describe every gallery image (alt text) for accessibility.";
  return e;
}

function toRow(f) {
  const cat = blank(f.category_slug);
  const poster = blank(f.poster);
  return {
    id: f.id,
    slug: blank(f.slug.trim()),
    title: f.title.trim(),
    category: cat ? catName(cat) : null,
    category_slug: cat,
    tagline: blank(f.tagline.trim()),
    description: blank(f.description.trim()),
    full_description: blank(f.full_description.trim()),
    destination: blank(f.destination.trim()),
    location: blank(f.location.trim()),
    duration_label: blank(f.duration_label.trim()),
    price_from: blank(f.price_from),
    price_currency: blank(String(f.price_currency).trim()),
    pricing_unit: blank(f.pricing_unit.trim()),
    price_note: blank(f.price_note.trim()),
    booking_mode: f.booking_mode,
    availability_note: blank(f.availability_note.trim()),
    available_from: blank(f.available_from),
    available_to: blank(f.available_to),
    min_group_size: blank(f.min_group_size),
    max_group_size: blank(f.max_group_size),
    sort_order: blank(f.sort_order),
    highlights: lines(f.highlights),
    includes: lines(f.includes),
    excludes: lines(f.excludes),
    important_info: blank(f.important_info.trim()),
    itinerary: f.itinerary.filter((d) => d.title.trim()).map((d) => ({ day: d.day.trim(), title: d.title.trim(), body: d.body.trim() })),
    gallery: f.gallery.map((g) => ({ src: g.src, alt: g.alt.trim() })),
    hero_image: poster,
    card_image: poster,
    poster_path: blank(f.poster_path),
    poster_alt: blank(f.poster_alt.trim()),
  };
}

/** What the public site would build from this form (used by Preview). */
function previewFrom(f, base) {
  const row = { ...toRow(f), status: "published", is_active: true };
  return base ? mergeExperience(base, row) : experienceFromRow(row);
}

const ACTIONS = {
  draft: [{ to: "review", label: "Submit for review", tone: "forest", owner: false }],
  review: [{ to: "published", label: "Publish", tone: "gold", owner: true }, { to: "draft", label: "Back to draft", tone: "quiet", owner: false }],
  published: [{ to: "unpublished", label: "Unpublish", tone: "quiet", owner: true }, { to: "archived", label: "Archive", tone: "clay", owner: true }],
  unpublished: [{ to: "published", label: "Publish again", tone: "gold", owner: true }, { to: "archived", label: "Archive", tone: "clay", owner: true }],
  archived: [{ to: "draft", label: "Restore to draft", tone: "forest", owner: true }],
};
const CONFIRM = {
  published: "This makes the experience visible to everyone on the public site.",
  unpublished: "This removes the experience from the public site. Existing bookings and enquiries are kept.",
  archived: "This removes the experience from the public site and files it away. Nothing is deleted, and you can restore it later.",
};

export function ExperiencesPanel() {
  const auth = useAuth();
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState(STATUS_FILTERS.includes(params.get("f")) ? params.get("f") : "all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // { id|null }
  const [previewing, setPreviewing] = useState(null);
  const { rows, error, reload } = useRows(() => supabase.from("experiences").select(EXPERIENCE_COLUMNS));
  useEffect(() => { if (params.get("q") !== null) setSearch(params.get("q") ?? ""); if (STATUS_FILTERS.includes(params.get("f"))) setStatus(params.get("f")); }, [params]);
  useEffect(() => setPage(1), [search, cat, status]);

  const items = useMemo(() => {
    if (!rows) return [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out = builtIn.map((b) => {
      const row = byId.get(b.id) ?? null;
      const m = row ? mergeExperience(b, row) : b;
      return { id: b.id, base: b, row, merged: m, title: m.title, categoryId: m.categoryId, status: row ? row.status : "published", source: row ? "customised" : "built-in", image: m.image };
    });
    const ids = new Set(builtIn.map((b) => b.id));
    for (const r of rows) if (!ids.has(r.id)) {
      const m = experienceFromRow(r);
      out.push({ id: r.id, base: null, row: r, merged: m, title: m.title, categoryId: m.categoryId, status: r.status, source: "dashboard", image: m.image });
    }
    return out;
  }, [rows]);

  const shown = items.filter((i) =>
    (status === "all" || i.status === status) && (cat === "all" || i.categoryId === cat) &&
    (!search.trim() || `${i.title} ${i.id}`.toLowerCase().includes(search.trim().toLowerCase())));
  const pageRows = shown.slice((page - 1) * PAGE, page * PAGE);
  const countOf = (s) => items.filter((i) => s === "all" || i.status === s).length;
  const current = editing?.id ? items.find((i) => i.id === editing.id) : null;

  return (
    <section className="space-y-4">
      <PageHeader title="Experiences" subtitle="Create, edit and publish experiences. Only published experiences appear on the public site.">
        <Btn tone="quiet" onClick={reload}>Refresh</Btn>
        <Btn tone="gold" onClick={() => setEditing({ id: null })}><Plus size={16} aria-hidden="true" /> New experience</Btn>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="min-w-[14rem] flex-1 sm:max-w-sm" value={search} onChange={setSearch} placeholder="Search by title" label="Search experiences" />
        <label className="flex items-center gap-2 text-sm font-semibold text-forest-800">Category
          <select value={cat} onChange={(e) => setCat(e.target.value)} className={inputCls() + " !w-auto max-w-[16rem]"}>
            <option value="all">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      <Pills label="Filter by status" value={status} onChange={setStatus} options={STATUS_FILTERS.map((s) => ({ value: s, label: s, count: rows ? countOf(s) : undefined }))} />
      {error && <Notice tone="error">{error}</Notice>}
      {!error && rows === null && <Spinner />}
      {rows && shown.length === 0 && <EmptyState icon={Compass} title="No experiences match">Change the filters, or create a new experience.</EmptyState>}
      {pageRows.length > 0 && (
        <TableWrap label="Experiences">
          <thead><tr><th className={th}>Experience</th><th className={th}>Category</th><th className={th}>Status</th><th className={th}>Booking</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-forest-800/10">
            {pageRows.map((i) => (
              <tr key={i.id}>
                <td className={td + " min-w-[14rem]"}>
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-forest-800/10"><SafeImage src={i.image} alt="" className="h-full w-full object-cover" /></div>
                    <div className="min-w-0"><p className="truncate font-semibold">{i.title}</p><p className="text-xs text-forest-700">{i.source}</p></div>
                  </div>
                </td>
                <td className={td}>{catName(i.categoryId) ?? "—"}</td>
                <td className={td}><StatusBadge status={i.status} /></td>
                <td className={td + " capitalize"}>{i.merged.bookingMode === "both" ? "Enquiry + request" : i.merged.bookingMode === "booking" ? "Booking request" : "Enquiry"}</td>
                <td className={td}>
                  <div className="flex gap-2">
                    <Btn tone="quiet" size="sm" onClick={() => setPreviewing(i.merged)} aria-label={`Preview ${i.title}`}><Eye size={14} aria-hidden="true" /> Preview</Btn>
                    <Btn tone="quiet" size="sm" onClick={() => setEditing({ id: i.id })} aria-label={`Edit ${i.title}`}>Edit</Btn>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={PAGE} total={shown.length} onPage={setPage} />
      {editing && <Editor key={editing.id ?? "new"} item={current} isOwner={auth.isOwner} existingIds={items.map((i) => i.id)} onClose={() => setEditing(null)} onSaved={() => { reload(); }} />}
      {previewing && <ExperienceModal experience={previewing} preview onClose={() => setPreviewing(null)} onRequest={() => {}} />}
    </section>
  );
}

function Editor({ item, isOwner, existingIds, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !item;
  const needsImport = !!item && !item.row; // built-in with no row yet
  const [f, setF] = useState(() => (item ? toForm(item.merged, item.row) : toForm({ bookingMode: "enquiry" }, null)));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [pending, setPending] = useState(null);
  const [preview, setPreview] = useState(null);
  const [touchedSlug, setTouchedSlug] = useState(false);
  const track = useRef({ uploaded: [], replaced: [] }).current;
  const saved = useRef(false);
  const status = item?.status ?? "draft";
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const locked = needsImport && !isOwner;

  function onTitle(e) {
    const title = e.target.value;
    setF((p) => (isNew ? { ...p, title, id: slugify(title), slug: touchedSlug ? p.slug : slugify(title) } : { ...p, title }));
  }

  async function close() {
    if (!saved.current && track.uploaded.length) await Promise.all(track.uploaded.map(removeMedia));
    onClose();
  }

  async function persist(target) {
    const v = validate(f, isNew);
    setErrors(v);
    if (Object.keys(v).length) { setErr("Please fix the highlighted fields."); return; }
    if (isNew && existingIds.includes(f.id)) { setErrors({ title: "An experience with this ID already exists. Change the title slightly." }); return; }
    setBusy(true); setErr(null);
    const row = toRow(f);
    let res;
    if (isNew || needsImport) {
      res = await supabase.from("experiences").insert({ ...row, status: target ?? (needsImport ? "published" : "draft") }).select("id");
    } else {
      const { id, ...rest } = row;
      res = await supabase.from("experiences").update(target ? { ...rest, status: target } : rest).eq("id", id).select("id");
    }
    setBusy(false);
    const { data, error } = res;
    if (error || !data?.length) {
      const m = error?.message ?? "";
      setErr(error?.code === "23505" ? "That slug or ID is already used by another experience."
        : /Only an owner/.test(m) ? "Only an owner can publish, unpublish or archive."
        : /required before publishing/.test(m) ? "A title, short description and category are needed before publishing."
        : "That wasn't saved. You may not have permission, or a value is out of range.");
      return;
    }
    saved.current = true;
    await Promise.all(track.replaced.map(removeMedia));
    track.replaced.length = 0; track.uploaded.length = 0;
    toast.success(target ? `Experience is now ${target}.` : "Experience saved.");
    onSaved();
    onClose();
  }

  const actions = (isNew ? ACTIONS.draft : needsImport ? [] : ACTIONS[status] ?? []).filter((a) => isOwner || !a.owner);
  const idReady = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id);
  const sec = "space-y-4 border-t border-forest-800/10 pt-5";
  const H = ({ children }) => <h3 className="text-base font-bold text-forest-900">{children}</h3>;

  return (
    <>
      <Modal open={!preview && !pending} onClose={close} size="lg" title={isNew ? "New experience" : `Edit: ${item.title}`}
        footer={
          <>
            <Btn tone="quiet" onClick={() => setPreview(previewFrom(f, item?.base ?? null))}><Eye size={15} aria-hidden="true" /> Preview</Btn>
            <Btn tone="quiet" onClick={close}>Cancel</Btn>
            {actions.map((a) => <Btn key={a.to} tone={a.tone} disabled={busy || locked} onClick={() => setPending(a)}>{a.label}</Btn>)}
            <Btn tone={needsImport ? "gold" : "forest"} loading={busy && !pending} disabled={locked} onClick={() => persist(null)}>
              {needsImport ? "Bring into dashboard" : isNew ? "Save draft" : "Save changes"}
            </Btn>
          </>
        }>
        <div className="space-y-6">
          {!isNew && <div className="flex flex-wrap items-center gap-3"><StatusBadge status={status} /><span className="text-xs text-forest-700">{item.source === "built-in" ? "Built-in experience (still live from the site's own content)" : item.source === "customised" ? "Built-in experience with dashboard edits" : "Created in the dashboard"}</span></div>}
          {needsImport && <Notice tone={isOwner ? "info" : "warn"}>{isOwner ? "This experience ships with the site. Saving brings it into the dashboard, keeping it published, so you can edit and manage it. Nothing changes publicly until you edit it." : "Only an owner can bring a built-in experience into the dashboard."}</Notice>}
          {err && <Notice tone="error">{err}</Notice>}

          <div className="space-y-4">
            <H>Basics</H>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="x-title" label="Title" required error={errors.title}><input id="x-title" value={f.title} onChange={onTitle} maxLength={120} className={inputCls(errors.title)} disabled={locked} /></FormField>
              <FormField id="x-slug" label="Slug" error={errors.slug} hint={isNew ? `ID: ${f.id || "—"}` : `ID: ${f.id}`}><input id="x-slug" value={f.slug} onChange={(e) => { setTouchedSlug(true); set("slug")(e); }} className={inputCls(errors.slug)} disabled={locked} /></FormField>
              <FormField id="x-cat" label="Category" hint="Required before publishing."><select id="x-cat" value={f.category_slug} onChange={set("category_slug")} className={inputCls()} disabled={locked}><option value="">Choose a category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FormField>
              <FormField id="x-tag" label="Tagline" error={errors.tagline}><input id="x-tag" value={f.tagline} onChange={set("tagline")} className={inputCls(errors.tagline)} disabled={locked} /></FormField>
            </div>
            <FormField id="x-desc" label="Short description" error={errors.description} hint="Shown on cards. Required before publishing."><textarea id="x-desc" rows={2} value={f.description} onChange={set("description")} className={inputCls(errors.description)} disabled={locked} /></FormField>
            <FormField id="x-full" label="Full description" error={errors.full_description}><textarea id="x-full" rows={5} value={f.full_description} onChange={set("full_description")} className={inputCls(errors.full_description)} disabled={locked} /></FormField>
          </div>

          <div className={sec}>
            <H>Where and how long</H>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField id="x-dest" label="Destination"><input id="x-dest" value={f.destination} onChange={set("destination")} className={inputCls()} disabled={locked} /></FormField>
              <FormField id="x-loc" label="Location / meeting point"><input id="x-loc" value={f.location} onChange={set("location")} className={inputCls()} disabled={locked} /></FormField>
              <FormField id="x-dur" label="Duration"><input id="x-dur" value={f.duration_label} onChange={set("duration_label")} placeholder="e.g. 4 days" className={inputCls()} disabled={locked} /></FormField>
            </div>
            <FormField id="x-high" label="Highlights" error={errors.highlights} hint="One per line."><textarea id="x-high" rows={3} value={f.highlights} onChange={set("highlights")} className={inputCls(errors.highlights)} disabled={locked} /></FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="x-inc" label="Included" error={errors.includes} hint="One per line."><textarea id="x-inc" rows={4} value={f.includes} onChange={set("includes")} className={inputCls(errors.includes)} disabled={locked} /></FormField>
              <FormField id="x-exc" label="Not included" error={errors.excludes} hint="One per line."><textarea id="x-exc" rows={4} value={f.excludes} onChange={set("excludes")} className={inputCls(errors.excludes)} disabled={locked} /></FormField>
            </div>
            <FormField id="x-imp" label="Important information" error={errors.important_info}><textarea id="x-imp" rows={3} value={f.important_info} onChange={set("important_info")} className={inputCls(errors.important_info)} disabled={locked} /></FormField>
          </div>

          <div className={sec}>
            <H>Itinerary</H>
            {errors.itinerary && <p role="alert" className="text-sm font-medium text-clay-700">{errors.itinerary}</p>}
            {f.itinerary.map((d, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-forest-800/10 p-3 sm:grid-cols-[7rem_1fr]">
                <input aria-label={`Day ${i + 1} label`} placeholder="Day 1" value={d.day} onChange={(e) => setF((p) => ({ ...p, itinerary: p.itinerary.map((x, k) => (k === i ? { ...x, day: e.target.value } : x)) }))} className={inputCls()} disabled={locked} />
                <input aria-label={`Day ${i + 1} title`} placeholder="Title" value={d.title} onChange={(e) => setF((p) => ({ ...p, itinerary: p.itinerary.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)) }))} className={inputCls()} disabled={locked} />
                <textarea aria-label={`Day ${i + 1} description`} placeholder="What happens" rows={2} value={d.body} onChange={(e) => setF((p) => ({ ...p, itinerary: p.itinerary.map((x, k) => (k === i ? { ...x, body: e.target.value } : x)) }))} className={inputCls() + " sm:col-span-2"} disabled={locked} />
                <div className="sm:col-span-2"><Btn tone="ghost" size="sm" onClick={() => setF((p) => ({ ...p, itinerary: p.itinerary.filter((_, k) => k !== i) }))}>Remove day</Btn></div>
              </div>
            ))}
            <Btn tone="quiet" size="sm" disabled={locked} onClick={() => setF((p) => ({ ...p, itinerary: [...p.itinerary, { day: `Day ${p.itinerary.length + 1}`, title: "", body: "" }] }))}><Plus size={14} aria-hidden="true" /> Add day</Btn>
          </div>

          <div className={sec}>
            <H>Pricing and booking</H>
            <p className="text-xs text-forest-700">Leave the price empty if you don't publish one. Nothing is invented.</p>
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField id="x-price" label="Price from" error={errors.price_from}><input id="x-price" inputMode="decimal" value={f.price_from} onChange={set("price_from")} className={inputCls(errors.price_from)} disabled={locked} /></FormField>
              <FormField id="x-cur" label="Currency" error={errors.price_currency}><input id="x-cur" maxLength={3} value={f.price_currency} onChange={(e) => setF((p) => ({ ...p, price_currency: e.target.value.toUpperCase() }))} placeholder="KES" className={inputCls(errors.price_currency)} disabled={locked} /></FormField>
              <FormField id="x-unit" label="Pricing unit"><input id="x-unit" value={f.pricing_unit} onChange={set("pricing_unit")} placeholder="per person" className={inputCls()} disabled={locked} /></FormField>
              <FormField id="x-pn" label="Price note"><input id="x-pn" value={f.price_note} onChange={set("price_note")} className={inputCls()} disabled={locked} /></FormField>
            </div>
            <FormField id="x-mode" label="Booking mode" hint={MODE_HELP[f.booking_mode]}>
              <select id="x-mode" value={f.booking_mode} onChange={set("booking_mode")} className={inputCls()} disabled={locked}>{BOOKING_MODES.map((m) => <option key={m} value={m}>{m === "both" ? "Enquiry or booking request" : m === "booking" ? "Booking request only" : "Enquiry only"}</option>)}</select>
            </FormField>
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField id="x-from" label="Available from"><input id="x-from" type="date" value={f.available_from} onChange={set("available_from")} className={inputCls()} disabled={locked} /></FormField>
              <FormField id="x-to" label="Available to" error={errors.available_to}><input id="x-to" type="date" value={f.available_to} onChange={set("available_to")} className={inputCls(errors.available_to)} disabled={locked} /></FormField>
              <FormField id="x-min" label="Smallest group" error={errors.min_group_size}><input id="x-min" inputMode="numeric" value={f.min_group_size} onChange={set("min_group_size")} className={inputCls(errors.min_group_size)} disabled={locked} /></FormField>
              <FormField id="x-max" label="Max capacity" error={errors.max_group_size} hint="Largest group per request."><input id="x-max" inputMode="numeric" value={f.max_group_size} onChange={set("max_group_size")} className={inputCls(errors.max_group_size)} disabled={locked} /></FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <FormField id="x-avn" label="Availability note"><input id="x-avn" value={f.availability_note} onChange={set("availability_note")} className={inputCls()} disabled={locked} /></FormField>
              <FormField id="x-sort" label="Sort order" error={errors.sort_order}><input id="x-sort" inputMode="numeric" value={f.sort_order} onChange={set("sort_order")} className={inputCls(errors.sort_order)} disabled={locked} /></FormField>
            </div>
          </div>

          <div className={sec}>
            <H>Poster and gallery</H>
            {errors.gallery && <p role="alert" className="text-sm font-medium text-clay-700">{errors.gallery}</p>}
            <MediaField experienceId={f.id} idReady={idReady && !locked} poster={f.poster} posterAlt={f.poster_alt} gallery={f.gallery} track={track}
              onChange={(patch) => setF((p) => ({ ...p, ...("poster" in patch ? { poster: patch.poster, poster_path: patch.posterPath ?? "" } : {}), ...("posterAlt" in patch ? { poster_alt: patch.posterAlt } : {}), ...("gallery" in patch ? { gallery: patch.gallery } : {}) }))} />
          </div>
        </div>
      </Modal>
      <ConfirmDialog open={!!pending} title={pending ? `${pending.label}?` : ""} tone={pending?.tone === "quiet" ? "forest" : pending?.tone} busy={busy} confirmLabel={pending?.label}
        onConfirm={() => persist(pending.to).finally(() => setPending(null))} onCancel={() => setPending(null)}>
        <p><strong>{f.title || "This experience"}</strong> will move from {status} to <strong>{pending?.to}</strong>.</p>
        {CONFIRM[pending?.to] && <p>{CONFIRM[pending.to]}</p>}
        <p>Any unsaved edits in this form are saved too.</p>
      </ConfirmDialog>
      {preview && <ExperienceModal experience={preview} preview onClose={() => setPreview(null)} onRequest={() => {}} />}
    </>
  );
}
