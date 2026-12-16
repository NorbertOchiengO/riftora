import { BOOKING_MODES } from "../data/experiences.js";
import { categories } from "../data/categories.js";

const isHttps = (v) => typeof v === "string" && /^https:\/\//i.test(v);
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function validItinerary(v) {
  if (!Array.isArray(v) || v.length === 0) return null;
  const ok = v.every(
    (d) => d && typeof d.day === "string" && typeof d.title === "string" && typeof d.body === "string",
  );
  return ok ? v : null;
}

function strList(v) {
  if (!Array.isArray(v)) return null;
  const out = v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());
  return out.length ? out : null;
}

function validGallery(v) {
  if (!Array.isArray(v) || v.length === 0) return null;
  const ok = v.every((g) => g && isHttps(g.src) && typeof g.alt === "string");
  return ok ? v : null;
}

const isPublished = (row) => (row.status ? row.status === "published" : row.is_active !== false);

/**
 * Overlay the admin-managed row (public.experiences) on top of the static
 * experience content. Static content is the fallback for anything the row
 * leaves empty, so existing cards and modals keep working unchanged.
 */
export function mergeExperience(base, row) {
  if (!row) return base;
  const mode = BOOKING_MODES.includes(row.booking_mode)
    ? row.booking_mode
    : base.bookingMode;
  return {
    ...base,
    slug: str(row.slug) ?? base.slug ?? null,
    title: str(row.title) ?? base.title,
    tagline: str(row.tagline) ?? base.tagline,
    description: str(row.description) ?? base.description,
    fullDescription: str(row.full_description) ?? base.fullDescription ?? null,
    label: str(row.category) ?? base.label,
    categoryId: str(row.category_slug) ?? base.categoryId,
    destination: str(row.destination) ?? base.destination ?? null,
    location: str(row.location) ?? base.location ?? null,
    highlights: strList(row.highlights) ?? base.highlights ?? [],
    includes: strList(row.includes) ?? base.includes ?? [],
    excludes: strList(row.excludes) ?? base.excludes ?? [],
    importantInfo: str(row.important_info) ?? base.importantInfo ?? null,
    bookingMode: mode,
    isActive: isPublished(row),
    durationLabel: str(row.duration_label) ?? base.durationLabel,
    priceFrom: num(row.price_from) ?? base.priceFrom,
    priceCurrency: str(row.price_currency) ?? base.priceCurrency,
    priceNote: str(row.price_note) ?? base.priceNote,
    pricingUnit: str(row.pricing_unit) ?? base.pricingUnit ?? null,
    availabilityNote: str(row.availability_note) ?? base.availabilityNote,
    availableFrom: str(row.available_from) ?? base.availableFrom,
    availableTo: str(row.available_to) ?? base.availableTo,
    minGroupSize: num(row.min_group_size) ?? base.minGroupSize,
    maxGroupSize: num(row.max_group_size) ?? base.maxGroupSize,
    itinerary: validItinerary(row.itinerary) ?? base.itinerary,
    gallery: validGallery(row.gallery) ?? base.gallery,
    heroImage: isHttps(row.hero_image) ? row.hero_image : isHttps(row.card_image) ? row.card_image : base.heroImage,
    image: isHttps(row.card_image) ? row.card_image : base.image,
    alt: str(row.poster_alt) ?? base.alt,
  };
}

/** An experience that exists only as a dashboard-managed row. */
export function experienceFromRow(row) {
  const catId = str(row.category_slug);
  const empty = {
    id: row.id,
    slug: null,
    categoryId: catId,
    bookingMode: "enquiry",
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    pricingUnit: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: str(row.title) ?? row.id,
    label: str(row.category) ?? categories.find((c) => c.id === catId)?.name ?? "Experience",
    tagline: "",
    description: "",
    fullDescription: null,
    destination: null,
    location: null,
    highlights: [],
    includes: [],
    excludes: [],
    importantInfo: null,
    heroImage: null,
    image: null,
    alt: str(row.title) ?? row.id,
    itinerary: [],
    gallery: [],
  };
  return mergeExperience(empty, row);
}

/**
 * Static list + DB rows -> the list the public site renders.
 * - Built-in experiences show unless their row is not published, or their id is
 *   in `hiddenIds` (the public site cannot read unpublished rows, only ids).
 * - Dashboard-created experiences show only when their row is published.
 * Drafts never render even if the caller was given them (e.g. a signed-in staff
 * member's session can read drafts for previews).
 */
export function mergeExperiences(staticList, rows, hiddenIds = []) {
  const hidden = new Set(hiddenIds);
  const list = Array.isArray(rows) ? rows : [];
  for (const r of list) if (!isPublished(r)) hidden.add(r.id);
  const byId = new Map(list.map((r) => [r.id, r]));
  const staticIds = new Set(staticList.map((e) => e.id));

  const items = staticList
    .filter((e) => !hidden.has(e.id))
    .map((e, i) => ({ e: mergeExperience(e, byId.get(e.id)), i, order: byId.get(e.id)?.sort_order }));
  const extra = list
    .filter((r) => !staticIds.has(r.id) && isPublished(r))
    .map((r, k) => ({ e: experienceFromRow(r), i: staticList.length + k, order: r.sort_order }));

  return [...items, ...extra]
    .filter(({ e }) => e.isActive !== false)
    .sort((a, b) => (a.order ?? a.i) - (b.order ?? b.i) || a.i - b.i)
    .map(({ e }) => e);
}

export const canEnquire = (e) => e?.bookingMode === "enquiry" || e?.bookingMode === "both";
export const canBook = (e) => e?.bookingMode === "booking" || e?.bookingMode === "both";

export function formatPrice(e) {
  if (e?.priceFrom === null || e?.priceFrom === undefined) return null;
  const amount = Number(e.priceFrom).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `From ${e.priceCurrency ? `${e.priceCurrency} ` : ""}${amount}${e.pricingUnit ? ` ${e.pricingUnit}` : ""}`;
}
