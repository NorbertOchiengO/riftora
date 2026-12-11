// Shop checkout, order status, M-Pesa callback and Stripe webhook logic, using
// an in-memory database stand-in and fake Daraja/Stripe responses. This proves
// the functions' own rules; it does NOT prove anything about the real services.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { sendOrderConfirmation, handleMpesaCallback, handleShopCheckout, handleShopOrderStatus, handleStripeWebhook, normaliseKenyanPhone } from "../functions/_shared/shop.ts";

type Row = Record<string, any>;
function fakeDb(seed: Record<string, Row[]> = {}) {
  const t: Record<string, Row[]> = { products: [], shop_orders: [], shop_order_items: [], payments: [], request_log: [], ...seed };
  let n = 0;
  const rpcCalls: any[] = [];
  const from = (name: string) => {
    const f: ((r: Row) => boolean)[] = [];
    let op = "select", payload: any = null, head = false, single = false;
    const run = () => {
      if (op === "insert") {
        const rows = (Array.isArray(payload) ? payload : [payload]).map((p: Row) => {
          const r: Row = { id: `id-${++n}`, ...p };
          if (name === "shop_orders") { r.reference = `ORD-TEST${String(n).padStart(4, "0")}`; r.status = "awaiting_payment"; }
          if (name === "payments") r.status = "initiated";
          t[name].push(r); return r;
        });
        return { data: single ? rows[0] : rows, error: null };
      }
      const hit = t[name].filter((r) => f.every((x) => x(r)));
      if (op === "update") { hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null }; }
      if (head) return { data: null, count: hit.length, error: null };
      return { data: single ? hit[0] ?? null : hit, error: null };
    };
    const b: any = {
      select: () => { if (op !== "insert" && op !== "update") op = "select"; return b; },
      insert: (p: any) => { op = "insert"; payload = p; return b; },
      update: (p: any) => { op = "update"; payload = p; return b; },
      eq: (c: string, v: any) => { f.push((r) => r[c] === v); return b; },
      in: (c: string, v: any[]) => { f.push((r) => v.includes(r[c])); return b; },
      is: (c: string, v: any) => { f.push((r) => (v === null ? r[c] == null : r[c] === v)); return b; },
      gte: () => b,
      single: () => { single = true; return b; },
      maybeSingle: () => { single = true; return b; },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    };
    // head counts
    const sel = b.select; b.select = (_c?: string, o?: any) => { head = !!o?.head; return sel(); };
    return b;
  };
  const rpc = async (fn: string, args: any) => {
    rpcCalls.push({ fn, args });
    if (fn === "submit_payment_claim") return { data: args.p_reference === "ORD-ABCD2345" ? "pending" : "not_found", error: null };
    const pay = t.payments.find((p) => p.id === args.p_payment);
    if (!pay) return { data: false, error: null };
    if (fn === "mark_order_paid") {
      if (pay.status !== "succeeded") {
        pay.status = "succeeded"; pay.receipt = args.p_receipt;
        const o = t.shop_orders.find((x) => x.id === pay.order_id); o.status = "paid";
      }
    } else if (pay.status === "initiated") {
      pay.status = args.p_status;
      const o = t.shop_orders.find((x) => x.id === pay.order_id); if (o.status === "awaiting_payment") o.status = "payment_failed";
    }
    return { data: true, error: null };
  };
  return { from, rpc, t, rpcCalls };
}

const ENV_BOTH = {
  SHOP_PAYMENTS_ENABLED: "true",
  MPESA_CONSUMER_KEY: "k", MPESA_CONSUMER_SECRET: "s", MPESA_SHORTCODE: "174379", MPESA_PASSKEY: "pk", MPESA_CALLBACK_TOKEN: "tok-123", MPESA_ENV: "sandbox",
  STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", SITE_URL: "https://shop.example", SUPABASE_URL: "https://proj.supabase.co",
};
const post = (body: any, url = "https://x/fn", headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

function fakeFetch(opts: { stkOk?: boolean; stripeOk?: boolean } = {}) {
  const calls: { url: string; init: any }[] = [];
  const impl = async (url: any, init: any = {}) => {
    calls.push({ url: String(url), init });
    const u = String(url);
    const res = (b: any, status = 200) => new Response(JSON.stringify(b), { status });
    if (u.includes("/oauth/v1/generate")) return res({ access_token: "tok" });
    if (u.includes("stkpush")) return opts.stkOk === false ? res({ errorMessage: "Bad request" }, 400) : res({ ResponseCode: "0", CheckoutRequestID: "ws_CO_ABC" });
    if (u.includes("api.stripe.com")) return opts.stripeOk === false ? res({ error: { message: "nope" } }, 400) : res({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    return res({}, 404);
  };
  return { impl: impl as unknown as typeof fetch, calls };
}

const base = { name: "Amina", email: "Amina@Example.com", items: [{ id: "explorer-safari-hat", qty: 2 }], website: "" };
const run = (db: any, env: any, body: any, fetchImpl?: any) => handleShopCheckout(post(body), { db, env, fetchImpl, now: new Date("2026-11-24T10:00:00Z") });

test("phone normalisation", () => {
  assert.equal(normaliseKenyanPhone("0712 345 678"), "254712345678");
  assert.equal(normaliseKenyanPhone("+254112345678"), "254112345678");
  assert.equal(normaliseKenyanPhone("254712345678"), "254712345678");
  assert.equal(normaliseKenyanPhone("12345"), null);
  assert.equal(normaliseKenyanPhone(7123), null);
});

test("config reports only the methods whose env is set", async () => {
  for (const [env, want] of [[{}, { mpesa: false, card: false }], [ENV_BOTH, { mpesa: true, card: true }], [{ SHOP_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: "x", STRIPE_WEBHOOK_SECRET: "y", SITE_URL: "https://s" }, { mpesa: false, card: true }]] as any) {
    const r = await run(fakeDb(), env, { action: "config" });
    assert.deepEqual((await r.json()).methods, want);
  }
});

test("checkout refuses a method that is not configured", async () => {
  const db = fakeDb();
  const r = await run(db, {}, { ...base, method: "card" });
  assert.equal(r.status, 503);
  assert.equal(db.t.shop_orders.length, 0);
});

test("checkout validates input and honeypot", async () => {
  const db = fakeDb();
  let r = await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "abc" });
  assert.equal(r.status, 400); assert.ok((await r.json()).fieldErrors.phone);
  r = await run(db, ENV_BOTH, { ...base, email: "nope", method: "card" });
  assert.ok((await r.json()).fieldErrors.email);
  r = await run(db, ENV_BOTH, { ...base, items: [{ id: "x", qty: 0 }], method: "card" });
  assert.ok((await r.json()).fieldErrors.items);
  r = await run(db, ENV_BOTH, { ...base, method: "card", website: "spam.example" });
  assert.equal((await r.json()).acknowledged, false);
  assert.equal(db.t.shop_orders.length, 0);
});

test("prices come from the server, never from the browser", async () => {
  const db = fakeDb(); const ff = fakeFetch();
  const r = await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678", items: [{ id: "explorer-safari-hat", qty: 2, price: 1 }], total: 1 }, ff.impl);
  assert.equal(r.status, 200);
  assert.equal(db.t.shop_orders[0].subtotal, 3600); // 2 x 1800 built-in
  assert.equal(db.t.shop_orders[0].customer_email, "amina@example.com");
  assert.equal(db.t.payments[0].amount, 3600);
  assert.equal(db.t.payments[0].provider_ref, "ws_CO_ABC");
});

test("a dashboard product row overrides the built-in price and can take it down", async () => {
  const db = fakeDb({ products: [{ id: "explorer-safari-hat", name: "Hat v2", price: 2000, status: "published", stock: null, currency: "KES" }] });
  let r = await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678" }, fakeFetch().impl);
  assert.equal(r.status, 200);
  assert.equal(db.t.shop_orders[0].subtotal, 4000);
  db.t.products[0].status = "archived";
  r = await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678" }, fakeFetch().impl);
  assert.equal(r.status, 409);
  r = await run(db, ENV_BOTH, { ...base, items: [{ id: "unknown-thing", qty: 1 }], method: "mpesa", phone: "0712345678" });
  assert.equal(r.status, 409);
});

test("tracked stock is enforced at checkout", async () => {
  const db = fakeDb({ products: [{ id: "explorer-safari-hat", name: "Hat", price: 1800, status: "published", stock: 1, currency: "KES" }] });
  const r = await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678" }, fakeFetch().impl);
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Only 1/);
  assert.equal(db.t.shop_orders.length, 0);
});

test("M-Pesa: STK push request is built correctly; failure marks the payment failed", async () => {
  const db = fakeDb(); const ff = fakeFetch();
  await run(db, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678" }, ff.impl);
  const stk = ff.calls.find((c) => c.url.includes("stkpush"))!;
  const b = JSON.parse(stk.init.body);
  assert.equal(b.Amount, 3600); assert.equal(b.PhoneNumber, "254712345678"); assert.equal(b.BusinessShortCode, "174379");
  assert.equal(b.CallBackURL, "https://proj.supabase.co/functions/v1/mpesa-callback?token=tok-123");
  assert.equal(b.Password, Buffer.from(`174379pk${b.Timestamp}`).toString("base64"));
  assert.equal(b.Timestamp, "20261124100000");
  assert.ok(stk.url.startsWith("https://sandbox.safaricom.co.ke"));
  const db2 = fakeDb();
  const r = await run(db2, ENV_BOTH, { ...base, method: "mpesa", phone: "0712345678" }, fakeFetch({ stkOk: false }).impl);
  assert.equal(r.status, 502);
  assert.equal(db2.t.payments[0].status, "failed");
  assert.equal(db2.t.shop_orders[0].status, "payment_failed");
});

test("card: Stripe session uses server amounts in cents and returns the redirect URL", async () => {
  const db = fakeDb(); const ff = fakeFetch();
  const r = await run(db, ENV_BOTH, { ...base, method: "card" }, ff.impl);
  const j = await r.json();
  assert.equal(j.url, "https://checkout.stripe.com/c/pay/cs_test_1");
  const p = new URLSearchParams(ff.calls[0].init.body);
  assert.equal(p.get("line_items[0][price_data][unit_amount]"), "180000");
  assert.equal(p.get("line_items[0][price_data][currency]"), "kes");
  assert.equal(p.get("line_items[0][quantity]"), "2");
  assert.equal(ff.calls[0].init.headers.Authorization, "Bearer sk_test_x");
  assert.equal(db.t.payments[0].provider_ref, "cs_test_1");
  const db2 = fakeDb();
  const r2 = await run(db2, ENV_BOTH, { ...base, method: "card" }, fakeFetch({ stripeOk: false }).impl);
  assert.equal(r2.status, 502); assert.equal(db2.t.payments[0].status, "failed");
});

test("checkout is rate limited per email", async () => {
  const db = fakeDb(); const ff = fakeFetch();
  db.from = ((orig) => (n: string) => { const b = orig(n); return b; })(db.from);
  let last = 0;
  for (let i = 0; i < 10; i++) {
    // fake limiter: count request_log rows ourselves
    const r = await run({ ...db, from: (n: string) => n === "request_log" ? ({ select: () => ({ eq: () => ({ eq: () => ({ gte: async () => ({ count: 99, error: null }) }) }) }), insert: async () => ({}) }) : db.from(n) } as any, ENV_BOTH, { ...base, method: "card" }, ff.impl);
    last = r.status; if (last === 429) break;
  }
  assert.equal(last, 429);
});

// ---- order status
test("order status needs the right reference and email, and hides the difference", async () => {
  const db = fakeDb({ shop_orders: [{ id: "o1", reference: "ORD-ABCD2345", status: "paid", payment_method: "mpesa", customer_email: "a@b.co" }] });
  const ask = (b: any) => handleShopOrderStatus(post(b), { db, env: {} });
  let r = await ask({ reference: "ord-abcd2345", email: "A@b.co" });
  assert.equal((await r.json()).status, "paid");
  r = await ask({ reference: "ORD-ABCD2345", email: "x@y.co" });
  assert.equal(r.status, 404);
  r = await ask({ reference: "ORD-ZZZZ2345", email: "a@b.co" });
  assert.equal(r.status, 404);
  r = await ask({ reference: "bad", email: "a@b.co" });
  assert.equal(r.status, 404);
});

// ---- M-Pesa callback
const seedPay = (provider = "mpesa", ref = "ws_CO_ABC", amount = 3600) => fakeDb({
  shop_orders: [{ id: "o1", status: "awaiting_payment" }],
  payments: [{ id: "p1", order_id: "o1", provider, provider_ref: ref, amount, currency: "KES", status: "initiated" }],
});
const cbBody = (o: { code?: number; amount?: number; receipt?: string; id?: string } = {}) => ({
  Body: { stkCallback: { MerchantRequestID: "m", CheckoutRequestID: o.id ?? "ws_CO_ABC", ResultCode: o.code ?? 0, ResultDesc: "desc",
    ...((o.code ?? 0) === 0 ? { CallbackMetadata: { Item: [{ Name: "Amount", Value: o.amount ?? 3600 }, { Name: "MpesaReceiptNumber", Value: o.receipt ?? "QWE1RTY2" }, { Name: "PhoneNumber", Value: 254712345678 }] } } : {}) } },
});
const cb = (db: any, body: any, token = "tok-123") => handleMpesaCallback(post(body, `https://x/fn?token=${token}`), { db, env: ENV_BOTH });

test("callback: wrong or missing token is rejected and changes nothing", async () => {
  const db = seedPay();
  assert.equal((await cb(db, cbBody(), "wrong")).status, 403);
  assert.equal((await cb(db, cbBody(), "")).status, 403);
  assert.equal((await handleMpesaCallback(post(cbBody()), { db, env: { SHOP_PAYMENTS_ENABLED: "true" } })).status, 403);
  assert.equal(db.t.payments[0].status, "initiated");
});

test("callback: success marks paid, is idempotent, acknowledges Safaricom", async () => {
  const db = seedPay();
  const r = await cb(db, cbBody());
  assert.deepEqual(await r.json(), { ResultCode: 0, ResultDesc: "Accepted" });
  assert.equal(db.t.shop_orders[0].status, "paid");
  assert.equal(db.t.payments[0].receipt, "QWE1RTY2");
  await cb(db, cbBody());
  assert.equal(db.rpcCalls.filter((c) => c.fn === "mark_order_paid").length, 1);
});

test("callback: cancelled and failed results", async () => {
  let db = seedPay(); await cb(db, cbBody({ code: 1032 }));
  assert.equal(db.t.payments[0].status, "cancelled"); assert.equal(db.t.shop_orders[0].status, "payment_failed");
  db = seedPay(); await cb(db, cbBody({ code: 1 }));
  assert.equal(db.t.payments[0].status, "failed");
});

test("callback: underpayment or missing receipt is never marked paid", async () => {
  let db = seedPay(); await cb(db, cbBody({ amount: 10 }));
  assert.notEqual(db.t.shop_orders[0].status, "paid");
  db = seedPay(); await cb(db, cbBody({ receipt: "" }));
  assert.notEqual(db.t.shop_orders[0].status, "paid");
});

test("callback: unknown checkout id and junk bodies are acknowledged without changes", async () => {
  const db = seedPay();
  assert.equal((await cb(db, cbBody({ id: "other" }))).status, 200);
  assert.equal((await cb(db, "not json")).status, 200);
  assert.equal((await cb(db, {})).status, 200);
  assert.equal(db.t.payments[0].status, "initiated");
  assert.equal((await handleMpesaCallback(new Request("https://x/fn?token=tok-123"), { db, env: ENV_BOTH })).status, 405);
});

// ---- Stripe webhook
const NOW = new Date("2026-11-24T10:00:00Z");
const sign = (raw: string, secret = "whsec_test", t = Math.floor(NOW.getTime() / 1000)) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
const evt = (type: string, o: Row = {}) => JSON.stringify({ type, data: { object: { id: "cs_test_1", payment_status: "paid", amount_total: 360000, currency: "kes", payment_intent: "pi_1", ...o } } });
const hook = (db: any, raw: string, sig: string | null) =>
  handleStripeWebhook(new Request("https://x/fn", { method: "POST", headers: sig ? { "stripe-signature": sig } : {}, body: raw }), { db, env: ENV_BOTH, now: NOW });

test("webhook: signature is required, must match, and must be fresh", async () => {
  const db = seedPay("stripe", "cs_test_1"); const raw = evt("checkout.session.completed");
  assert.equal((await hook(db, raw, null)).status, 400);
  assert.equal((await hook(db, raw, "t=1,v1=abc")).status, 400);
  assert.equal((await hook(db, raw, sign(raw, "other_secret"))).status, 400);
  assert.equal((await hook(db, raw + " ", sign(raw))).status, 400); // body tampered
  assert.equal((await hook(db, raw, sign(raw, "whsec_test", Math.floor(NOW.getTime() / 1000) - 3600))).status, 400); // replay
  assert.equal(db.t.payments[0].status, "initiated");
});

test("webhook: completed session marks paid once", async () => {
  const db = seedPay("stripe", "cs_test_1"); const raw = evt("checkout.session.completed");
  assert.equal((await hook(db, raw, sign(raw))).status, 200);
  assert.equal(db.t.shop_orders[0].status, "paid"); assert.equal(db.t.payments[0].receipt, "pi_1");
  await hook(db, raw, sign(raw));
  assert.equal(db.rpcCalls.filter((c) => c.fn === "mark_order_paid").length, 1);
});

test("webhook: wrong amount, unpaid status, expiry", async () => {
  let db = seedPay("stripe", "cs_test_1"); let raw = evt("checkout.session.completed", { amount_total: 100 });
  await hook(db, raw, sign(raw)); assert.notEqual(db.t.shop_orders[0].status, "paid"); assert.equal(db.t.payments[0].status, "failed");
  db = seedPay("stripe", "cs_test_1"); raw = evt("checkout.session.completed", { payment_status: "unpaid" });
  await hook(db, raw, sign(raw)); assert.equal(db.t.payments[0].status, "initiated");
  db = seedPay("stripe", "cs_test_1"); raw = evt("checkout.session.expired");
  await hook(db, raw, sign(raw)); assert.equal(db.t.payments[0].status, "cancelled");
});

test("webhook: not configured", async () => {
  const r = await handleStripeWebhook(new Request("https://x/fn", { method: "POST", body: "{}" }), { db: fakeDb(), env: {} });
  assert.equal(r.status, 503);
});

// ---- payments are deferred: the master switch must keep everything inert
const ENV_OFF = { ...ENV_BOTH, SHOP_PAYMENTS_ENABLED: undefined as any };
test("deferred: with the switch off, config reports no payment methods even if keys exist", async () => {
  const r = await handleShopCheckout(post({ action: "config" }), { db: fakeDb(), env: ENV_OFF });
  const b = await r.json(); assert.deepEqual(b.methods, { mpesa: false, card: false });
});
test("deferred: any value other than exactly 'true' keeps payments off", async () => {
  for (const v of ["1", "TRUE", "yes", "false", ""]) {
    const r = await handleShopCheckout(post({ action: "config" }), { db: fakeDb(), env: { ...ENV_BOTH, SHOP_PAYMENTS_ENABLED: v } });
    assert.deepEqual((await r.json()).methods, { mpesa: false, card: false }, v);
  }
});
test("deferred: checkout refuses and writes nothing", async () => {
  const db = fakeDb();
  const r = await handleShopCheckout(post({ method: "mpesa", name: "A", email: "a@b.co", phone: "0712345678", items: [{ id: "x", qty: 1 }] }), { db, env: ENV_OFF });
  assert.equal(r.status, 503);
  assert.equal(db.t.orders?.length ?? 0, 0);
});
test("deferred: M-Pesa callback and Stripe webhook return 503 and touch nothing", async () => {
  const db = fakeDb();
  const a = await handleMpesaCallback(post({}, "https://x/fn?token=tok-123"), { db, env: ENV_OFF });
  const b = await handleStripeWebhook(new Request("https://x/fn", { method: "POST", body: "{}" }), { db, env: ENV_OFF });
  assert.equal(a.status, 503); assert.equal(b.status, 503);
  assert.equal(db.t.payments?.length ?? 0, 0);
});

// ---- paid-order emails and M-Pesa code claims
const MAIL = { RESEND_API_KEY: "re_x", EMAIL_FROM: "RIFTORA <orders@example.invalid>", NOTIFY_EMAIL: "team@example.invalid" };
function mailFetch(ok = true) {
  const sent: { to: string[]; subject: string; html: string }[] = [];
  const impl = (async (_u: any, init: any) => { if (ok) sent.push(JSON.parse(init.body)); return new Response("{}", { status: ok ? 200 : 500 }); }) as unknown as typeof fetch;
  return { sent, impl };
}
const seedPaid = () => {
  const db = seedPay();
  db.t.shop_orders[0] = { id: "o1", status: "awaiting_payment", reference: "ORD-ABCD2345", customer_name: "Amina", customer_email: "a@b.co", subtotal: 3600, currency: "KES", payment_method: "mpesa", delivery_note: null, confirmation_sent_at: null };
  db.t.shop_order_items.push({ order_id: "o1", name: "Safari Hat", qty: 2, unit_price: 1800 });
  return db;
};

test("paid M-Pesa callback emails the customer and the team once, with items, amount and receipt", async () => {
  const db = seedPaid(); const m = mailFetch();
  const env = { ...ENV_BOTH, ...MAIL };
  await handleMpesaCallback(post(cbBody(), "https://x/fn?token=tok-123"), { db, env, fetchImpl: m.impl });
  assert.equal(m.sent.length, 2);
  const cust = m.sent.find((x) => x.to[0] === "a@b.co")!;
  assert.match(cust.subject, /ORD-ABCD2345/);
  for (const t of ["Safari Hat", "QWE1RTY2", "3,600"]) assert.ok(cust.html.includes(t), t);
  assert.deepEqual(m.sent.find((x) => x.to[0] === "team@example.invalid")?.to, ["team@example.invalid"]);
  // the same result delivered again sends nothing more
  await handleMpesaCallback(post(cbBody(), "https://x/fn?token=tok-123"), { db, env, fetchImpl: m.impl });
  assert.equal(m.sent.length, 2);
});

test("order confirmation: not sent for an unpaid order, and a failed send can be retried", async () => {
  const db = seedPaid(); const env = { ...ENV_BOTH, ...MAIL };
  const bad = mailFetch(false), good = mailFetch();
  assert.equal(await sendOrderConfirmation({ db, env, fetchImpl: bad.impl } as any, "o1"), "skipped"); // still awaiting payment
  db.t.shop_orders[0].status = "paid"; db.t.payments[0].status = "succeeded"; db.t.payments[0].receipt = "QWE1RTY2";
  assert.equal(await sendOrderConfirmation({ db, env, fetchImpl: bad.impl } as any, "o1"), "failed");
  assert.equal(db.t.shop_orders[0].confirmation_sent_at, null);
  assert.equal(await sendOrderConfirmation({ db, env, fetchImpl: good.impl } as any, "o1"), "sent");
  assert.equal(await sendOrderConfirmation({ db, env, fetchImpl: good.impl } as any, "o1"), "skipped");
});

test("order confirmation: skipped quietly when email is not configured", async () => {
  const db = seedPaid(); db.t.shop_orders[0].status = "paid";
  assert.equal(await sendOrderConfirmation({ db, env: ENV_BOTH } as any, "o1"), "skipped");
});

test("M-Pesa code claim: validated, needs the right order, never marks anything paid by itself", async () => {
  const db = seedPaid();
  const claim = (b: any, env: any = ENV_BOTH) => handleShopOrderStatus(post({ action: "claim", reference: "ORD-ABCD2345", email: "a@b.co", ...b }), { db, env });
  assert.equal((await claim({ code: "abc" })).status, 400);
  assert.equal((await claim({ code: "QGH7-XYZ12!" })).status, 400);
  let r = await claim({ code: "qgh7 xyz123" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, result: "pending" });
  assert.equal(db.rpcCalls.find((c) => c.fn === "submit_payment_claim")!.args.p_code, "QGH7XYZ123");
  assert.equal(db.t.shop_orders[0].status, "awaiting_payment");
  assert.equal(db.rpcCalls.some((c) => c.fn === "mark_order_paid"), false);
  assert.equal((await claim({ reference: "ORD-ZZZZ2345", code: "QGH7XYZ123" })).status, 404);
  assert.equal((await claim({ code: "QGH7XYZ123" }, {})).status, 503); // payments switched off
});
