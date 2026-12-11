// Shop checkout, payment status, and the two payment-provider webhooks.
// Handlers take injected dependencies (db, env, fetch, clock) so they can be
// tested without Deno or a network. Nothing here is ever tested against the
// live Daraja or Stripe services unless you do so yourself with your own keys.
import { PRODUCTS, SHOP_CURRENCY } from "./catalog.ts";
import { corsHeaders, isBot, json, readJson } from "./http.ts";
import { clientIp, limited } from "./ratelimit.ts";
import { mailConfigured, notifyList, orderConfirmationEmail, orderTeamEmail, sendEmail } from "./email.ts";
import type { Ctx } from "./handlers.ts";

export type ShopEnv = {
  MPESA_CONSUMER_KEY?: string;
  MPESA_CONSUMER_SECRET?: string;
  MPESA_SHORTCODE?: string;
  MPESA_PASSKEY?: string;
  MPESA_ENV?: string; // "sandbox" (default) | "production"
  MPESA_TRANSACTION_TYPE?: string; // CustomerPayBillOnline (default) | CustomerBuyGoodsOnline
  MPESA_CALLBACK_TOKEN?: string; // long random string, part of the callback URL
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Master switch. Payments are DEFERRED: nothing below runs unless this is exactly "true". Default off. */
  SHOP_PAYMENTS_ENABLED?: string;
  SITE_URL?: string; // e.g. https://your-domain, used for Stripe return URLs
  SUPABASE_URL?: string;
};
type C = Ctx & { env: Ctx["env"] & ShopEnv };

const GENERIC = "Something went wrong. Please try again.";
const TOO_MANY = "Too many requests just now. Please try again in a little while.";
const salt = (c: C) => c.env.RATE_LIMIT_SALT || "riftora";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const REF_RE = /^ORD-[A-Z0-9]{8}$/;

export const paymentsEnabled = (e: ShopEnv) => e.SHOP_PAYMENTS_ENABLED === "true";
export const mpesaConfigured = (e: ShopEnv) =>
  paymentsEnabled(e) && !!(e.MPESA_CONSUMER_KEY && e.MPESA_CONSUMER_SECRET && e.MPESA_SHORTCODE && e.MPESA_PASSKEY && e.MPESA_CALLBACK_TOKEN && e.SUPABASE_URL);
export const cardConfigured = (e: ShopEnv) => paymentsEnabled(e) && !!(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET && e.SITE_URL);

/** Kenyan mobile to 2547XXXXXXXX / 2541XXXXXXXX, or null. */
export function normaliseKenyanPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const d = input.replace(/[\s().-]/g, "");
  let m = d.match(/^(?:\+?254|0)?([71]\d{8})$/);
  return m ? `254${m[1]}` : null;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) : "");

type Line = { id: string; qty: number };
type Priced = { id: string; name: string; unit: number; qty: number };

function validateLines(raw: unknown): Line[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 30) return null;
  const seen = new Map<string, number>();
  for (const l of raw) {
    if (!l || typeof l !== "object") return null;
    const id = (l as any).id, qty = (l as any).qty;
    if (typeof id !== "string" || !ID_RE.test(id) || id.length > 80) return null;
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return null;
    seen.set(id, Math.min((seen.get(id) ?? 0) + qty, 50));
  }
  return [...seen].map(([id, qty]) => ({ id, qty }));
}

/** Price every line on the server. Returns lines, or a customer-facing error. */
async function priceLines(c: C, lines: Line[]): Promise<{ ok: true; items: Priced[]; total: number } | { ok: false; error: string; status: number }> {
  const { data, error } = await c.db
    .from("products")
    .select("id, name, price, status, stock, currency")
    .in("id", lines.map((l) => l.id));
  if (error) {
    console.error("Product lookup failed:", error.message);
    return { ok: false, error: GENERIC, status: 500 };
  }
  const rows = new Map<string, any>((data ?? []).map((r: any) => [r.id, r]));
  const items: Priced[] = [];
  for (const l of lines) {
    const row = rows.get(l.id);
    const builtIn = PRODUCTS.find((p) => p.id === l.id);
    let name: string, unit: number;
    if (row) {
      if (row.status !== "published") return { ok: false, error: "One of the items in your basket is no longer available.", status: 409 };
      if (row.currency !== SHOP_CURRENCY) return { ok: false, error: GENERIC, status: 500 };
      if (row.stock !== null && row.stock !== undefined && row.stock < l.qty) {
        return { ok: false, error: `Only ${row.stock} of "${row.name ?? l.id}" left. Please lower the quantity.`, status: 409 };
      }
      name = row.name ?? builtIn?.name ?? l.id;
      unit = Number(row.price ?? builtIn?.price);
    } else if (builtIn) {
      name = builtIn.name;
      unit = builtIn.price;
    } else {
      return { ok: false, error: "One of the items in your basket is no longer available.", status: 409 };
    }
    if (!Number.isFinite(unit) || unit <= 0) return { ok: false, error: GENERIC, status: 500 };
    items.push({ id: l.id, name, unit, qty: l.qty });
  }
  const total = Math.round(items.reduce((s, i) => s + i.unit * i.qty, 0) * 100) / 100;
  return { ok: true, items, total };
}

// ---- Daraja (M-Pesa) ------------------------------------------------------
const darajaBase = (e: ShopEnv) => (e.MPESA_ENV === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke");

async function darajaToken(c: C): Promise<string> {
  const f = c.fetchImpl ?? fetch;
  const basic = btoa(`${c.env.MPESA_CONSUMER_KEY}:${c.env.MPESA_CONSUMER_SECRET}`);
  const r = await f(`${darajaBase(c.env)}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${basic}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Daraja token request failed (${r.status})`);
  return j.access_token as string;
}

function darajaTimestamp(d: Date) {
  return d.toISOString().replace(/[-:T]/g, "").slice(0, 14); // YYYYMMDDHHmmss (UTC)
}

async function stkPush(c: C, o: { phone: string; amount: number; reference: string }): Promise<string> {
  const f = c.fetchImpl ?? fetch;
  const token = await darajaToken(c);
  const ts = darajaTimestamp(c.now ?? new Date());
  const password = btoa(`${c.env.MPESA_SHORTCODE}${c.env.MPESA_PASSKEY}${ts}`);
  const callback = `${c.env.SUPABASE_URL}/functions/v1/mpesa-callback?token=${encodeURIComponent(c.env.MPESA_CALLBACK_TOKEN!)}`;
  const r = await f(`${darajaBase(c.env)}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: c.env.MPESA_SHORTCODE,
      Password: password,
      Timestamp: ts,
      TransactionType: c.env.MPESA_TRANSACTION_TYPE || "CustomerPayBillOnline",
      Amount: Math.ceil(o.amount), // Daraja accepts whole shillings only
      PartyA: o.phone,
      PartyB: c.env.MPESA_SHORTCODE,
      PhoneNumber: o.phone,
      CallBackURL: callback,
      AccountReference: o.reference,
      TransactionDesc: "RIFTORA shop",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || String(j.ResponseCode) !== "0" || !j.CheckoutRequestID) {
    throw new Error(`STK push rejected (${r.status}): ${j.errorMessage ?? j.ResponseDescription ?? "unknown"}`);
  }
  return j.CheckoutRequestID as string;
}

// ---- Stripe ---------------------------------------------------------------
async function stripeSession(c: C, o: { items: Priced[]; reference: string; email: string }): Promise<{ id: string; url: string }> {
  const f = c.fetchImpl ?? fetch;
  const site = c.env.SITE_URL!.replace(/\/$/, "");
  const p = new URLSearchParams();
  p.set("mode", "payment");
  p.set("success_url", `${site}/cart?order=${o.reference}&paid=1`);
  p.set("cancel_url", `${site}/cart?order=${o.reference}&cancelled=1`);
  p.set("customer_email", o.email);
  p.set("client_reference_id", o.reference);
  o.items.forEach((i, n) => {
    p.set(`line_items[${n}][quantity]`, String(i.qty));
    p.set(`line_items[${n}][price_data][currency]`, SHOP_CURRENCY.toLowerCase());
    p.set(`line_items[${n}][price_data][unit_amount]`, String(Math.round(i.unit * 100)));
    p.set(`line_items[${n}][price_data][product_data][name]`, i.name);
  });
  const r = await f("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${c.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: p.toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id || !j.url) throw new Error(`Stripe session failed (${r.status}): ${j?.error?.message ?? "unknown"}`);
  return { id: j.id, url: j.url };
}

// ---- shop-checkout --------------------------------------------------------
export async function handleShopCheckout(req: Request, ctx: Ctx): Promise<Response> {
  const c = ctx as C;
  const headers = corsHeaders(req, c.env.ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const parsed = await readJson(req, headers);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  try {
    if (body.action === "config") {
      return json({ ok: true, methods: { mpesa: mpesaConfigured(c.env), card: cardConfigured(c.env) }, currency: SHOP_CURRENCY }, 200, headers);
    }
    if (isBot(body)) return json({ ok: true, acknowledged: false }, 200, headers);

    const method = body.method;
    if (method !== "mpesa" && method !== "card") return json({ error: "Please choose how you would like to pay." }, 400, headers);
    if ((method === "mpesa" && !mpesaConfigured(c.env)) || (method === "card" && !cardConfigured(c.env))) {
      return json({ error: "That payment method is not available right now." }, 503, headers);
    }

    const fieldErrors: Record<string, string> = {};
    const name = text(body.name, 120);
    const email = text(body.email, 254).toLowerCase();
    const note = text(body.note, 1000);
    const lines = validateLines(body.items);
    if (!name) fieldErrors.name = "Please enter your name.";
    if (!EMAIL_RE.test(email)) fieldErrors.email = "Please enter a valid email address.";
    if (!lines) fieldErrors.items = "Your basket looks empty or invalid.";
    const phone = normaliseKenyanPhone(body.phone);
    if (method === "mpesa" && !phone) fieldErrors.phone = "Enter the Safaricom number to pay from, e.g. 0712 345 678.";
    if (Object.keys(fieldErrors).length) return json({ error: "Please check the highlighted fields.", fieldErrors }, 400, headers);

    const ip = clientIp(req);
    if ((await limited(c.db, "shop-ip", ip, 15, 3600, salt(c))) || (await limited(c.db, "shop-email", email, 8, 3600, salt(c)))) {
      return json({ error: TOO_MANY }, 429, headers);
    }

    const priced = await priceLines(c, lines!);
    if (!priced.ok) return json({ error: priced.error }, priced.status, headers);

    const { data: order, error: oErr } = await c.db
      .from("shop_orders")
      .insert({ customer_name: name, customer_email: email, customer_phone: phone, delivery_note: note || null, subtotal: priced.total, currency: SHOP_CURRENCY, payment_method: method })
      .select("id, reference")
      .single();
    if (oErr || !order) { console.error("Order insert failed:", oErr?.message); return json({ error: GENERIC }, 500, headers); }
    const { error: iErr } = await c.db.from("shop_order_items").insert(
      priced.items.map((i) => ({ order_id: order.id, product_id: i.id, name: i.name, unit_price: i.unit, qty: i.qty })),
    );
    if (iErr) { console.error("Order items insert failed:", iErr.message); return json({ error: GENERIC }, 500, headers); }
    // M-Pesa charges whole shillings (rounded up); record exactly what is requested.
    const chargeAmount = method === "mpesa" ? Math.ceil(priced.total) : priced.total;
    const { data: pay, error: pErr } = await c.db
      .from("payments")
      .insert({ order_id: order.id, provider: method === "mpesa" ? "mpesa" : "stripe", amount: chargeAmount, currency: SHOP_CURRENCY })
      .select("id")
      .single();
    if (pErr || !pay) { console.error("Payment insert failed:", pErr?.message); return json({ error: GENERIC }, 500, headers); }

    const fail = async (why: string) => {
      console.error("Payment start failed:", why);
      await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: "failed", p_code: "start", p_desc: why.slice(0, 250) });
    };

    if (method === "mpesa") {
      try {
        const checkoutId = await stkPush(c, { phone: phone!, amount: chargeAmount, reference: order.reference });
        await c.db.from("payments").update({ provider_ref: checkoutId }).eq("id", pay.id);
        return json({ ok: true, method, reference: order.reference, total: chargeAmount, currency: SHOP_CURRENCY }, 200, headers);
      } catch (e) {
        await fail(String((e as Error).message));
        return json({ error: "We could not start the M-Pesa payment. Please check the number and try again." }, 502, headers);
      }
    }
    try {
      const s = await stripeSession(c, { items: priced.items, reference: order.reference, email });
      await c.db.from("payments").update({ provider_ref: s.id }).eq("id", pay.id);
      return json({ ok: true, method, reference: order.reference, url: s.url }, 200, headers);
    } catch (e) {
      await fail(String((e as Error).message));
      return json({ error: "We could not start the card payment. Please try again." }, 502, headers);
    }
  } catch (e) {
    console.error("shop-checkout error:", (e as Error).message);
    return json({ error: GENERIC }, 500, headers);
  }
}


// ---- paid-order emails ------------------------------------------------------
/**
 * Sends the customer's "order confirmed" email and a notice to the team, once per
 * order (confirmation_sent_at is claimed atomically first). Best effort: it never
 * throws, and a failed send releases the claim so a later call can retry.
 */
export async function sendOrderConfirmation(c: C, orderId: string): Promise<"sent" | "skipped" | "failed"> {
  try {
    if (!mailConfigured(c.env)) return "skipped";
    const { data: claimed } = await c.db.from("shop_orders").update({ confirmation_sent_at: (c.now ?? new Date()).toISOString() })
      .eq("id", orderId).eq("status", "paid").is("confirmation_sent_at", null).select("id");
    if (!Array.isArray(claimed) || claimed.length === 0) return "skipped"; // not paid, or already sent
    const { data: o } = await c.db.from("shop_orders").select("id, reference, customer_name, customer_email, delivery_note, subtotal, currency, payment_method").eq("id", orderId).maybeSingle();
    const { data: items } = await c.db.from("shop_order_items").select("name, qty, unit_price").eq("order_id", orderId);
    const { data: pays } = await c.db.from("payments").select("receipt, amount, status").eq("order_id", orderId).eq("status", "succeeded");
    const pay = Array.isArray(pays) ? pays[0] : null;
    if (!o) throw new Error("order vanished");
    const mail: any = {
      reference: o.reference, name: o.customer_name, currency: o.currency, total: Number(pay?.amount ?? o.subtotal), method: o.payment_method,
      receipt: pay?.receipt ?? null, delivery: o.delivery_note,
      items: (items ?? []).map((i: any) => ({ name: i.name, qty: i.qty, unit: Number(i.unit_price) })),
    };
    const ok = await sendEmail(c.env, { to: [o.customer_email], ...orderConfirmationEmail(mail) }, c.fetchImpl);
    const team = notifyList(c.env);
    if (team.length) await sendEmail(c.env, { to: team, ...orderTeamEmail(mail, o.customer_email) }, c.fetchImpl);
    if (!ok) {
      await c.db.from("shop_orders").update({ confirmation_sent_at: null }).eq("id", orderId);
      return "failed";
    }
    return "sent";
  } catch (e) {
    console.error("sendOrderConfirmation error:", (e as Error).message);
    try { await c.db.from("shop_orders").update({ confirmation_sent_at: null }).eq("id", orderId); } catch { /* ignore */ }
    return "failed";
  }
}

// ---- shop-order-status ----------------------------------------------------
export async function handleShopOrderStatus(req: Request, ctx: Ctx): Promise<Response> {
  const c = ctx as C;
  const headers = corsHeaders(req, c.env.ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const parsed = await readJson(req, headers);
  if (!parsed.ok) return parsed.response;
  const reference = text(parsed.body.reference, 20).toUpperCase();
  const email = text(parsed.body.email, 254).toLowerCase();
  if (!REF_RE.test(reference) || !EMAIL_RE.test(email)) return json({ error: "Order not found." }, 404, headers);
  try {
    if (parsed.body.action === "claim") {
      if (!paymentsEnabled(c.env)) return json({ error: "That payment method is not available right now." }, 503, headers);
      const code = text(parsed.body.code, 40).toUpperCase().replace(/\s+/g, "");
      if (!/^[A-Z0-9]{10}$/.test(code)) return json({ error: "An M-Pesa code is 10 letters and numbers, for example QGH7XYZ123." }, 400, headers);
      if (await limited(c.db, "shop-claim", clientIp(req), 12, 3600, salt(c))) return json({ error: TOO_MANY }, 429, headers);
      const { data: res, error: cErr } = await c.db.rpc("submit_payment_claim", { p_reference: reference, p_email: email, p_code: code });
      if (cErr) { console.error("Claim failed:", cErr.message); return json({ error: GENERIC }, 500, headers); }
      if (res === "not_found") return json({ error: "Order not found." }, 404, headers);
      if (res === "in_use") return json({ error: "That code is already linked to another order. Please check it or contact us." }, 409, headers);
      return json({ ok: true, result: res === "paid" ? "paid" : "pending" }, 200, headers);
    }
    if (await limited(c.db, "shop-status", clientIp(req), 120, 600, salt(c))) return json({ error: TOO_MANY }, 429, headers);
    const { data, error } = await c.db.from("shop_orders").select("status, payment_method, customer_email").eq("reference", reference).maybeSingle();
    if (error) return json({ error: GENERIC }, 500, headers);
    // Same answer for "no such order" and "wrong email", so references cannot be probed.
    if (!data || data.customer_email !== email) return json({ error: "Order not found." }, 404, headers);
    return json({ ok: true, status: data.status, method: data.payment_method }, 200, headers);
  } catch (e) {
    console.error("shop-order-status error:", (e as Error).message);
    return json({ error: GENERIC }, 500, headers);
  }
}

// ---- mpesa-callback -------------------------------------------------------
export function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function handleMpesaCallback(req: Request, ctx: Ctx): Promise<Response> {
  const c = ctx as C;
  const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), { status: 200, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!paymentsEnabled(c.env)) return new Response("Payments are not enabled", { status: 503 });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!c.env.MPESA_CALLBACK_TOKEN || !constantTimeEqual(token, c.env.MPESA_CALLBACK_TOKEN)) return new Response("Forbidden", { status: 403 });
  let cb: any;
  try {
    const raw = await req.text();
    if (raw.length > 64 * 1024) return ack();
    cb = JSON.parse(raw)?.Body?.stkCallback;
  } catch { return ack(); }
  const checkoutId = typeof cb?.CheckoutRequestID === "string" ? cb.CheckoutRequestID : "";
  if (!checkoutId) return ack();
  try {
    const { data: pay, error } = await c.db.from("payments").select("id, order_id, amount, status").eq("provider", "mpesa").eq("provider_ref", checkoutId).maybeSingle();
    if (error) { console.error("Callback lookup failed:", error.message); return new Response("Retry", { status: 500 }); } // let Safaricom retry
    if (!pay || pay.status !== "initiated") return ack(); // unknown or already settled: idempotent
    const code = String(cb.ResultCode);
    if (code === "0") {
      const items: any[] = cb.CallbackMetadata?.Item ?? [];
      const get = (n: string) => items.find((i) => i?.Name === n)?.Value;
      const amount = Number(get("Amount"));
      const receipt = String(get("MpesaReceiptNumber") ?? "");
      if (!receipt || !Number.isFinite(amount) || amount < Number(pay.amount)) {
        // Never mark an order paid unless the receipt exists and the amount covers it.
        await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: "failed", p_code: "verify", p_desc: "Amount or receipt could not be verified" });
        console.error("M-Pesa callback failed verification for payment", pay.id);
        return ack();
      }
      const { error: e2 } = await c.db.rpc("mark_order_paid", { p_payment: pay.id, p_receipt: receipt, p_code: code, p_desc: String(cb.ResultDesc ?? "") });
      if (e2) { console.error("mark_order_paid failed:", e2.message); return new Response("Retry", { status: 500 }); }
      await sendOrderConfirmation(c, pay.order_id);
    } else {
      await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: code === "1032" ? "cancelled" : "failed", p_code: code, p_desc: String(cb.ResultDesc ?? "") });
    }
    return ack();
  } catch (e) {
    console.error("mpesa-callback error:", (e as Error).message);
    return new Response("Retry", { status: 500 });
  }
}

// ---- stripe-webhook -------------------------------------------------------
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");

/** Verify a Stripe-Signature header (v1 = HMAC-SHA256 of `${t}.${rawBody}`). */
export async function verifyStripeSignature(raw: string, header: string | null, secret: string, nowMs: number, toleranceSec = 300): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").map((s) => s.trim().split("="));
  const t = parts.find((p) => p[0] === "t")?.[1];
  const sigs = parts.filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > toleranceSec) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`)));
  return sigs.some((s) => constantTimeEqual(s, expected));
}

export async function handleStripeWebhook(req: Request, ctx: Ctx): Promise<Response> {
  const c = ctx as C;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!paymentsEnabled(c.env)) return new Response("Payments are not enabled", { status: 503 });
  if (!c.env.STRIPE_WEBHOOK_SECRET) return new Response("Not configured", { status: 503 });
  const raw = await req.text().catch(() => "");
  if (!raw || raw.length > 256 * 1024) return new Response("Bad request", { status: 400 });
  const ok = await verifyStripeSignature(raw, req.headers.get("stripe-signature"), c.env.STRIPE_WEBHOOK_SECRET, (c.now ?? new Date()).getTime());
  if (!ok) return new Response("Invalid signature", { status: 400 });
  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const s = event?.data?.object;
  const ack = () => new Response(JSON.stringify({ received: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  if (!s || typeof s.id !== "string") return ack();
  try {
    const { data: pay, error } = await c.db.from("payments").select("id, order_id, amount, currency, status").eq("provider", "stripe").eq("provider_ref", s.id).maybeSingle();
    if (error) return new Response("Retry", { status: 500 });
    if (!pay || pay.status !== "initiated") return ack();
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      if (s.payment_status !== "paid") return ack(); // e.g. delayed method still pending
      const expected = Math.round(Number(pay.amount) * 100);
      if (s.amount_total !== expected || String(s.currency).toUpperCase() !== String(pay.currency).toUpperCase()) {
        await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: "failed", p_code: "verify", p_desc: "Amount or currency mismatch" });
        console.error("Stripe amount mismatch for payment", pay.id);
        return ack();
      }
      const { error: e2 } = await c.db.rpc("mark_order_paid", { p_payment: pay.id, p_receipt: String(s.payment_intent ?? s.id), p_code: "paid", p_desc: "Stripe Checkout" });
      if (e2) return new Response("Retry", { status: 500 });
      await sendOrderConfirmation(c, pay.order_id);
    } else if (event.type === "checkout.session.expired") {
      await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: "cancelled", p_code: "expired", p_desc: "Checkout session expired" });
    } else if (event.type === "checkout.session.async_payment_failed") {
      await c.db.rpc("mark_payment_failed", { p_payment: pay.id, p_status: "failed", p_code: "async_failed", p_desc: "Payment failed" });
    }
    return ack();
  } catch (e) {
    console.error("stripe-webhook error:", (e as Error).message);
    return new Response("Retry", { status: 500 });
  }
}
