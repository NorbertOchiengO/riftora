// Client-side validation. The Edge Functions re-validate everything with the
// same rules — never rely on this file for security, only for fast feedback.

export const LIMITS = {
  name: 120,
  reviewName: 80,
  origin: 80,
  email: 254,
  message: 4000,
  guestsMax: 500,
  reviewTitleMin: 3,
  reviewTitle: 100,
  reviewBodyMin: 20,
  reviewBody: 1500,
  photoUrl: 500,
};

/** Select value for "not sure yet" (enquiries only; no experience is attached). */
export const GENERAL_ID = "general";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9\s().-]{5,23}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayISO() {
  // en-CA formats as YYYY-MM-DD in the visitor's local time zone.
  return new Date().toLocaleDateString("en-CA");
}

export function isRealDate(value) {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * @param {object} v form values
 * @param {"enquiry"|"booking"} mode
 * @param {object|undefined} experience selected (merged) experience
 */
export function validateRequest(v, mode, experience) {
  const e = {};
  const booking = mode === "booking";

  if (!v.name.trim()) e.name = "Please tell us your name.";
  else if (v.name.trim().length > LIMITS.name) e.name = `Please keep your name under ${LIMITS.name} characters.`;

  if (!v.email.trim()) e.email = "An email is required so we can reply.";
  else if (v.email.trim().length > LIMITS.email || !EMAIL_RE.test(v.email.trim()))
    e.email = "That email doesn't look quite right.";

  const phone = v.phone.trim();
  if (booking && !phone) e.phone = "A phone number helps us confirm your booking.";
  else if (phone && !PHONE_RE.test(phone)) e.phone = "That phone number doesn't look right (digits, spaces, + ( ) - only).";

  if (!v.experience) e.experience = "Choose an experience, or pick \"Not sure yet\".";
  else if (v.experience === GENERAL_ID && booking) e.experience = "Choose the experience you want to book.";

  const guests = v.guests.trim();
  if (booking && !guests) e.guests = "Tell us how many travellers.";
  else if (guests) {
    const n = Number(guests);
    if (!/^\d+$/.test(guests) || n < 1 || n > LIMITS.guestsMax) {
      e.guests = `Number of travellers must be a whole number between 1 and ${LIMITS.guestsMax}.`;
    } else if (experience?.minGroupSize && n < experience.minGroupSize) {
      e.guests = `This experience needs at least ${experience.minGroupSize} travellers.`;
    } else if (experience?.maxGroupSize && n > experience.maxGroupSize) {
      e.guests = `This experience takes at most ${experience.maxGroupSize} travellers.`;
    }
  }

  if (booking && !v.date) e.date = "Choose your preferred date.";
  else if (v.date) {
    if (!isRealDate(v.date)) e.date = "That date doesn't look right.";
    else if (v.date < todayISO()) e.date = "Please choose a date today or later.";
    else if (booking && experience?.availableFrom && v.date < experience.availableFrom)
      e.date = `Bookings open from ${experience.availableFrom}.`;
    else if (booking && experience?.availableTo && v.date > experience.availableTo)
      e.date = `Bookings are possible up to ${experience.availableTo}.`;
  }

  const message = v.message.trim();
  if (!booking && !message) e.message = "Add a short message about what you're hoping for.";
  else if (message.length > LIMITS.message) e.message = `Please keep your message under ${LIMITS.message} characters.`;

  return e;
}

export function validateReview(v) {
  const e = {};
  const name = v.authorName.trim();
  if (!name) e.authorName = "Please tell us your name.";
  else if (name.length > LIMITS.reviewName) e.authorName = `Please keep your name under ${LIMITS.reviewName} characters.`;

  if (v.authorOrigin.trim().length > LIMITS.origin)
    e.authorOrigin = `Please keep this under ${LIMITS.origin} characters.`;

  if (!v.experience) e.experience = "Choose the experience you went on.";

  const rating = Number(v.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) e.rating = "Choose a rating from 1 to 5 stars.";

  const title = v.title.trim();
  if (title.length < LIMITS.reviewTitleMin) e.title = "Give your review a short headline.";
  else if (title.length > LIMITS.reviewTitle) e.title = `Keep the headline under ${LIMITS.reviewTitle} characters.`;

  const body = v.body.trim();
  if (body.length < LIMITS.reviewBodyMin) e.body = `Tell us a little more (at least ${LIMITS.reviewBodyMin} characters).`;
  else if (body.length > LIMITS.reviewBody) e.body = `Please keep your review under ${LIMITS.reviewBody} characters.`;

  const photo = v.photoUrl.trim();
  if (photo) {
    let ok = false;
    try {
      ok = new URL(photo).protocol === "https:" && photo.length <= LIMITS.photoUrl;
    } catch {
      ok = false;
    }
    if (!ok) e.photoUrl = "Use a full https:// link to your photo (or leave this blank).";
  }
  return e;
}

/** Shop order request (name, email, optional phone/notes). */
export function validateOrder(v) {
  const e = {};
  if (!v.name.trim()) e.name = "Please tell us your name.";
  else if (v.name.trim().length > LIMITS.name) e.name = `Please keep your name under ${LIMITS.name} characters.`;
  if (!v.email.trim()) e.email = "An email is required so we can reply.";
  else if (v.email.trim().length > LIMITS.email || !EMAIL_RE.test(v.email.trim())) e.email = "That email doesn't look quite right.";
  const phone = v.phone.trim();
  if (phone && !PHONE_RE.test(phone)) e.phone = "That phone number doesn't look right (digits, spaces, + ( ) - only).";
  if (v.message.trim().length > 1000) e.message = "Please keep your notes under 1000 characters.";
  return e;
}
