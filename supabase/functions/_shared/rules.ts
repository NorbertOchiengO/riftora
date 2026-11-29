// Business rules: what an experience allows, resolved from the built-in
// defaults (catalog.ts) overlaid with the admin-managed row in public.experiences.
import { EXPERIENCES } from "./catalog.ts";
import type { FieldErrors } from "./validate.ts";

export type ExperienceRow = {
  id: string;
  title: string | null;
  status?: string | null;
  booking_mode: string | null;
  is_active: boolean | null;
  price_from: number | string | null;
  price_currency: string | null;
  available_from: string | null;
  available_to: string | null;
  min_group_size: number | null;
  max_group_size: number | null;
} | null;

export type ResolvedExperience = {
  id: string;
  title: string;
  mode: "enquiry" | "booking" | "both";
  active: boolean;
  hasRow: boolean;
  priceFrom: number | null;
  priceCurrency: string | null;
  availableFrom: string | null;
  availableTo: string | null;
  minGroup: number | null;
  maxGroup: number | null;
};

const MODES = ["enquiry", "booking", "both"];

/**
 * null when the id is not a real, public RIFTORA experience.
 * - Built-in experiences (catalog.ts) are published unless a row says otherwise.
 * - Experiences created in the dashboard exist only as a row and are public
 *   only when status = 'published'. Drafts are indistinguishable from unknown ids.
 */
export function resolveExperience(id: string, row: ExperienceRow): ResolvedExperience | null {
  const base = EXPERIENCES.find((e) => e.id === id);
  if (!base && !row) return null;
  const status = row?.status ?? (row && row.is_active === false ? "unpublished" : "published");
  if (!base && status !== "published") return null;
  const title = row?.title?.trim() || base?.title;
  if (!title) return null;
  const mode = row && MODES.includes(row.booking_mode ?? "") ? (row.booking_mode as ResolvedExperience["mode"]) : base?.bookingMode ?? "enquiry";
  const price = row?.price_from === null || row?.price_from === undefined ? null : Number(row.price_from);
  return {
    id,
    title,
    mode,
    active: row ? status === "published" && row.is_active !== false : true,
    hasRow: !!row,
    priceFrom: price !== null && Number.isFinite(price) ? price : null,
    priceCurrency: row?.price_currency ?? null,
    availableFrom: row?.available_from ?? null,
    availableTo: row?.available_to ?? null,
    minGroup: row?.min_group_size ?? null,
    maxGroup: row?.max_group_size ?? null,
  };
}

export function checkEnquiryAllowed(x: ResolvedExperience): FieldErrors {
  if (!x.active) return { experienceId: "This experience isn't available right now." };
  if (x.mode === "booking") return { experienceId: "This experience is booking-request only." };
  return {};
}

/**
 * A booking request needs an admin-managed row that explicitly turns booking
 * on. Without one, an experience stays enquiry-only: nothing is assumed.
 */
export function checkBookingAllowed(x: ResolvedExperience, guests: number, date: string): FieldErrors {
  const e: FieldErrors = {};
  if (!x.active) return { experienceId: "This experience isn't available right now." };
  if (!x.hasRow || x.mode === "enquiry") return { experienceId: "This experience can't be booked online yet. Please send an enquiry instead." };
  if (x.minGroup && guests < x.minGroup) e.guests = `This experience needs at least ${x.minGroup} travellers.`;
  if (x.maxGroup && guests > x.maxGroup) e.guests = `This experience takes at most ${x.maxGroup} travellers.`;
  if (x.availableFrom && date < x.availableFrom) e.preferredDate = `Bookings open from ${x.availableFrom}.`;
  if (x.availableTo && date > x.availableTo) e.preferredDate = `Bookings are possible up to ${x.availableTo}.`;
  return e;
}

export type OpenDate = { on_date: string; remaining: number | null };

/**
 * Availability pre-check against the public open_dates() list. An empty list
 * means "no per-date schedule is published": the date window above applies, and
 * the database still refuses closed, unlisted or full dates when saving.
 */
export function checkOpenDates(dates: OpenDate[], date: string, guests: number): FieldErrors {
  if (dates.length === 0) return {};
  const hit = dates.find((d) => d.on_date === date);
  if (!hit) return { preferredDate: "That date isn't available. Please choose one of the listed dates." };
  if (hit.remaining !== null && guests > hit.remaining) {
    return { guests: hit.remaining === 1 ? "Only 1 place is left on that date." : `Only ${hit.remaining} places are left on that date.` };
  }
  return {};
}

/** Maps the database's availability refusals to a friendly field error. */
export function availabilityErrorFrom(message: string | undefined): FieldErrors | null {
  if (!message) return null;
  if (/departure is not|departure has already/i.test(message)) return { departureId: "That departure isn't available any more. Please choose another." };
  if (/not offered|is closed/i.test(message)) return { preferredDate: "That date isn't available. Please choose another." };
  if (/Not enough places/i.test(message)) return { guests: "There aren't enough places left on that date or departure." };
  return null;
}
