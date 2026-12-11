// Authenticated staff functions: staff invitations, booking emails, departure
// emails. Every handler (1) verifies the caller's Supabase JWT, (2) loads the
// caller's staff profile from the database with the service role, and (3) decides
// from THAT row, never from anything the client sent, whether the call is allowed.
// Dependencies are injected so the handlers are testable without Deno or a network.
import { bookingStatusEmail, departureEmail, sendEmail, staffInviteEmail, mailConfigured, type BookingMail, type DepartureInfo } from "./email.ts";
import { sendOrderConfirmation } from "./shop.ts";
import { corsHeaders, json, readJson } from "./http.ts";
import { limited } from "./ratelimit.ts";
import type { Ctx } from "./handlers.ts";

type C = Ctx & { env: Ctx["env"] & { SITE_URL?: string } };
const GENERIC = "Something went wrong. Please try again.";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const salt = (c: C) => c.env.RATE_LIMIT_SALT || "riftora";

type Profile = {
  user_id: string;
  role: "owner" | "staff";
  is_active: boolean;
  display_name: string | null;
  can_manage_bookings: boolean;
  can_manage_operations: boolean;
  can_manage_shop: boolean;
};
type Auth = { ok: true; uid: string; profile: Profile } | { ok: false; response: Response };

/** Verifies the bearer token and loads the caller's active staff profile. */
async function authenticate(req: Request, c: C, headers: Record<string, string>): Promise<Auth> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return { ok: false, response: json({ error: "Please sign in." }, 401, headers) };
  const { data, error } = await c.db.auth.getUser(m[1]);
  const uid = data?.user?.id;
  if (error || !uid) return { ok: false, response: json({ error: "Please sign in again." }, 401, headers) };
  const { data: p, error: pe } = await c.db
    .from("staff_profiles")
    .select("user_id, role, is_active, display_name, can_manage_bookings, can_manage_operations, can_manage_shop")
    .eq("user_id", uid)
    .maybeSingle();
  if (pe) {
    console.error("Staff lookup failed:", pe.message);
    return { ok: false, response: json({ error: GENERIC }, 500, headers) };
  }
  if (!p || !p.is_active) return { ok: false, response: json({ error: "You don't have access to this." }, 403, headers) };
  return { ok: true, uid, profile: p as Profile };
}

async function prologue(req: Request, ctx: Ctx) {
  const c = ctx as C;
  const headers = corsHeaders(req, c.env.ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") return { done: new Response(null, { status: 204, headers }), c, headers };
  const parsed = await readJson(req, headers);
  if (!parsed.ok) return { done: parsed.response, c, headers };
  return { body: parsed.body, c, headers };
}

// ===========================================================================
// staff-invite
// ===========================================================================
export type Preset = "booking" | "enquiry" | "operations" | "custom";
const PERMS = ["can_manage_bookings", "can_manage_enquiries", "can_manage_experiences", "can_manage_shop", "can_manage_operations"] as const;
type Flags = Record<(typeof PERMS)[number], boolean>;

/** Role presets. There is deliberately no preset (and no way) to grant the owner role from here. */
export function permissionsFor(preset: unknown, custom: unknown): Flags | null {
  const none: Flags = { can_manage_bookings: false, can_manage_enquiries: false, can_manage_experiences: false, can_manage_shop: false, can_manage_operations: false };
  if (preset === "booking") return { ...none, can_manage_bookings: true };
  if (preset === "enquiry") return { ...none, can_manage_enquiries: true };
  if (preset === "operations") return { ...none, can_manage_operations: true };
  if (preset === "custom") {
    if (!custom || typeof custom !== "object" || Array.isArray(custom)) return null;
    const src = custom as Record<string, unknown>;
    const out = { ...none };
    for (const k of PERMS) {
      if (src[k] !== undefined && typeof src[k] !== "boolean") return null;
      out[k] = src[k] === true;
    }
    return PERMS.some((k) => out[k]) ? out : null;
  }
  return null;
}

const INVITE_DAYS = 7;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000).toISOString();

export async function handleStaffInvite(req: Request, ctx: Ctx): Promise<Response> {
  const o = await prologue(req, ctx);
  if (o.done) return o.done;
  const { c, headers } = o;
  const body = o.body as Record<string, unknown>;
  try {
    const a = await authenticate(req, c, headers);
    if (!a.ok) return a.response;
    // Only an active owner may invite, resend or cancel. Checked against the database row.
    if (a.profile.role !== "owner") return json({ error: "Only an owner can manage invitations." }, 403, headers);
    if (await limited(c.db, "invite:user", a.uid, 30, 3600, salt(c))) return json({ error: "Too many invitation actions. Please try again later." }, 429, headers);

    const now = c.now ?? new Date();
    const site = (c.env.SITE_URL ?? "").replace(/\/$/, "");
    if (!site) return json({ error: "The site address (SITE_URL) is not configured on the server." }, 500, headers);
    const redirectTo = `${site}/admin`;

    if (body.action === "invite") return await invite(c, a, body, now, redirectTo, headers);
    if (body.action === "resend") return await resend(c, a, body, now, redirectTo, headers);
    if (body.action === "cancel") return await cancel(c, a, body, now, headers);
    return json({ error: "Unknown action." }, 400, headers);
  } catch (err) {
    console.error("staff-invite error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

async function invite(c: C, a: { uid: string; profile: Profile }, body: Record<string, unknown>, now: Date, redirectTo: string, headers: Record<string, string>) {
  const fieldErrors: Record<string, string> = {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) fieldErrors.email = "Enter a valid email address.";
  if (!fullName || fullName.length > 120) fieldErrors.fullName = "Enter the person's full name (up to 120 characters).";
  const preset = body.preset;
  if (!["booking", "enquiry", "operations", "custom"].includes(preset as string)) fieldErrors.preset = "Choose a role.";
  const flags = fieldErrors.preset ? null : permissionsFor(preset, body.permissions);
  if (!fieldErrors.preset && !flags) fieldErrors.permissions = "Choose at least one permission.";
  if (Object.keys(fieldErrors).length) return json({ error: "Please check the highlighted fields.", fieldErrors }, 400, headers);

  // Existing pending invitation for this email?
  const { data: pending, error: pErr } = await c.db.from("staff_invitations").select("id, status, expires_at").eq("email", email).eq("status", "pending").maybeSingle();
  if (pErr) { console.error("Invitation lookup failed:", pErr.message); return json({ error: GENERIC }, 500, headers); }
  if (pending) return json({ error: "This person already has a pending invitation. Use Resend instead.", code: "already_invited", invitationId: pending.id }, 409, headers);

  // Existing account?
  const { data: existingId, error: eErr } = await c.db.rpc("auth_user_id_by_email", { p_email: email });
  if (eErr) { console.error("Account lookup failed:", eErr.message); return json({ error: GENERIC }, 500, headers); }
  let userId: string | null = (existingId as string | null) ?? null;
  const existing = !!userId;
  if (userId) {
    const { data: sp } = await c.db.from("staff_profiles").select("user_id").eq("user_id", userId).maybeSingle();
    if (sp) return json({ error: "This person is already on the team. Edit their permissions from the team list.", code: "already_staff" }, 409, headers);
  }

  // 1) Send the invitation (new people) or the sign-in notice (existing accounts).
  let mailed = false;
  if (!existing) {
    const { data, error } = await c.db.auth.admin.inviteUserByEmail(email, { redirectTo, data: { full_name: fullName } });
    if (error || !data?.user?.id) {
      console.error("inviteUserByEmail failed:", error?.message);
      return json({ error: "The invitation email could not be sent. Check the email settings in Supabase and try again." }, 502, headers);
    }
    userId = data.user.id;
    mailed = true;
  } else {
    mailed = await sendEmail(c.env, { to: [email], ...staffInviteEmail({ name: fullName, inviterName: a.profile.display_name, signInUrl: redirectTo, existing: true }) }, c.fetchImpl);
  }

  // 2) Staff profile with ONLY the chosen permissions, role always 'staff'.
  const { error: spErr } = await c.db.from("staff_profiles").insert({ user_id: userId, role: "staff", display_name: fullName, is_active: true, ...flags });
  if (spErr) {
    console.error("Staff profile insert failed:", spErr.message);
    return json({ error: "The invitation was sent but the team profile could not be saved. Try inviting again." }, 500, headers);
  }

  // 3) Invitation record.
  const { data: inv, error: iErr } = await c.db.from("staff_invitations").insert({
    email, full_name: fullName, user_id: userId, preset, ...flags, status: "pending", existing_account: existing,
    invited_by: a.uid, expires_at: addDays(now, INVITE_DAYS), last_sent_at: mailed ? now.toISOString() : null, send_count: mailed ? 1 : 0,
  }).select("id").single();
  if (iErr) {
    console.error("Invitation insert failed:", iErr.message);
    return json({ error: "The team profile was created but the invitation record failed to save." }, 500, headers);
  }
  return json({ ok: true, invitationId: inv.id, existingAccount: existing, emailSent: mailed }, 200, headers);
}

async function loadInvitation(c: C, body: Record<string, unknown>, headers: Record<string, string>) {
  const id = body.invitationId;
  if (typeof id !== "string" || !UUID_RE.test(id)) return { err: json({ error: "Unknown invitation." }, 400, headers) };
  const { data: inv, error } = await c.db.from("staff_invitations").select("*").eq("id", id).maybeSingle();
  if (error) { console.error("Invitation lookup failed:", error.message); return { err: json({ error: GENERIC }, 500, headers) }; }
  if (!inv) return { err: json({ error: "Unknown invitation." }, 404, headers) };
  return { inv };
}

async function hasSignedIn(c: C, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const { data } = await c.db.auth.admin.getUserById(userId);
  return !!data?.user?.last_sign_in_at;
}

async function resend(c: C, a: { uid: string; profile: Profile }, body: Record<string, unknown>, now: Date, redirectTo: string, headers: Record<string, string>) {
  const l = await loadInvitation(c, body, headers);
  if (l.err) return l.err;
  const inv = l.inv;
  if (inv.status === "cancelled") return json({ error: "This invitation was cancelled. Send a new one instead." }, 409, headers);
  if (inv.status === "accepted" || (await hasSignedIn(c, inv.user_id))) return json({ error: "This person has already accepted." }, 409, headers);

  let sent = false;
  if (!inv.existing_account) {
    const { error } = await c.db.auth.admin.inviteUserByEmail(inv.email, { redirectTo, data: { full_name: inv.full_name } });
    if (!error) sent = true;
    else if (/already|registered|exists/i.test(error.message ?? "")) {
      // The invited account exists but has not signed in: email a fresh sign-in link ourselves.
      const { data: link, error: lErr } = await c.db.auth.admin.generateLink({ type: "magiclink", email: inv.email, options: { redirectTo } });
      if (!lErr && link?.properties?.action_link) {
        sent = await sendEmail(c.env, { to: [inv.email], ...staffInviteEmail({ name: inv.full_name, inviterName: a.profile.display_name, signInUrl: link.properties.action_link, existing: false }) }, c.fetchImpl);
      }
    } else console.error("Resend invite failed:", error.message);
  } else {
    sent = await sendEmail(c.env, { to: [inv.email], ...staffInviteEmail({ name: inv.full_name, inviterName: a.profile.display_name, signInUrl: redirectTo, existing: true }) }, c.fetchImpl);
  }
  if (!sent) return json({ error: "The email could not be sent. Check the email settings and try again." }, 502, headers);
  const { error: uErr } = await c.db.from("staff_invitations").update({
    expires_at: addDays(now, INVITE_DAYS), last_sent_at: now.toISOString(), send_count: (inv.send_count ?? 0) + 1,
  }).eq("id", inv.id);
  if (uErr) console.error("Invitation update failed:", uErr.message);
  return json({ ok: true, invitationId: inv.id, emailSent: true }, 200, headers);
}

async function cancel(c: C, _a: { uid: string; profile: Profile }, body: Record<string, unknown>, now: Date, headers: Record<string, string>) {
  const l = await loadInvitation(c, body, headers);
  if (l.err) return l.err;
  const inv = l.inv;
  if (inv.status === "cancelled") return json({ ok: true, alreadyCancelled: true }, 200, headers);
  if (inv.status === "accepted" || (await hasSignedIn(c, inv.user_id))) {
    return json({ error: "This person has already accepted. Deactivate them from the team list instead." }, 409, headers);
  }
  const { error } = await c.db.from("staff_invitations").update({ status: "cancelled", cancelled_at: now.toISOString() }).eq("id", inv.id);
  if (error) { console.error("Cancel failed:", error.message); return json({ error: GENERIC }, 500, headers); }
  // Take the dashboard access away. The profile is switched off, never removed.
  if (inv.user_id) {
    const { error: dErr } = await c.db.from("staff_profiles").update({ is_active: false }).eq("user_id", inv.user_id).eq("role", "staff");
    if (dErr) console.error("Deactivate on cancel failed:", dErr.message);
  }
  return json({ ok: true }, 200, headers);
}

// ===========================================================================
// booking-notify: customer email that follows the DATABASE status
// ===========================================================================
const BOOKING_COLS = "id, reference, status, customer_name, customer_email, experience_title, preferred_date, guests, departure_id";

async function departureInfo(c: C, id: string | null): Promise<DepartureInfo | null> {
  if (!id) return null;
  const { data } = await c.db.from("trip_departures")
    .select("experience_title, name, departure_date, return_date, departure_location, meeting_point, meeting_time, public_notes").eq("id", id).maybeSingle();
  if (!data) return null;
  return { experienceTitle: data.experience_title, name: data.name, date: data.departure_date, returnDate: data.return_date, location: data.departure_location, meetingPoint: data.meeting_point, meetingTime: data.meeting_time, publicNotes: data.public_notes };
}

/** Claim the (booking, key) slot first so two clicks never send two emails; release it if the send fails. */
async function sendOnce(c: C, bookingId: string, kind: string, key: string, by: string, to: string, mail: { subject: string; html: string }): Promise<"sent" | "duplicate" | "failed"> {
  const { error: cErr } = await c.db.from("booking_emails").insert({ booking_id: bookingId, kind, dedupe_key: key, sent_by: by });
  if (cErr) {
    if (/duplicate|unique|23505/i.test(`${cErr.message} ${cErr.code ?? ""}`)) return "duplicate";
    console.error("Email claim failed:", cErr.message);
    return "failed";
  }
  const ok = await sendEmail(c.env, { to: [to], ...mail, replyTo: c.env.EMAIL_REPLY_TO }, c.fetchImpl);
  if (!ok) await c.db.from("booking_emails").delete().eq("booking_id", bookingId).eq("dedupe_key", key);
  return ok ? "sent" : "failed";
}

export async function handleBookingNotify(req: Request, ctx: Ctx): Promise<Response> {
  const o = await prologue(req, ctx);
  if (o.done) return o.done;
  const { c, headers } = o;
  const body = o.body as Record<string, unknown>;
  try {
    const a = await authenticate(req, c, headers);
    if (!a.ok) return a.response;
    if (a.profile.role !== "owner" && !a.profile.can_manage_bookings) return json({ error: "You don't have access to this." }, 403, headers);
    if (typeof body.bookingId !== "string" || !UUID_RE.test(body.bookingId)) return json({ error: "Unknown booking." }, 400, headers);
    if (!mailConfigured(c.env)) return json({ ok: true, sent: false, reason: "email_not_configured" }, 200, headers);

    // The email is decided by the status stored in the database right now, never by the client.
    const { data: b, error } = await c.db.from("bookings").select(BOOKING_COLS).eq("id", body.bookingId).maybeSingle();
    if (error) { console.error("Booking lookup failed:", error.message); return json({ error: GENERIC }, 500, headers); }
    if (!b) return json({ error: "Unknown booking." }, 404, headers);
    if (!["confirmed", "rejected", "cancelled"].includes(b.status)) return json({ ok: true, sent: false, reason: "no_email_for_status", status: b.status }, 200, headers);

    const dep = await departureInfo(c, b.departure_id);
    const mail = bookingStatusEmail(b.status, { name: b.customer_name, reference: b.reference, experienceTitle: b.experience_title, preferredDate: b.preferred_date, guests: b.guests, departure: dep });
    const r = await sendOnce(c, b.id, b.status, b.status, a.uid, b.customer_email, mail);
    if (r === "failed") return json({ error: "The email could not be sent. You can try again." }, 502, headers);
    return json({ ok: true, sent: r === "sent", duplicate: r === "duplicate", status: b.status }, 200, headers);
  } catch (err) {
    console.error("booking-notify error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

// ===========================================================================
// order-notify: confirmation email after staff confirm an M-Pesa code
// ===========================================================================
export async function handleOrderNotify(req: Request, ctx: Ctx): Promise<Response> {
  const o = await prologue(req, ctx);
  if (o.done) return o.done;
  const { c, headers } = o;
  const body = o.body as Record<string, unknown>;
  try {
    const a = await authenticate(req, c, headers);
    if (!a.ok) return a.response;
    if (a.profile.role !== "owner" && !a.profile.can_manage_shop) return json({ error: "You don't have access to this." }, 403, headers);
    if (typeof body.orderId !== "string" || !UUID_RE.test(body.orderId)) return json({ error: "Unknown order." }, 400, headers);
    if (!mailConfigured(c.env)) return json({ ok: true, sent: false, reason: "email_not_configured" }, 200, headers);
    // sendOrderConfirmation only sends for an order the database says is paid, and only once.
    const r = await sendOrderConfirmation(c as any, body.orderId);
    if (r === "failed") return json({ error: "The email could not be sent. You can try again." }, 502, headers);
    return json({ ok: true, sent: r === "sent" }, 200, headers);
  } catch (err) {
    console.error("order-notify error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}

// ===========================================================================
// departure-notify: changes, cancellation, pre-trip reminder
// ===========================================================================
const MAX_RECIPIENTS = 100;

async function fingerprint(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function handleDepartureNotify(req: Request, ctx: Ctx): Promise<Response> {
  const o = await prologue(req, ctx);
  if (o.done) return o.done;
  const { c, headers } = o;
  const body = o.body as Record<string, unknown>;
  try {
    const a = await authenticate(req, c, headers);
    if (!a.ok) return a.response;
    if (a.profile.role !== "owner" && !a.profile.can_manage_operations) return json({ error: "You don't have access to this." }, 403, headers);
    const kind = body.kind;
    if (kind !== "changed" && kind !== "cancelled" && kind !== "reminder") return json({ error: "Unknown notice type." }, 400, headers);
    if (typeof body.departureId !== "string" || !UUID_RE.test(body.departureId)) return json({ error: "Unknown departure." }, 400, headers);
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
    if (!mailConfigured(c.env)) return json({ ok: true, sent: 0, reason: "email_not_configured" }, 200, headers);
    if (await limited(c.db, "departure-notify:user", a.uid, 20, 3600, salt(c))) return json({ error: "Too many notices just now. Please try again later." }, 429, headers);

    const { data: d, error } = await c.db.from("trip_departures").select("id, status, departure_date, cancelled_reason").eq("id", body.departureId).maybeSingle();
    if (error) { console.error("Departure lookup failed:", error.message); return json({ error: GENERIC }, 500, headers); }
    if (!d) return json({ error: "Unknown departure." }, 404, headers);
    // The notice must match what the database says about the departure.
    if (kind === "cancelled" && d.status !== "cancelled") return json({ error: "This departure is not cancelled." }, 409, headers);
    if (kind !== "cancelled" && ["cancelled", "completed"].includes(d.status)) return json({ error: "This departure is closed." }, 409, headers);
    if (kind === "reminder" && !["confirmed", "preparation", "open", "fully_booked"].includes(d.status)) return json({ error: "Reminders go out for upcoming departures only." }, 409, headers);

    const info = await departureInfo(c, d.id);
    if (!info) return json({ error: GENERIC }, 500, headers);
    const { data: rows, error: bErr } = await c.db.from("bookings").select(BOOKING_COLS).eq("departure_id", d.id);
    if (bErr) { console.error("Bookings lookup failed:", bErr.message); return json({ error: GENERIC }, 500, headers); }
    const wanted = kind === "cancelled" ? ["pending", "confirmed"] : ["confirmed"];
    const targets = (rows ?? []).filter((b: { status: string }) => wanted.includes(b.status)).slice(0, MAX_RECIPIENTS);

    // Same details + same notice = same key, so repeat clicks are harmless; a real change sends again.
    const key = kind === "cancelled" ? "cancelled" : kind === "reminder" ? `reminder:${d.departure_date}` : `changed:${await fingerprint(JSON.stringify([info.date, info.returnDate, info.location, info.meetingPoint, info.meetingTime, note]))}`;
    const dbKind = kind === "cancelled" ? "departure_cancelled" : kind === "reminder" ? "reminder" : "departure_changed";
    let sent = 0, duplicate = 0, failed = 0;
    for (const b of targets) {
      const mail = departureEmail(kind, { name: b.customer_name, reference: b.reference, experienceTitle: b.experience_title, departure: info }, { note, reason: d.cancelled_reason });
      const r = await sendOnce(c, b.id, dbKind, key, a.uid, b.customer_email, mail);
      if (r === "sent") sent++; else if (r === "duplicate") duplicate++; else failed++;
    }
    return json({ ok: true, sent, duplicate, failed, recipients: targets.length }, 200, headers);
  } catch (err) {
    console.error("departure-notify error:", (err as Error)?.message);
    return json({ error: GENERIC }, 500, headers);
  }
}
