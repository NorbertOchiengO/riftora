// Run: see supabase/tests/README.md. Uses an in-memory stand-in for the
// database client and a fake Resend, so it checks the functions' own logic
// (validation, rules, rate limits, emails), not Supabase itself.
import test from "node:test";
import assert from "node:assert/strict";
import { handleBooking, handleEnquiry, handleReview } from "../functions/_shared/handlers.ts";

type Row = Record<string, any>;
function fakeDb(seed: Record<string, Row[]> = {}, failTables: string[] = []) {
  const t: Record<string, Row[]> = { experiences: [], enquiries: [], bookings: [], testimonials: [], request_log: [], ...seed };
  let n = 0;
  const rpcData: Record<string, any[]> = {};
  const rpc = async (fn: string, args: any) => ({ data: rpcData[fn + ":" + (args?.p_experience ?? "")] ?? [], error: failTables.includes("rpc") ? { message: "boom" } : null });
  const from = (name: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row = {};
    let head = false, wantRow = false;
    const run = () => {
      if (failTables.includes(name)) return { data: null, error: { message: "boom" }, count: null };
      if (op === "insert") {
        if (name === "bookings" && (db as any).insertError) return { data: null, error: { message: (db as any).insertError } };
        const row: Row = { id: `id-${++n}`, ...payload, created_at: new Date().toISOString() };
        if (name === "bookings") { row.reference = `RFT-TEST${n}`; row.status = "pending"; } // DB trigger forces pending
        if (name === "testimonials") { row.status = "pending"; row.approved = false; }
        t[name].push(row);
        return { data: wantRow ? row : null, error: null };
      }
      const hits = t[name].filter((r) => filters.every((f) => f(r)));
      if (op === "update") { hits.forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === "delete") { t[name] = t[name].filter((r) => !hits.includes(r)); return { data: null, error: null }; }
      return { data: wantRow ? hits[0] ?? null : hits, error: null, count: head ? hits.length : null };
    };
    const q: any = {
      select() { return q; },
      insert(p: Row) { op = "insert"; payload = p; return q; },
      update(p: Row) { op = "update"; payload = p; return q; },
      delete() { op = "delete"; return q; },
      eq(k: string, v: any) { filters.push((r) => r[k] === v); return q; },
      lt(k: string, v: any) { filters.push((r) => r[k] < v); return q; },
      gte(k: string, v: any) { filters.push((r) => r[k] >= v); return q; },
      maybeSingle() { wantRow = true; return Promise.resolve(run()); },
      single() { wantRow = true; return Promise.resolve(run()); },
      then(res: any, rej: any) { return Promise.resolve(run()).then(res, rej); },
    };
    // select(..., {head:true}) support
    const origSelect = q.select;
    q.select = (_c?: string, o?: any) => { if (o?.head) head = true; if (op === "insert") wantRow = true; return origSelect(); };
    return q;
  };
  const db: any = { from, rpc, t, rpcData };
  return db;
}

const NOW = new Date("2026-11-22T09:00:00Z");
const ENV = { RESEND_API_KEY: "re_test", EMAIL_FROM: "RIFTORA <hello@mail.invalid>", NOTIFY_EMAIL: "team@mail.invalid, owner@mail.invalid" };
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://x.invalid/fn", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9", ...headers }, body: JSON.stringify(body) });

function mailbox() {
  const sent: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); }) as typeof fetch;
  return { sent, fetchImpl };
}

const goodEnquiry = { name: "Amina", email: "Amina@Example.com", message: "Hello there", experienceId: "reef-discovery" };
const bookable = { id: "reef-discovery", title: "Reef Discovery", booking_mode: "both", is_active: true, price_from: "1500", price_currency: "KES", available_from: "2026-12-01", available_to: "2027-03-01", min_group_size: 2, max_group_size: 8 };
const goodBooking = { name: "Amina", email: "amina@example.com", phone: "+254 700 000 000", experienceId: "reef-discovery", preferredDate: "2026-12-20", guests: 3 };

test("enquiry: saves, derives title server-side, emails team and customer", async () => {
  const db = fakeDb(); const m = mailbox();
  const res = await handleEnquiry(post({ ...goodEnquiry, experienceTitle: "FAKE TITLE <script>" }), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  assert.equal(res.status, 200);
  const body = await res.json(); assert.equal(body.ok, true); assert.equal(body.acknowledged, true);
  assert.equal(db.t.enquiries[0].experience_title, "Reef Discovery");
  assert.equal(db.t.enquiries[0].email, "amina@example.com");
  assert.equal(db.t.enquiries[0].notified, true); assert.equal(db.t.enquiries[0].acknowledged, true);
  assert.equal(m.sent.length, 2);
  assert.deepEqual(m.sent[0].to, ["team@mail.invalid", "owner@mail.invalid"]);
  assert.equal(m.sent[0].reply_to, "amina@example.com");
  assert.deepEqual(m.sent[1].to, ["amina@example.com"]);
});

test("enquiry: html in user fields is escaped in emails", async () => {
  const db = fakeDb(); const m = mailbox();
  await handleEnquiry(post({ ...goodEnquiry, name: "<img src=x onerror=1>", message: "<b>hi</b>" }), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  for (const mail of m.sent) { assert.ok(!mail.html.includes("<img src=x"), "raw tag leaked"); assert.ok(!mail.html.includes("<b>hi</b>")); }
  assert.ok(m.sent[0].html.includes("&lt;img"));
});

test("enquiry: header injection attempts cannot add lines to the subject", async () => {
  const db = fakeDb(); const m = mailbox();
  await handleEnquiry(post({ ...goodEnquiry, name: "Eve\r\nBcc: evil@x.io" }), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  assert.ok(!/[\r\n]/.test(m.sent[0].subject));
});

test("enquiry: general enquiry with a category, no experience", async () => {
  const db = fakeDb();
  const res = await handleEnquiry(post({ name: "A", email: "a@b.co", message: "hi", interestCategory: "wildlife-safari" }), { db, env: {}, now: NOW });
  assert.equal(res.status, 200);
  assert.equal(db.t.enquiries[0].interest_category, "wildlife-safari");
  assert.equal(db.t.enquiries[0].experience_id, null);
});

test("enquiry: unknown experience and category rejected", async () => {
  const db = fakeDb();
  assert.equal((await handleEnquiry(post({ ...goodEnquiry, experienceId: "made-up" }), { db, env: {}, now: NOW })).status, 400);
  assert.equal((await handleEnquiry(post({ name: "A", email: "a@b.co", message: "hi", interestCategory: "nope" }), { db, env: {}, now: NOW })).status, 400);
  assert.equal(db.t.enquiries.length, 0);
});

test("enquiry: invalid input returns field errors; non-string values not coerced", async () => {
  const db = fakeDb();
  const res = await handleEnquiry(post({ name: ["x"], email: "nope", message: "", guests: 9999, preferredDate: "2020-01-01" }), { db, env: {}, now: NOW });
  const b = await res.json();
  assert.equal(res.status, 400);
  for (const k of ["name", "email", "message", "guests", "preferredDate"]) assert.ok(b.fieldErrors[k], k);
});

test("enquiry: deactivated experience is refused; booking-only experience refuses enquiries", async () => {
  const db = fakeDb({ experiences: [{ ...bookable, is_active: false }] });
  assert.equal((await handleEnquiry(post(goodEnquiry), { db, env: {}, now: NOW })).status, 400);
  const db2 = fakeDb({ experiences: [{ ...bookable, booking_mode: "booking" }] });
  assert.equal((await handleEnquiry(post(goodEnquiry), { db: db2, env: {}, now: NOW })).status, 400);
});

test("enquiry: honeypot gets a fake success and stores nothing", async () => {
  const db = fakeDb(); const m = mailbox();
  const res = await handleEnquiry(post({ ...goodEnquiry, website: "http://spam.invalid" }), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  assert.equal(res.status, 200);
  assert.equal(db.t.enquiries.length, 0); assert.equal(m.sent.length, 0);
});

test("enquiry: rate limit per email (5 / 10 min) then 429", async () => {
  const db = fakeDb();
  for (let i = 0; i < 5; i++) assert.equal((await handleEnquiry(post(goodEnquiry), { db, env: {}, now: NOW })).status, 200);
  assert.equal((await handleEnquiry(post(goodEnquiry), { db, env: {}, now: NOW })).status, 429);
  assert.ok(db.t.request_log.every((r) => !JSON.stringify(r).includes("example.com")), "raw email stored");
});

test("enquiry: oversized and malformed bodies, wrong method", async () => {
  const db = fakeDb();
  assert.equal((await handleEnquiry(post({ ...goodEnquiry, message: "x".repeat(20000) }), { db, env: {}, now: NOW })).status, 413);
  assert.equal((await handleEnquiry(new Request("https://x.invalid", { method: "POST", body: "{nope" }), { db, env: {}, now: NOW })).status, 400);
  assert.equal((await handleEnquiry(new Request("https://x.invalid", { method: "GET" }), { db, env: {}, now: NOW })).status, 405);
});

test("enquiry: saved even when email is unconfigured or Resend fails", async () => {
  const db = fakeDb();
  assert.equal((await handleEnquiry(post(goodEnquiry), { db, env: {}, now: NOW })).status, 200);
  const failing = (async () => new Response("no", { status: 500 })) as typeof fetch;
  const r = await handleEnquiry(post({ ...goodEnquiry, email: "other@example.com" }), { db, env: ENV, fetchImpl: failing, now: NOW });
  assert.equal(r.status, 200); assert.equal((await r.json()).acknowledged, false);
  assert.equal(db.t.enquiries.length, 2); assert.ok(!db.t.enquiries[1].notified);
});

test("enquiry: database failure gives a generic error with no internals", async () => {
  const res = await handleEnquiry(post(goodEnquiry), { db: fakeDb({}, ["enquiries"]), env: {}, now: NOW });
  assert.equal(res.status, 500); assert.ok(!JSON.stringify(await res.json()).includes("boom"));
});

test("cors: open by default, restricted when ALLOWED_ORIGINS is set", async () => {
  const pre = (origin: string) => new Request("https://x.invalid", { method: "OPTIONS", headers: { origin } });
  const open = await handleEnquiry(pre("https://any.example"), { db: fakeDb(), env: {} });
  assert.equal(open.headers.get("access-control-allow-origin"), "*");
  const env = { ALLOWED_ORIGINS: "https://riftora.example/" };
  assert.equal((await handleEnquiry(pre("https://riftora.example"), { db: fakeDb(), env })).headers.get("access-control-allow-origin"), "https://riftora.example");
  assert.equal((await handleEnquiry(pre("https://evil.example"), { db: fakeDb(), env })).headers.get("access-control-allow-origin"), null);
});

// ---- booking requests
test("booking: accepted only for an admin-enabled experience; returns pending + reference; email says not confirmed", async () => {
  const db = fakeDb({ experiences: [bookable] }); const m = mailbox();
  const res = await handleBooking(post(goodBooking), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  const b = await res.json();
  assert.equal(res.status, 200); assert.equal(b.status, "pending"); assert.match(b.reference, /^RFT-/);
  const row = db.t.bookings[0];
  assert.equal(row.status, "pending"); assert.equal(row.price_from_snapshot, 1500); assert.equal(row.price_currency_snapshot, "KES");
  assert.equal(row.experience_title, "Reef Discovery");
  assert.ok(m.sent[1].html.includes("not a confirmation")); assert.ok(!/confirmed!/i.test(m.sent[1].subject));
  assert.ok(m.sent[0].html.includes("pending"));
});

test("booking: a client-supplied status is ignored", async () => {
  const db = fakeDb({ experiences: [bookable] });
  await handleBooking(post({ ...goodBooking, status: "confirmed", price: 1 }), { db, env: {}, now: NOW });
  assert.equal(db.t.bookings[0].status, "pending"); assert.equal("status" in db.t.bookings[0] && db.t.bookings[0].price, undefined);
});

test("booking: refused without an experiences row, when enquiry-only, or inactive", async () => {
  assert.equal((await handleBooking(post(goodBooking), { db: fakeDb(), env: {}, now: NOW })).status, 400);
  assert.equal((await handleBooking(post(goodBooking), { db: fakeDb({ experiences: [{ ...bookable, booking_mode: "enquiry" }] }), env: {}, now: NOW })).status, 400);
  assert.equal((await handleBooking(post(goodBooking), { db: fakeDb({ experiences: [{ ...bookable, is_active: false }] }), env: {}, now: NOW })).status, 400);
});

test("booking: group size and date window enforced; past dates and missing phone rejected", async () => {
  const db = fakeDb({ experiences: [bookable] });
  const run = async (patch: object) => handleBooking(post({ ...goodBooking, ...patch }), { db, env: {}, now: NOW });
  assert.equal((await run({ guests: 1 })).status, 400);
  assert.equal((await run({ guests: 9 })).status, 400);
  assert.equal((await run({ preferredDate: "2026-11-30" })).status, 400);
  assert.equal((await run({ preferredDate: "2027-04-01" })).status, 400);
  assert.equal((await run({ preferredDate: "2026-11-01" })).status, 400);
  assert.equal((await run({ phone: "" })).status, 400);
  assert.equal(db.t.bookings.length, 0);
  assert.equal((await run({})).status, 200);
});

test("booking: rate limited per email (3 / 10 min)", async () => {
  const db = fakeDb({ experiences: [bookable] });
  for (let i = 0; i < 3; i++) assert.equal((await handleBooking(post(goodBooking), { db, env: {}, now: NOW })).status, 200);
  assert.equal((await handleBooking(post(goodBooking), { db, env: {}, now: NOW })).status, 429);
});

// ---- reviews
const goodReview = { authorName: "Wanjiru", experienceId: "sunset-trails", rating: 5, title: "Lovely evening", body: "A really lovely evening walk with great guides." };

test("review: stored pending, never public, owner notified when mail is set", async () => {
  const db = fakeDb(); const m = mailbox();
  const res = await handleReview(post({ ...goodReview, approved: true, status: "approved" }), { db, env: ENV, fetchImpl: m.fetchImpl, now: NOW });
  assert.equal(res.status, 200); assert.equal((await res.json()).status, "pending");
  assert.equal(db.t.testimonials[0].approved, false); assert.equal(db.t.testimonials[0].status, "pending");
  assert.equal(m.sent.length, 1); assert.ok(m.sent[0].html.includes("Only an owner can approve"));
});

test("review: validation (rating, unknown experience, http photo, short body)", async () => {
  const db = fakeDb();
  const run = (p: object) => handleReview(post({ ...goodReview, ...p }), { db, env: {}, now: NOW });
  assert.equal((await run({ rating: 6 })).status, 400);
  assert.equal((await run({ rating: 4.5 })).status, 400);
  assert.equal((await run({ experienceId: "nope" })).status, 400);
  assert.equal((await run({ photoUrl: "http://x.example/a.jpg" })).status, 400);
  assert.equal((await run({ photoUrl: "javascript:alert(1)" })).status, 400);
  assert.equal((await run({ body: "short" })).status, 400);
  assert.equal(db.t.testimonials.length, 0);
  assert.equal((await run({ photoUrl: "https://x.example/a.jpg" })).status, 200);
});

test("review: honeypot and rate limit (5 / hour per IP)", async () => {
  const db = fakeDb();
  assert.equal((await handleReview(post({ ...goodReview, website: "x" }), { db, env: {}, now: NOW })).status, 200);
  assert.equal(db.t.testimonials.length, 0);
  for (let i = 0; i < 5; i++) assert.equal((await handleReview(post(goodReview), { db, env: {}, now: NOW })).status, 200);
  assert.equal((await handleReview(post(goodReview), { db, env: {}, now: NOW })).status, 429);
});

// ---- dashboard-created experiences and dated availability
const cmsOnly = { id: "ocean-night", title: "Ocean Night", status: "published", booking_mode: "both", is_active: true, price_from: null, price_currency: null, available_from: null, available_to: null, min_group_size: null, max_group_size: null };
const catalogIdOk = (id: string) => id;

test("cms: an experience that exists only as a published row can be enquired about and booked", async () => {
  const db = fakeDb({ experiences: [cmsOnly] });
  const e = await handleEnquiry(post({ name: "A", email: "a@b.co", message: "hi", experienceId: "ocean-night" }), { db, env: {}, now: NOW });
  assert.equal(e.status, 200); assert.equal(db.t.enquiries[0].experience_title, "Ocean Night");
  const b = await handleBooking(post({ ...goodBooking, experienceId: "ocean-night" }), { db, env: {}, now: NOW });
  assert.equal(b.status, 200); assert.equal(db.t.bookings[0].experience_title, "Ocean Night");
  assert.equal((await handleReview(post({ ...goodReview, experienceId: catalogIdOk("ocean-night") }), { db, env: {}, now: NOW })).status, 200);
});

test("cms: draft / unpublished rows are indistinguishable from unknown ids; unpublished built-ins are refused", async () => {
  for (const status of ["draft", "review", "unpublished", "archived"]) {
    const db = fakeDb({ experiences: [{ ...cmsOnly, status, is_active: false }] });
    const r = await handleEnquiry(post({ name: "A", email: "a@b.co", message: "hi", experienceId: "ocean-night" }), { db, env: {}, now: NOW });
    assert.equal(r.status, 400, status); assert.match(JSON.stringify(await r.json()), /Unknown experience/);
  }
  const db = fakeDb({ experiences: [{ ...bookable, status: "archived", is_active: false }] });
  assert.equal((await handleEnquiry(post(goodEnquiry), { db, env: {}, now: NOW })).status, 400);
  assert.equal((await handleBooking(post(goodBooking), { db, env: {}, now: NOW })).status, 400);
});

test("availability: with published dates, other dates and oversize groups are refused before saving", async () => {
  const db = fakeDb({ experiences: [bookable] });
  db.rpcData["open_dates:reef-discovery"] = [{ on_date: "2026-12-20", remaining: 4 }, { on_date: "2026-12-21", remaining: null }];
  const run = (p: object) => handleBooking(post({ ...goodBooking, ...p }), { db, env: {}, now: NOW });
  const off = await run({ preferredDate: "2026-12-22" });
  assert.equal(off.status, 400); assert.ok((await off.json()).fieldErrors.preferredDate);
  const big = await run({ preferredDate: "2026-12-20", guests: 5 });
  assert.equal(big.status, 400); assert.match((await big.json()).fieldErrors.guests, /Only 4 places/);
  assert.equal(db.t.bookings.length, 0);
  assert.equal((await run({ preferredDate: "2026-12-20", guests: 4 })).status, 200);
  assert.equal((await run({ preferredDate: "2026-12-21", guests: 8, email: "z@example.com" })).status, 200);
});

test("availability: a database refusal (race) comes back as a friendly 409, not a 500", async () => {
  const db = fakeDb({ experiences: [bookable] });
  db.insertError = "Not enough places left on that date.";
  const res = await handleBooking(post(goodBooking), { db, env: {}, now: NOW });
  assert.equal(res.status, 409); assert.ok((await res.json()).fieldErrors.guests);
  db.insertError = "That date is closed for this experience.";
  assert.ok((await (await handleBooking(post({ ...goodBooking, email: "q@example.com" }), { db, env: {}, now: NOW })).json()).fieldErrors.preferredDate);
});

test("availability: failure to look up dates fails safely", async () => {
  const db = fakeDb({ experiences: [bookable] }, ["rpc"]);
  assert.equal((await handleBooking(post(goodBooking), { db, env: {}, now: NOW })).status, 500);
  assert.equal(db.t.bookings.length, 0);
});

// ---- scheduled departures on the public booking request
const DEPID = "00000000-0000-4000-8000-0000000000d9";
const depRow = (o: Row = {}) => ({ id: DEPID, experience_id: "reef-discovery", departure_date: "2026-12-20", status: "open", ...o });
test("departure booking: date comes from the departure, extra details are saved, open_dates is bypassed", async () => {
  const db = fakeDb({ experiences: [bookable], trip_departures: [depRow()], booking_traveller_details: [] });
  db.rpcData["open_dates:reef-discovery"] = [{ on_date: "2026-12-25", remaining: 4 }]; // would refuse 12-20 if it were used
  const r = await handleBooking(post({ ...goodBooking, preferredDate: "2026-01-01", departureId: DEPID, specialRequirements: "Vegetarian", emergencyName: "Jo", emergencyPhone: "0711000000", emergencyRelation: "Sister" }), { db, env: {}, now: NOW });
  assert.equal(r.status, 200);
  const b = db.t.bookings[0];
  assert.equal(b.departure_id, DEPID); assert.equal(b.preferred_date, "2026-12-20"); assert.equal(b.special_requirements, "Vegetarian");
  assert.equal(db.t.booking_traveller_details[0].emergency_name, "Jo"); assert.equal(db.t.booking_traveller_details[0].booking_id, b.id);
  assert.equal((await r.json()).status, "pending");
});
test("departure booking: wrong experience, non-open, unknown or malformed departure is refused before saving", async () => {
  for (const dep of [depRow({ experience_id: "other" }), depRow({ status: "confirmed" }), null]) {
    const db = fakeDb({ experiences: [bookable], trip_departures: dep ? [dep] : [] });
    const r = await handleBooking(post({ ...goodBooking, departureId: DEPID }), { db, env: {}, now: NOW });
    assert.equal(r.status, 400); assert.ok((await r.json()).fieldErrors.departureId);
    assert.equal(db.t.bookings.length, 0);
  }
  const db = fakeDb({ experiences: [bookable] });
  assert.equal((await handleBooking(post({ ...goodBooking, departureId: "nope" }), { db, env: {}, now: NOW })).status, 400);
});
test("departure booking: a database refusal when seats run out is a friendly 409; no departure still works as before", async () => {
  const db = fakeDb({ experiences: [bookable], trip_departures: [depRow()] });
  db.insertError = "Not enough places left on that departure.";
  assert.equal((await handleBooking(post({ ...goodBooking, departureId: DEPID }), { db, env: {}, now: NOW })).status, 409);
  const db2 = fakeDb({ experiences: [bookable] });
  const r = await handleBooking(post(goodBooking), { db: db2, env: {}, now: NOW });
  assert.equal(r.status, 200); assert.equal(db2.t.bookings[0].departure_id, undefined);
});
