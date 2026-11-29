// Request handlers for the three public functions. They take their
// dependencies (database client, env, fetch, clock) as arguments so they can
// be tested without Deno or a network. index.ts files only wire those in.
import { CATEGORY_IDS } from "./catalog.ts";
import { businessEmail, customerEmail, mailConfigured, notifyList, reviewNoticeEmail, sendEmail, type MailEnv } from "./email.ts";
import { corsHeaders, isBot, json, readJson } from "./http.ts";
import { clientIp, limited } from "./ratelimit.ts";
import { availabilityErrorFrom, checkBookingAllowed, checkEnquiryAllowed, checkOpenDates, resolveExperience, type ExperienceRow, type OpenDate } from "./rules.ts";
import { todayIn, validateBooking, validateEnquiry, validateReview } from "./validate.ts";

export type Env = MailEnv & {
  ALLOWED_ORIGINS?: string;
  BUSINESS_TIMEZONE?: string;
  RATE_LIMIT_SALT?: string;
};

export type Ctx = {
  // deno-lint-ignore no-explicit-any
  db: any; // supabase-js client created with the service-role key
  env: Env;
  fetchImpl?: typeof fetch;
  now?: Date;
};

const EXPERIENCE_COLUMNS =
  "id, title, status, booking_mode, is_active, price_from, price_currency, available_from, available_to, min_group_size, max_group_size";

async function loadRow(ctx: Ctx, id: string): Promise<ExperienceRow | "error"> {
  const { data, error } = await ctx.db.from("experiences").select(EXPERIENCE_COLUMNS).eq("id", id).maybeSingle();
  if (error) {
    console.error("Experience lookup failed:", error.message);
    return "error";
  }
  return (data as ExperienceRow) ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Optional free text: null when empty, false when too long or not text. */
function clean(v: unknown, max: number): string | null | false {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? false : t;
}
const salt = (ctx: Ctx) => ctx.env.RATE_LIMIT_SALT || "riftora";
const tz = (ctx: Ctx) => ctx.env.BUSINESS_TIMEZONE || "Africa/Nairobi";
const TOO_MANY = "Too many requests just now. Please try again in a little while.";
const GENERIC = "Something went wrong. Please try again.";

// Shared prologue: CORS preflight, method/body checks, honeypot.
async function open(req: Request, ctx: Ctx) {
  const headers = corsHeaders(req, ctx.env.ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") return { done: new Response(null, { status: 204, headers }), headers };
  const parsed = await readJson(req, headers);
  if (!parsed.ok) return { done: parsed.response, headers };
  if (isBot(parsed.body)) return { done: json({ ok: true, acknowledged: false }, 200, headers), headers };
  return { body: parsed.body, headers };
}

export async function handleEnquiry(req: Request, ctx: Ctx): Promise<Response> {
  const o = await open(req, ctx);
  if (o.done) return o.done;
  const { body, headers } = o as { body: Record<string, unknown>; headers: Record<string, string> };
  try {
    const v = validateEnquiry(body, todayIn(tz(ctx), ctx.now));
    if (!v.ok) return json({ error: "Please check the highlighted fields.", fieldErrors: v.fieldErrors }, 400, headers);
    const r = v.value;

    // Experience title comes from the server, never from the client.
    let experienceTitle: string | null = null;
    if (r.experienceId) {
      const row = await loadRow(ctx, r.experienceId);
      if (row === "error") return json({ error: GENERIC }, 500, headers);
      const exp = resolveExperience(r.experienceId, row);
      if (!exp) return json({ error: "Please check the highlighted fields.", fieldErrors: { experienceId: "Unknown experience." } }, 400, headers);
      const bad = checkEnquiryAllowed(exp);
      if (Object.keys(bad).length) return json({ error: bad.experienceId, fieldErrors: bad }, 400, headers);
      experienceTitle = exp.title;
    }

    if (
      (await limited(ctx.db, "enquiry:email", r.email, 5, 600, salt(ctx))) ||
      (await limited(ctx.db, "enquiry:ip", clientIp(req), 20, 3600, salt(ctx)))
    ) return json({ error: TOO_MANY }, 429, headers);

    const { data: row, error } = await ctx.db
      .from("enquiries")
      .insert({
        kind: "enquiry",
        name: r.name,
        email: r.email,
        phone: r.phone,
        experience_id: r.experienceId,
        experience_title: experienceTitle,
        interest_category: r.interestCategory,
        preferred_date: r.preferredDate,
        guests: r.guests,
        message: r.message,
      })
      .select("id")
      .single();
    if (error) {
      console.error("Enquiry insert failed:", error.message);
      return json({ error: "Could not save your enquiry. Please try again." }, 500, headers);
    }

    const summary = {
      name: r.name, email: r.email, phone: r.phone, experienceTitle,
      interestLabel: r.interestCategory, preferredDate: r.preferredDate, guests: r.guests, message: r.message,
    };
    const flags = await deliver(ctx, "enquiry", summary);
    if (flags.notified || flags.acknowledged) {
      await ctx.db.from("enquiries").update(flags).eq("id", row.id);
    }
    return json({ ok: true, acknowledged: flags.acknowledged }, 200, headers);
  } catch (err) {
    console.error("Unexpected enquiry error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

export async function handleBooking(req: Request, ctx: Ctx): Promise<Response> {
  const o = await open(req, ctx);
  if (o.done) return o.done;
  const { body, headers } = o as { body: Record<string, unknown>; headers: Record<string, string> };
  try {
    // Optional scheduled departure. Its date replaces whatever date the client sent;
    // the database re-checks status, seats and experience when the row is saved.
    let departureId: string | null = null;
    let input: Record<string, unknown> = body;
    if (body.departureId !== undefined && body.departureId !== null && body.departureId !== "") {
      if (typeof body.departureId !== "string" || !UUID_RE.test(body.departureId)) {
        return json({ error: "Please check the highlighted fields.", fieldErrors: { departureId: "Please choose one of the listed departures." } }, 400, headers);
      }
      const { data: dep, error: depErr } = await ctx.db
        .from("trip_departures").select("id, experience_id, departure_date, status").eq("id", body.departureId).maybeSingle();
      if (depErr) { console.error("Departure lookup failed:", depErr.message); return json({ error: GENERIC }, 500, headers); }
      if (!dep || dep.experience_id !== body.experienceId || dep.status !== "open") {
        return json({ error: "Please check the highlighted fields.", fieldErrors: { departureId: "That departure isn't available. Please choose another." } }, 400, headers);
      }
      departureId = dep.id;
      input = { ...body, preferredDate: dep.departure_date, date: dep.departure_date };
    }
    const special = clean(body.specialRequirements, 1000);
    const emerg = {
      name: clean(body.emergencyName, 120), phone: clean(body.emergencyPhone, 30), relation: clean(body.emergencyRelation, 60),
    };
    if (special === false || emerg.name === false || emerg.phone === false || emerg.relation === false) {
      return json({ error: "Please check the highlighted fields.", fieldErrors: { specialRequirements: "Some of the extra details are too long." } }, 400, headers);
    }

    const v = validateBooking(input, todayIn(tz(ctx), ctx.now));
    if (!v.ok) return json({ error: "Please check the highlighted fields.", fieldErrors: v.fieldErrors }, 400, headers);
    const r = v.value;

    const row = await loadRow(ctx, r.experienceId);
    if (row === "error") return json({ error: GENERIC }, 500, headers);
    const exp = resolveExperience(r.experienceId, row);
    if (!exp) return json({ error: "Please check the highlighted fields.", fieldErrors: { experienceId: "Unknown experience." } }, 400, headers);
    const bad = checkBookingAllowed(exp, r.guests, r.preferredDate);
    if (Object.keys(bad).length) {
      return json({ error: bad.experienceId ?? "Please check the highlighted fields.", fieldErrors: bad }, 400, headers);
    }

    // Dated availability (when the team has published specific dates).
    const { data: dates, error: datesError } = await ctx.db.rpc("open_dates", { p_experience: exp.id });
    if (datesError) {
      console.error("open_dates failed:", datesError.message);
      return json({ error: GENERIC }, 500, headers);
    }
    const dateErrors = departureId ? {} : checkOpenDates((dates ?? []) as OpenDate[], r.preferredDate, r.guests);
    if (Object.keys(dateErrors).length) {
      return json({ error: "Please check the highlighted fields.", fieldErrors: dateErrors }, 400, headers);
    }

    if (
      (await limited(ctx.db, "booking:email", r.email, 3, 600, salt(ctx))) ||
      (await limited(ctx.db, "booking:ip", clientIp(req), 10, 3600, salt(ctx)))
    ) return json({ error: TOO_MANY }, 429, headers);

    // status is not sent: the database forces every new request to 'pending'.
    const { data: saved, error } = await ctx.db
      .from("bookings")
      .insert({
        experience_id: exp.id,
        experience_title: exp.title,
        customer_name: r.name,
        customer_email: r.email,
        customer_phone: r.phone,
        preferred_date: r.preferredDate,
        guests: r.guests,
        message: r.message || null,
        ...(departureId ? { departure_id: departureId } : {}),
        ...(special ? { special_requirements: special } : {}),
        price_from_snapshot: exp.priceFrom,
        price_currency_snapshot: exp.priceCurrency,
      })
      .select("id, reference")
      .single();
    if (error) {
      const friendly = availabilityErrorFrom(error.message);
      if (friendly) return json({ error: "Please check the highlighted fields.", fieldErrors: friendly }, 409, headers);
      console.error("Booking insert failed:", error.message);
      return json({ error: "Could not save your booking request. Please try again." }, 500, headers);
    }

    if (emerg.name || emerg.phone) {
      const { error: emErr } = await ctx.db.from("booking_traveller_details").insert({
        booking_id: saved.id, emergency_name: emerg.name, emergency_phone: emerg.phone, emergency_relation: emerg.relation,
      });
      if (emErr) console.error("Emergency contact save failed:", emErr.message);
    }

    const flags = await deliver(ctx, "booking", {
      name: r.name, email: r.email, phone: r.phone, experienceTitle: exp.title,
      preferredDate: r.preferredDate, guests: r.guests, message: r.message, reference: saved.reference,
    });
    if (flags.notified || flags.acknowledged) {
      await ctx.db.from("bookings").update(flags).eq("id", saved.id);
    }
    return json({ ok: true, reference: saved.reference, status: "pending", acknowledged: flags.acknowledged }, 200, headers);
  } catch (err) {
    console.error("Unexpected booking error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

export async function handleReview(req: Request, ctx: Ctx): Promise<Response> {
  const o = await open(req, ctx);
  if (o.done) return o.done;
  const { body, headers } = o as { body: Record<string, unknown>; headers: Record<string, string> };
  try {
    const v = validateReview(body);
    if (!v.ok) return json({ error: "Please check the highlighted fields.", fieldErrors: v.fieldErrors }, 400, headers);
    const r = v.value;

    const row = await loadRow(ctx, r.experienceId);
    if (row === "error") return json({ error: GENERIC }, 500, headers);
    const exp = resolveExperience(r.experienceId, row);
    if (!exp) return json({ error: "Please check the highlighted fields.", fieldErrors: { experienceId: "Unknown experience." } }, 400, headers);

    if (await limited(ctx.db, "review:ip", clientIp(req), 5, 3600, salt(ctx))) {
      return json({ error: TOO_MANY }, 429, headers);
    }

    // Always stored as pending (the database enforces it); only an owner approves.
    const { error } = await ctx.db.from("testimonials").insert({
      author_name: r.authorName,
      author_origin: r.authorOrigin,
      experience_id: exp.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      photo_url: r.photoUrl,
    });
    if (error) {
      console.error("Review insert failed:", error.message);
      return json({ error: "Could not save your review. Please try again." }, 500, headers);
    }

    const to = notifyList(ctx.env);
    if (to.length) {
      const m = reviewNoticeEmail({ authorName: r.authorName, experienceTitle: exp.title, rating: r.rating, title: r.title, body: r.body });
      await sendEmail(ctx.env, { to, ...m }, ctx.fetchImpl);
    }
    return json({ ok: true, status: "pending" }, 200, headers);
  } catch (err) {
    console.error("Unexpected review error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

// Business notification + customer acknowledgement. Never throws; the request
// is already saved, so a mail failure must not fail the submission.
async function deliver(ctx: Ctx, kind: "enquiry" | "booking", s: Parameters<typeof businessEmail>[1]) {
  const flags = { notified: false, acknowledged: false };
  if (!mailConfigured(ctx.env)) {
    console.warn("Emails skipped: RESEND_API_KEY and EMAIL_FROM must be set.");
    return flags;
  }
  const to = notifyList(ctx.env);
  if (to.length) {
    const m = businessEmail(kind, { ...s, interestLabel: s.interestLabel ? labelFor(s.interestLabel) : null });
    flags.notified = await sendEmail(ctx.env, { to, replyTo: s.email, ...m }, ctx.fetchImpl);
  } else {
    console.warn("Business notification skipped: NOTIFY_EMAIL is not set.");
  }
  const c = customerEmail(kind, s);
  flags.acknowledged = await sendEmail(ctx.env, { to: [s.email], replyTo: ctx.env.EMAIL_REPLY_TO, ...c }, ctx.fetchImpl);
  return flags;
}

const labelFor = (id: string) => (CATEGORY_IDS.includes(id) ? id.replace(/-/g, " ") : id);
