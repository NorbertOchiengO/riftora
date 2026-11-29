// Server-side validation. These are the rules that count; the browser form
// uses the same limits only for fast feedback.
import { CATEGORY_IDS } from "./catalog.ts";

export type FieldErrors = Record<string, string>;
export type Result<T> = { ok: true; value: T } | { ok: false; fieldErrors: FieldErrors };

export const LIMITS = {
  name: 120,
  reviewName: 80,
  origin: 80,
  email: 254,
  phone: 30,
  message: 4000,
  guestsMax: 500,
  reviewTitleMin: 3,
  reviewTitle: 100,
  reviewBodyMin: 20,
  reviewBody: 1500,
  photoUrl: 500,
  idMax: 80,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9\s().-]{5,23}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Strings only (no coercion of arrays/objects), control characters removed
// (newlines and tabs kept), trimmed.
function text(v: unknown): string | null {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  // deno-lint-ignore no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

export function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today as YYYY-MM-DD in the given IANA time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function wholeNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v === "string" && /^\d{1,4}$/.test(v.trim())) return Number(v.trim());
  return null;
}

type Raw = Record<string, unknown>;

export type RequestInput = {
  name: string;
  email: string;
  phone: string | null;
  experienceId: string | null;
  interestCategory: string | null;
  preferredDate: string | null;
  guests: number | null;
  message: string;
};

function common(b: Raw, e: FieldErrors, today: string, o: { phoneRequired: boolean; dateRequired: boolean; guestsRequired: boolean }) {
  const name = text(b.name);
  if (!name) e.name = "Please tell us your name.";
  else if (name.length > LIMITS.name) e.name = `Please keep your name under ${LIMITS.name} characters.`;

  const email = text(b.email)?.toLowerCase() ?? null;
  if (!email || email.length > LIMITS.email || !EMAIL_RE.test(email)) e.email = "A valid email is required.";

  const phone = text(b.phone);
  if (phone === null) e.phone = "That phone number doesn't look right.";
  else if (!phone && o.phoneRequired) e.phone = "A phone number is required to confirm a booking.";
  else if (phone && (phone.length > LIMITS.phone || !PHONE_RE.test(phone))) e.phone = "That phone number doesn't look right.";

  const date = text(b.preferredDate);
  if (date === null) e.preferredDate = "Invalid date.";
  else if (!date && o.dateRequired) e.preferredDate = "Choose your preferred date.";
  else if (date) {
    if (!isRealDate(date)) e.preferredDate = "Invalid date.";
    else if (date < today) e.preferredDate = "Please choose a date today or later.";
  }

  let guests: number | null = null;
  if (b.guests !== undefined && b.guests !== null && b.guests !== "") {
    guests = wholeNumber(b.guests);
    if (guests === null || guests < 1 || guests > LIMITS.guestsMax) {
      e.guests = `Number of travellers must be a whole number between 1 and ${LIMITS.guestsMax}.`;
      guests = null;
    }
  } else if (o.guestsRequired) e.guests = "Tell us how many travellers.";

  const message = text(b.message);
  if (message === null) e.message = "Invalid message.";
  else if (message.length > LIMITS.message) e.message = `Please keep your message under ${LIMITS.message} characters.`;

  return { name: name ?? "", email: email ?? "", phone: phone || null, date: date || null, guests, message: message ?? "" };
}

function experienceId(b: Raw, e: FieldErrors, required: boolean): string | null {
  const v = text(b.experienceId);
  if (v === null) { e.experienceId = "Invalid experience."; return null; }
  if (!v) {
    if (required) e.experienceId = "Choose an experience.";
    return null;
  }
  if (v.length > LIMITS.idMax || !ID_RE.test(v)) { e.experienceId = "Invalid experience."; return null; }
  return v;
}

export function validateEnquiry(b: Raw, today: string): Result<RequestInput> {
  const e: FieldErrors = {};
  const c = common(b, e, today, { phoneRequired: false, dateRequired: false, guestsRequired: false });
  const expId = experienceId(b, e, false);
  if (!c.message && !e.message) e.message = "Add a short message about what you're hoping for.";

  let interest: string | null = null;
  const rawInterest = text(b.interestCategory);
  if (rawInterest === null) e.interestCategory = "Invalid category.";
  else if (rawInterest) {
    if (!CATEGORY_IDS.includes(rawInterest)) e.interestCategory = "Unknown category.";
    else interest = rawInterest;
  }

  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, value: { name: c.name, email: c.email, phone: c.phone, experienceId: expId, interestCategory: expId ? null : interest, preferredDate: c.date, guests: c.guests, message: c.message } };
}

export function validateBooking(b: Raw, today: string): Result<RequestInput & { experienceId: string; preferredDate: string; guests: number; phone: string }> {
  const e: FieldErrors = {};
  const c = common(b, e, today, { phoneRequired: true, dateRequired: true, guestsRequired: true });
  const expId = experienceId(b, e, true);
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, value: { name: c.name, email: c.email, phone: c.phone!, experienceId: expId!, interestCategory: null, preferredDate: c.date!, guests: c.guests!, message: c.message } };
}

export type ReviewInput = {
  authorName: string;
  authorOrigin: string | null;
  experienceId: string;
  rating: number;
  title: string;
  body: string;
  photoUrl: string | null;
};

export function validateReview(b: Raw): Result<ReviewInput> {
  const e: FieldErrors = {};
  const name = text(b.authorName);
  if (!name) e.authorName = "Please tell us your name.";
  else if (name.length > LIMITS.reviewName) e.authorName = `Please keep your name under ${LIMITS.reviewName} characters.`;

  const origin = text(b.authorOrigin);
  if (origin === null || origin.length > LIMITS.origin) e.authorOrigin = `Please keep this under ${LIMITS.origin} characters.`;

  const expId = experienceId({ experienceId: b.experienceId }, e, true);

  const rating = wholeNumber(b.rating);
  if (rating === null || rating < 1 || rating > 5) e.rating = "Choose a rating from 1 to 5 stars.";

  const title = text(b.title);
  if (title === null || title.length < LIMITS.reviewTitleMin) e.title = "Give your review a short headline.";
  else if (title.length > LIMITS.reviewTitle) e.title = `Keep the headline under ${LIMITS.reviewTitle} characters.`;

  const body = text(b.body);
  if (body === null || body.length < LIMITS.reviewBodyMin) e.body = `Tell us a little more (at least ${LIMITS.reviewBodyMin} characters).`;
  else if (body.length > LIMITS.reviewBody) e.body = `Please keep your review under ${LIMITS.reviewBody} characters.`;

  let photoUrl: string | null = null;
  const photo = text(b.photoUrl);
  if (photo === null) e.photoUrl = "Use a full https:// link to your photo (or leave this blank).";
  else if (photo) {
    try {
      const u = new URL(photo);
      if (u.protocol !== "https:" || photo.length > LIMITS.photoUrl || u.username || u.password) throw new Error();
      photoUrl = u.toString();
    } catch {
      e.photoUrl = "Use a full https:// link to your photo (or leave this blank).";
    }
  }

  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, value: { authorName: name!, authorOrigin: origin || null, experienceId: expId!, rating: rating!, title: title!, body: body!, photoUrl } };
}
