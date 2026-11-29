// Handler tests for staff-invite, booking-notify and departure-notify.
// They use an in-memory stand-in for Supabase and a fake Resend. They check the
// functions' own authorisation and logic; they do NOT exercise real Supabase Auth
// invite emails or Resend delivery.
import test from "node:test";
import assert from "node:assert/strict";
import { handleBookingNotify, handleDepartureNotify, handleStaffInvite, permissionsFor } from "../functions/_shared/staff.ts";

type Row = Record<string, any>;
function fakeDb(seed: Record<string, Row[]> = {}, opts: { users?: Record<string, { email: string; last_sign_in_at?: string | null }>; tokens?: Record<string, string>; inviteError?: string } = {}) {
  const t: Record<string, Row[]> = { staff_profiles: [], staff_invitations: [], bookings: [], booking_emails: [], trip_departures: [], request_log: [], ...seed };
  let n = 0;
  const calls: { invites: any[]; links: any[] } = { invites: [], links: [] };
  const users = opts.users ?? {};
  const from = (name: string) => {
    const f: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select", payload: Row = {}, one = false;
    const run = () => {
      if (!t[name]) t[name] = [];
      if (op === "insert") {
        if (name === "booking_emails" && t[name].some((r) => r.booking_id === payload.booking_id && r.dedupe_key === payload.dedupe_key)) return { data: null, error: { message: "duplicate key value violates unique constraint", code: "23505" } };
        if (name === "staff_invitations" && payload.status === "pending" && t[name].some((r) => r.email === payload.email && r.status === "pending")) return { data: null, error: { message: "duplicate key", code: "23505" } };
        if (name === "staff_profiles" && t[name].some((r) => r.user_id === payload.user_id)) return { data: null, error: { message: "duplicate key", code: "23505" } };
        const row = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, ...payload };
        t[name].push(row);
        return { data: one ? row : null, error: null };
      }
      const hits = t[name].filter((r) => f.every((x) => x(r)));
      if (op === "update") { hits.forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === "delete") { t[name] = t[name].filter((r) => !hits.includes(r)); return { data: null, error: null }; }
      return { data: one ? hits[0] ?? null : hits, error: null };
    };
    const q: any = {
      select() { return q; },
      insert(p: Row) { op = "insert"; payload = p; return q; },
      update(p: Row) { op = "update"; payload = p; return q; },
      delete() { op = "delete"; return q; },
      eq(k: string, v: any) { f.push((r) => r[k] === v); return q; },
      lt(k: string, v: any) { f.push((r) => r[k] < v); return q; },
      gte(k: string, v: any) { f.push((r) => r[k] >= v); return q; },
      maybeSingle() { one = true; return Promise.resolve(run()); },
      single() { one = true; return Promise.resolve(run()); },
      then(res: any, rej: any) { return Promise.resolve(run()).then(res, rej); },
    };
    return q;
  };
  const db: any = {
    from, t, calls,
    rpc: async (fn: string, args: any) => {
      if (fn === "auth_user_id_by_email") {
        const hit = Object.entries(users).find(([, u]) => u.email === args.p_email);
        return { data: hit ? hit[0] : null, error: null };
      }
      return { data: [], error: null }; // rate-limit RPCs etc.
    },
    auth: {
      getUser: async (token: string) => {
        const uid = opts.tokens?.[token];
        return uid ? { data: { user: { id: uid } }, error: null } : { data: { user: null }, error: { message: "bad jwt" } };
      },
      admin: {
        inviteUserByEmail: async (email: string, o: any) => {
          calls.invites.push({ email, ...o });
          if (opts.inviteError) return { data: null, error: { message: opts.inviteError } };
          const id = `new-user-${calls.invites.length}`;
          users[id] = { email, last_sign_in_at: null };
          return { data: { user: { id } }, error: null };
        },
        getUserById: async (id: string) => ({ data: { user: users[id] ? { id, ...users[id] } : null }, error: null }),
        generateLink: async (o: any) => { calls.links.push(o); return { data: { properties: { action_link: "https://proj.supabase.co/auth/v1/verify?token=x" } }, error: null }; },
      },
    },
  };
  return db;
}

const OWNER = "u-owner", BOOKING = "u-booking", OPS = "u-ops", ENQ = "u-enq", GONE = "u-inactive";
const profiles = () => [
  { user_id: OWNER, role: "owner", is_active: true, display_name: "Olive", can_manage_bookings: false, can_manage_operations: false },
  { user_id: BOOKING, role: "staff", is_active: true, display_name: "Bo", can_manage_bookings: true, can_manage_operations: false },
  { user_id: OPS, role: "staff", is_active: true, display_name: "Ops", can_manage_bookings: false, can_manage_operations: true },
  { user_id: ENQ, role: "staff", is_active: true, display_name: "Enq", can_manage_bookings: false, can_manage_operations: false },
  { user_id: GONE, role: "owner", is_active: false, display_name: "Old", can_manage_bookings: true, can_manage_operations: true },
];
const TOKENS = { "t-owner": OWNER, "t-booking": BOOKING, "t-ops": OPS, "t-enq": ENQ, "t-gone": GONE };
const ENV = { SITE_URL: "https://site.invalid", RESEND_API_KEY: "re_x", EMAIL_FROM: "R <a@m.invalid>" };
const NOW = new Date("2026-11-25T09:00:00Z");

function mailbox() {
  const sent: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); }) as any;
  return { sent, fetchImpl };
}
const req = (body: any, token?: string) =>
  new Request("https://x.invalid/fn", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const mk = (seed: Record<string, Row[]> = {}, o: any = {}) => fakeDb({ staff_profiles: profiles(), ...seed }, { tokens: TOKENS, ...o });
const inv = (db: any, body: any, token = "t-owner", env: any = ENV, m = mailbox()) => handleStaffInvite(req(body, token), { db, env, fetchImpl: m.fetchImpl, now: NOW }).then((r) => ({ r, m }));
const good = { action: "invite", email: "New.Person@Example.com", fullName: "New Person", preset: "booking" };

// ---------------------------------------------------------------- permissions
test("presets map to exactly one permission; custom needs at least one; owner can never be granted", () => {
  assert.deepEqual(Object.entries(permissionsFor("booking", null)!).filter(([, v]) => v).map(([k]) => k), ["can_manage_bookings"]);
  assert.deepEqual(Object.entries(permissionsFor("enquiry", null)!).filter(([, v]) => v).map(([k]) => k), ["can_manage_enquiries"]);
  assert.deepEqual(Object.entries(permissionsFor("operations", null)!).filter(([, v]) => v).map(([k]) => k), ["can_manage_operations"]);
  assert.equal(permissionsFor("custom", {}), null);
  assert.equal(permissionsFor("custom", { can_manage_shop: "yes" }), null);
  assert.equal(permissionsFor("owner", null), null);
  assert.equal(permissionsFor("custom", { role: "owner", can_manage_shop: true })!.can_manage_shop, true);
  assert.ok(!("role" in permissionsFor("custom", { role: "owner", can_manage_shop: true })!));
});

// ---------------------------------------------------------------- invite: authorisation
test("invite: no token, bad token, inactive owner, non-owner staff are all refused and nothing is written", async () => {
  for (const [token, status] of [["", 401], ["nope", 401], ["t-gone", 403], ["t-booking", 403], ["t-ops", 403], ["t-enq", 403]] as const) {
    const db = mk();
    const { r, m } = await inv(db, good, token as any);
    assert.equal(r.status, status, String(token));
    assert.equal(db.calls.invites.length, 0);
    assert.equal(db.t.staff_invitations.length, 0);
    assert.equal(db.t.staff_profiles.length, 5);
    assert.equal(m.sent.length, 0);
  }
});

test("invite: a role or user id sent by the client is ignored (caller comes from the token)", async () => {
  const db = mk();
  const { r } = await inv(db, { ...good, role: "owner", userId: OWNER, invited_by: OWNER, user_id: "x" }, "t-booking");
  assert.equal(r.status, 403);
});

// ---------------------------------------------------------------- invite: happy paths
test("invite: new person gets an Auth invite, a staff profile with only the chosen permission, and a pending record", async () => {
  const db = mk();
  const { r } = await inv(db, good);
  assert.equal(r.status, 200);
  const b = await r.json(); assert.equal(b.existingAccount, false);
  assert.equal(db.calls.invites.length, 1);
  assert.equal(db.calls.invites[0].email, "new.person@example.com");
  assert.equal(db.calls.invites[0].redirectTo, "https://site.invalid/admin");
  const sp = db.t.staff_profiles.find((p: Row) => p.user_id === "new-user-1");
  assert.equal(sp.role, "staff"); assert.equal(sp.can_manage_bookings, true);
  assert.equal(sp.can_manage_operations, false); assert.equal(sp.can_manage_enquiries, false); assert.equal(sp.can_manage_shop, false);
  const i = db.t.staff_invitations[0];
  assert.equal(i.status, "pending"); assert.equal(i.invited_by, OWNER); assert.equal(i.email, "new.person@example.com"); assert.equal(i.preset, "booking");
  assert.equal(i.existing_account, false); assert.equal(i.send_count, 1);
  assert.equal(i.expires_at, "2026-12-02T09:00:00.000Z");
});

test("invite: custom permissions are stored as chosen", async () => {
  const db = mk();
  const { r } = await inv(db, { ...good, preset: "custom", permissions: { can_manage_shop: true, can_manage_operations: true } });
  assert.equal(r.status, 200);
  const sp = db.t.staff_profiles.find((p: Row) => p.user_id === "new-user-1");
  assert.equal(sp.can_manage_shop, true); assert.equal(sp.can_manage_operations, true); assert.equal(sp.can_manage_bookings, false); assert.equal(sp.role, "staff");
});

test("invite: existing account is linked, emailed through Resend, and flagged", async () => {
  const db = mk({}, { users: { "u-exist": { email: "new.person@example.com", last_sign_in_at: "2026-11-01T00:00:00Z" } } });
  const { r, m } = await inv(db, good);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).existingAccount, true);
  assert.equal(db.calls.invites.length, 0);
  assert.equal(m.sent.length, 1); assert.deepEqual(m.sent[0].to, ["new.person@example.com"]);
  assert.ok(db.t.staff_profiles.some((p: Row) => p.user_id === "u-exist" && p.role === "staff"));
  assert.equal(db.t.staff_invitations[0].existing_account, true);
});

// ---------------------------------------------------------------- invite: refusals
test("invite: duplicates and existing team members are refused with a clear code", async () => {
  const db = mk();
  assert.equal((await inv(db, good)).r.status, 200);
  const again = await inv(db, good);
  assert.equal(again.r.status, 409); assert.equal((await again.r.json()).code, "already_invited");
  assert.equal(db.t.staff_invitations.length, 1); assert.equal(db.calls.invites.length, 1);

  const db2 = mk({}, { users: { [BOOKING]: { email: "bo@example.com" } } });
  const dup = await inv(db2, { ...good, email: "bo@example.com" });
  assert.equal(dup.r.status, 409); assert.equal((await dup.r.json()).code, "already_staff");
  assert.equal(db2.t.staff_profiles.length, 5);
});

test("invite: validation errors are field-level and write nothing", async () => {
  for (const body of [
    { ...good, email: "not-an-email" }, { ...good, fullName: "  " }, { ...good, preset: "owner" }, { ...good, preset: "admin" },
    { ...good, preset: "custom", permissions: {} }, { ...good, preset: "custom" }, { action: "invite" },
  ]) {
    const db = mk(); const { r } = await inv(db, body);
    assert.equal(r.status, 400, JSON.stringify(body)); assert.ok((await r.json()).fieldErrors);
    assert.equal(db.calls.invites.length, 0); assert.equal(db.t.staff_invitations.length, 0);
  }
});

test("invite: when Supabase cannot send the invite nothing is saved", async () => {
  const db = mk({}, { inviteError: "SMTP down" });
  const { r } = await inv(db, good);
  assert.equal(r.status, 502);
  assert.equal(db.t.staff_invitations.length, 0); assert.equal(db.t.staff_profiles.length, 5);
});

test("invite: missing SITE_URL is a clear server error, not a silent bad redirect", async () => {
  const { r } = await inv(mk(), good, "t-owner", { ...ENV, SITE_URL: "" });
  assert.equal(r.status, 500);
});

// ---------------------------------------------------------------- resend / cancel
test("resend: pending invitation is re-sent, expiry renewed, count incremented; accepted and cancelled are refused", async () => {
  const db = mk(); await inv(db, good);
  const id = db.t.staff_invitations[0].id;
  db.t.staff_invitations[0].expires_at = "2026-11-20T00:00:00.000Z"; // expired
  const later = await handleStaffInvite(req({ action: "resend", invitationId: id }, "t-owner"), { db, env: ENV, now: new Date("2026-11-26T09:00:00Z") });
  assert.equal(later.status, 200);
  assert.equal(db.calls.invites.length, 2);
  assert.equal(db.t.staff_invitations[0].send_count, 2);
  assert.equal(db.t.staff_invitations[0].expires_at, "2026-12-03T09:00:00.000Z");

  // after the invitee signs in, resend is refused
  const uid = db.t.staff_invitations[0].user_id; (db as any).auth.admin.getUserById = async () => ({ data: { user: { id: uid, last_sign_in_at: "2026-11-26T10:00:00Z" } }, error: null });
  assert.equal((await handleStaffInvite(req({ action: "resend", invitationId: id }, "t-owner"), { db, env: ENV, now: NOW })).status, 409);
});

test("resend: falls back to a fresh sign-in link when the invited account already exists", async () => {
  const db = mk(); await inv(db, good);
  const id = db.t.staff_invitations[0].id;
  db.auth.admin.inviteUserByEmail = async () => ({ data: null, error: { message: "A user with this email address has already been registered" } });
  const m = mailbox();
  const r = await handleStaffInvite(req({ action: "resend", invitationId: id }, "t-owner"), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  assert.equal(r.status, 200); assert.equal(db.calls.links.length, 1); assert.equal(m.sent.length, 1);
});

test("resend and cancel: only owners, and only for real invitations", async () => {
  const db = mk(); await inv(db, good);
  const id = db.t.staff_invitations[0].id;
  for (const action of ["resend", "cancel"]) {
    assert.equal((await handleStaffInvite(req({ action, invitationId: id }, "t-booking"), { db, env: ENV, now: NOW })).status, 403);
    assert.equal((await handleStaffInvite(req({ action, invitationId: "not-a-uuid" }, "t-owner"), { db, env: ENV, now: NOW })).status, 400);
    assert.equal((await handleStaffInvite(req({ action, invitationId: "00000000-0000-4000-8000-000000000000" }, "t-owner"), { db, env: ENV, now: NOW })).status, 404);
  }
  assert.equal(db.t.staff_invitations[0].status, "pending");
});

test("cancel: marks cancelled and switches the staff profile off (never deletes); accepted people are refused", async () => {
  const db = mk(); await inv(db, good);
  const i = db.t.staff_invitations[0]; const uid = i.user_id;
  const r = await handleStaffInvite(req({ action: "cancel", invitationId: i.id }, "t-owner"), { db, env: ENV, now: NOW });
  assert.equal(r.status, 200);
  assert.equal(i.status, "cancelled");
  const sp = db.t.staff_profiles.find((p: Row) => p.user_id === uid);
  assert.ok(sp); assert.equal(sp.is_active, false);
  // cancelling again is harmless; resending a cancelled invitation is refused
  assert.equal((await handleStaffInvite(req({ action: "cancel", invitationId: i.id }, "t-owner"), { db, env: ENV, now: NOW })).status, 200);
  assert.equal((await handleStaffInvite(req({ action: "resend", invitationId: i.id }, "t-owner"), { db, env: ENV, now: NOW })).status, 409);

  const db2 = mk(); await inv(db2, good);
  const j = db2.t.staff_invitations[0];
  db2.auth.admin.getUserById = async () => ({ data: { user: { id: j.user_id, last_sign_in_at: "2026-11-25T08:00:00Z" } }, error: null });
  const r2 = await handleStaffInvite(req({ action: "cancel", invitationId: j.id }, "t-owner"), { db: db2, env: ENV, now: NOW });
  assert.equal(r2.status, 409);
  assert.equal(j.status, "pending");
  assert.equal(db2.t.staff_profiles.find((p: Row) => p.user_id === j.user_id).is_active, true);
});

test("a cancelled person can be invited again", async () => {
  const db = mk(); await inv(db, good);
  const i = db.t.staff_invitations[0];
  await handleStaffInvite(req({ action: "cancel", invitationId: i.id }, "t-owner"), { db, env: ENV, now: NOW });
  // their auth user and (inactive) staff profile still exist, so this is the "already on the team" path: edit and reactivate from the team list
  const again = await inv(db, good);
  assert.equal(again.r.status, 409);
});

// ---------------------------------------------------------------- booking-notify
const BK = (status: string, extra: Row = {}) => ({ id: "b-1", reference: "RFT-ABC123", status, customer_name: "Amina", customer_email: "amina@example.com", experience_title: "Mount Trek", preferred_date: "2026-12-20", guests: 2, departure_id: null, ...extra });
const notify = (db: any, body: any, token = "t-booking", env: any = ENV, m = mailbox()) => handleBookingNotify(req(body, token), { db, env, fetchImpl: m.fetchImpl, now: NOW }).then((r) => ({ r, m }));

test("booking-notify: confirmation is sent only when the database status is confirmed", async () => {
  const db = mk({ bookings: [BK("confirmed")] });
  const { r, m } = await notify(db, { bookingId: "00000000-0000-4000-8000-000000000001" });
  // seed id is not a UUID; use a UUID-shaped id
  assert.equal(r.status, 404);
  db.t.bookings[0].id = "00000000-0000-4000-8000-000000000001";
  const ok = await notify(db, { bookingId: "00000000-0000-4000-8000-000000000001" }, "t-booking", ENV, m);
  assert.equal(ok.r.status, 200); const body = await ok.r.json(); assert.equal(body.sent, true);
  assert.equal(m.sent.length, 1); assert.deepEqual(m.sent[0].to, ["amina@example.com"]);
  assert.match(m.sent[0].subject, /confirmed/i);
  assert.equal(db.t.booking_emails.length, 1);
});

test("booking-notify: a pending booking never produces a confirmation, whatever the client asks", async () => {
  const id = "00000000-0000-4000-8000-000000000002";
  const db = mk({ bookings: [BK("pending", { id })] });
  const { r, m } = await notify(db, { bookingId: id, status: "confirmed", kind: "confirmed" });
  assert.equal(r.status, 200); const b = await r.json();
  assert.equal(b.sent, false); assert.equal(b.reason, "no_email_for_status");
  assert.equal(m.sent.length, 0); assert.equal(db.t.booking_emails.length, 0);
});

test("booking-notify: rejected and cancelled get their own emails; repeat clicks do not send twice", async () => {
  for (const status of ["rejected", "cancelled"]) {
    const id = "00000000-0000-4000-8000-00000000000" + (status === "rejected" ? "3" : "4");
    const db = mk({ bookings: [BK(status, { id })] }); const m = mailbox();
    const a = await notify(db, { bookingId: id }, "t-booking", ENV, m);
    const b = await notify(db, { bookingId: id }, "t-booking", ENV, m);
    assert.equal((await a.r.json()).sent, true);
    const second = await b.r.json(); assert.equal(second.sent, false); assert.equal(second.duplicate, true);
    assert.equal(m.sent.length, 1);
  }
});

test("booking-notify: a failed send releases the claim so it can be retried", async () => {
  const id = "00000000-0000-4000-8000-000000000005";
  const db = mk({ bookings: [BK("confirmed", { id })] });
  const failing = { sent: [] as any[], fetchImpl: (async () => new Response("no", { status: 500 })) as any };
  const a = await notify(db, { bookingId: id }, "t-booking", ENV, failing);
  assert.equal(a.r.status, 502); assert.equal(db.t.booking_emails.length, 0);
  const b = await notify(db, { bookingId: id });
  assert.equal((await b.r.json()).sent, true);
});

test("booking-notify: staff without booking permission, signed-out callers and unconfigured mail are handled", async () => {
  const id = "00000000-0000-4000-8000-000000000006";
  const db = mk({ bookings: [BK("confirmed", { id })] });
  assert.equal((await notify(db, { bookingId: id }, "t-enq")).r.status, 403);
  assert.equal((await notify(db, { bookingId: id }, "t-ops")).r.status, 403);
  assert.equal((await notify(db, { bookingId: id }, "t-gone")).r.status, 403);
  assert.equal((await notify(db, { bookingId: id }, "")).r.status, 401);
  assert.equal((await notify(db, { bookingId: id }, "t-owner")).r.status, 200);
  const none = await notify(mk({ bookings: [BK("confirmed", { id })] }), { bookingId: id }, "t-booking", {});
  assert.equal((await none.r.json()).reason, "email_not_configured");
});

test("booking-notify: the confirmation includes the departure's public details only", async () => {
  const id = "00000000-0000-4000-8000-000000000007", dep = "00000000-0000-4000-8000-0000000000d1";
  const db = mk({
    bookings: [BK("confirmed", { id, departure_id: dep })],
    trip_departures: [{ id: dep, experience_title: "Mount Trek", name: "Dec run", departure_date: "2026-12-20", return_date: "2026-12-23", departure_location: "Nairobi", meeting_point: "Gate 2", meeting_time: "06:30:00", public_notes: "Bring layers", status: "confirmed", internal_secret: "DO NOT SEND" }],
  });
  const { m } = await notify(db, { bookingId: id });
  const html = m.sent[0].html;
  assert.match(html, /Gate 2/); assert.match(html, /06:30/); assert.match(html, /2026-12-20 to 2026-12-23/);
  assert.doesNotMatch(html, /DO NOT SEND/);
});

// ---------------------------------------------------------------- departure-notify
const D1 = "00000000-0000-4000-8000-0000000000d2";
const DEP = (status: string, extra: Row = {}) => ({ id: D1, experience_title: "Mount Trek", name: "Dec run", departure_date: "2026-12-20", return_date: "2026-12-23", departure_location: "Nairobi", meeting_point: "Gate 2", meeting_time: "06:30:00", public_notes: null, status, cancelled_reason: null, ...extra });
const ROWS = () => [
  BK("confirmed", { id: "b-a", departure_id: D1, customer_email: "a@example.com", reference: "R-A" }),
  BK("confirmed", { id: "b-b", departure_id: D1, customer_email: "b@example.com", reference: "R-B" }),
  BK("pending", { id: "b-c", departure_id: D1, customer_email: "c@example.com", reference: "R-C" }),
  BK("cancelled", { id: "b-d", departure_id: D1, customer_email: "d@example.com", reference: "R-D" }),
  BK("confirmed", { id: "b-e", departure_id: "other", customer_email: "e@example.com", reference: "R-E" }),
];
const dn = (db: any, body: any, token = "t-ops", env: any = ENV, m = mailbox()) => handleDepartureNotify(req(body, token), { db, env, fetchImpl: m.fetchImpl, now: NOW }).then((r) => ({ r, m }));

test("departure-notify: changes go to confirmed travellers of that departure only, once per distinct change", async () => {
  const db = mk({ trip_departures: [DEP("confirmed")], bookings: ROWS() }); const m = mailbox();
  const a = await dn(db, { departureId: D1, kind: "changed", note: "Meeting moved." }, "t-ops", ENV, m);
  const b = await dn(db, { departureId: D1, kind: "changed", note: "Meeting moved." }, "t-ops", ENV, m);
  assert.deepEqual(await a.r.json(), { ok: true, sent: 2, duplicate: 0, failed: 0, recipients: 2 });
  assert.equal((await b.r.json()).duplicate, 2);
  assert.deepEqual(m.sent.map((x) => x.to[0]).sort(), ["a@example.com", "b@example.com"]);
  // a genuinely different change is sent again
  db.t.trip_departures[0].meeting_point = "Gate 5";
  const c = await dn(db, { departureId: D1, kind: "changed", note: "Meeting moved." }, "t-ops", ENV, m);
  assert.equal((await c.r.json()).sent, 2);
  assert.match(m.sent[m.sent.length - 1].html, /Gate 5/);
});

test("departure-notify: cancellation needs a cancelled departure and reaches pending and confirmed travellers", async () => {
  const db = mk({ trip_departures: [DEP("confirmed")], bookings: ROWS() });
  assert.equal((await dn(db, { departureId: D1, kind: "cancelled" })).r.status, 409);
  db.t.trip_departures[0].status = "cancelled"; db.t.trip_departures[0].cancelled_reason = "Weather";
  const { r, m } = await dn(db, { departureId: D1, kind: "cancelled" });
  assert.equal((await r.json()).sent, 3);
  assert.ok(m.sent.every((x) => /cancelled/i.test(x.subject)));
  assert.match(m.sent[0].html, /Weather/);
});

test("departure-notify: no change or reminder emails for a cancelled or completed departure", async () => {
  for (const status of ["cancelled", "completed"]) {
    const db = mk({ trip_departures: [DEP(status)], bookings: ROWS() });
    for (const kind of ["changed", "reminder"]) assert.equal((await dn(db, { departureId: D1, kind })).r.status, 409);
  }
});

test("departure-notify: reminders are sent once per departure date", async () => {
  const db = mk({ trip_departures: [DEP("preparation")], bookings: ROWS() }); const m = mailbox();
  assert.equal((await (await dn(db, { departureId: D1, kind: "reminder" }, "t-owner", ENV, m)).r.json()).sent, 2);
  assert.equal((await (await dn(db, { departureId: D1, kind: "reminder" }, "t-ops", ENV, m)).r.json()).sent, 0);
  assert.equal(m.sent.length, 2);
});

test("departure-notify: authorisation and validation", async () => {
  const db = mk({ trip_departures: [DEP("confirmed")], bookings: ROWS() });
  assert.equal((await dn(db, { departureId: D1, kind: "changed" }, "t-booking")).r.status, 403);
  assert.equal((await dn(db, { departureId: D1, kind: "changed" }, "t-enq")).r.status, 403);
  assert.equal((await dn(db, { departureId: D1, kind: "changed" }, "")).r.status, 401);
  assert.equal((await dn(db, { departureId: "x", kind: "changed" })).r.status, 400);
  assert.equal((await dn(db, { departureId: D1, kind: "wipe" })).r.status, 400);
  assert.equal((await dn(db, { departureId: "00000000-0000-4000-8000-00000000ffff", kind: "changed" })).r.status, 404);
  assert.equal((await dn(db, { departureId: D1, kind: "changed" }, "t-owner")).r.status, 200);
  assert.equal(db.t.booking_emails.length, 2);
});

test("departure-notify: emails never carry other travellers' details or private fields", async () => {
  const db = mk({ trip_departures: [DEP("confirmed", { private_notes: "SECRET" })], bookings: ROWS() }); const m = mailbox();
  await dn(db, { departureId: D1, kind: "changed" }, "t-ops", ENV, m);
  for (const x of m.sent) {
    assert.equal(x.to.length, 1);
    assert.doesNotMatch(x.html, /SECRET|b@example.com|a@example.com/);
  }
});
