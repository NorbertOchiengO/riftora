import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Smartphone, CreditCard } from "lucide-react";
import { Field, Honeypot } from "./FormFields.jsx";
import { Button } from "./Button.jsx";
import { formatKES } from "../data/products.js";
import { postFunction, ApiError } from "../lib/api.js";
import { validateOrder } from "../lib/validation.js";

const PENDING_KEY = "riftora-pending-order";

export function loadPending() {
  try {
    const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null");
    return p && p.reference && p.email ? p : null;
  } catch {
    return null;
  }
}
const savePending = (p) => {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    /* private window: the on-screen flow still works */
  }
};
export const clearPending = () => {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
};

const initial = { name: "", email: "", phone: "", message: "", website: "" };

/** Pay-now form, shown only when the server reports at least one method configured. */
export function CheckoutPanel({ items, total, methods, onStarted }) {
  const [values, setValues] = useState(initial);
  const [method, setMethod] = useState(methods.mpesa ? "mpesa" : "card");
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle");
  const [serverError, setServerError] = useState(null);

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const found = validateOrder(values);
    if (method === "mpesa" && !values.phone.trim()) found.phone = "Enter the Safaricom number to pay from.";
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`order-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    setStatus("submitting");
    setServerError(null);
    try {
      const r = await postFunction("shop-checkout", {
        method,
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        note: values.message || undefined,
        items: items.map((i) => ({ id: i.id, qty: i.qty })),
        website: values.website,
      });
      const pending = { reference: r.reference, email: values.email.trim().toLowerCase(), method };
      savePending(pending);
      if (method === "card" && r.url) {
        window.location.assign(r.url); // Stripe-hosted page; the card is never entered on this site
        return;
      }
      onStarted(pending);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors);
      setServerError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setStatus("idle");
    }
  }

  const option = (id, label, hint, Icon) => (
    <label
      key={id}
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
        method === id ? "border-forest-800 bg-forest-800/5" : "border-forest-800/20 hover:border-forest-800/50"
      }`}
    >
      <input type="radio" name="method" value={id} checked={method === id} onChange={() => setMethod(id)} className="mt-1 accent-[#0F3D3A]" />
      <span className="flex-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-forest-800">
          <Icon size={16} aria-hidden="true" /> {label}
        </span>
        <span className="mt-0.5 block text-xs text-forest-700">{hint}</span>
      </span>
    </label>
  );

  return (
    <form noValidate onSubmit={handleSubmit} aria-label="Checkout form" className="relative h-fit rounded-2xl border border-forest-800/15 bg-sand-50 p-6 sm:p-8">
      <Honeypot value={values.website} onChange={handleChange} />
      <h2 className="font-display text-2xl font-semibold text-forest-800">Checkout</h2>
      <fieldset className="mt-5 grid gap-3">
        <legend className="mb-1 text-sm font-semibold text-forest-800">Pay with</legend>
        {methods.mpesa && option("mpesa", "M-Pesa", "A payment prompt is sent to your phone; enter your M-Pesa PIN to approve.", Smartphone)}
        {methods.card && option("card", "Card", "You are taken to a secure Stripe page. Card details are never entered on this site.", CreditCard)}
      </fieldset>
      <div className="mt-6 grid gap-5">
        <Field idPrefix="order" label="Full name" name="name" value={values.name} onChange={handleChange} error={errors.name} required autoComplete="name" maxLength={120} />
        <Field idPrefix="order" label="Email" name="email" type="email" value={values.email} onChange={handleChange} error={errors.email} required autoComplete="email" maxLength={254} />
        <Field
          idPrefix="order"
          label={method === "mpesa" ? "M-Pesa phone number" : "Phone (optional)"}
          name="phone"
          type="tel"
          value={values.phone}
          onChange={handleChange}
          error={errors.phone}
          required={method === "mpesa"}
          autoComplete="tel"
          maxLength={25}
          hint={method === "mpesa" ? "Safaricom number, e.g. 0712 345 678" : undefined}
        />
        <Field idPrefix="order" as="textarea" label="Delivery notes (optional)" name="message" value={values.message} onChange={handleChange} error={errors.message} rows={3} maxLength={1000} placeholder="Sizes, colours, delivery area..." />
      </div>
      {serverError && (
        <p role="alert" className="mt-5 rounded-lg border border-clay-600 bg-clay-100 px-4 py-3 text-sm font-medium text-clay-800">
          {serverError}
        </p>
      )}
      <Button type="submit" variant="forest" size="lg" className="mt-6 w-full" disabled={status === "submitting"} aria-busy={status === "submitting"}>
        {status === "submitting" ? "Starting payment..." : `Pay ${formatKES(total)}`}
      </Button>
      <p className="mt-3 text-xs text-forest-700">The final amount is calculated by our server from current prices. Delivery, if any, is confirmed by the team.</p>
    </form>
  );
}

/** Polls the order until the payment result arrives. */
export function PaymentStatus({ pending, cancelled, onPaid, onClose }) {
  const [state, setState] = useState("waiting"); // waiting | paid | failed | slow
  const [code, setCode] = useState("");
  const [claim, setClaim] = useState({ busy: false, msg: null, error: null });
  async function sendCode(e) {
    e.preventDefault();
    const clean = code.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(clean)) { setClaim({ busy: false, msg: null, error: "An M-Pesa code is 10 letters and numbers, for example QGH7XYZ123." }); return; }
    setClaim({ busy: true, msg: null, error: null });
    try {
      const r = await postFunction("shop-order-status", { action: "claim", reference: pending.reference, email: pending.email, code: clean });
      if (r.result === "paid") { setState("paid"); return; }
      setClaim({ busy: false, error: null, msg: "Thank you. We have your code and the team will confirm it against the M-Pesa statement, then email you." });
    } catch (err) {
      setClaim({ busy: false, msg: null, error: err?.message || "We couldn't check that code. Please try again." });
    }
  }
  const [tries, setTries] = useState(0);
  const paidFired = useRef(false);

  useEffect(() => {
    if (state === "paid" || state === "failed") return undefined;
    let stop = false;
    const check = async () => {
      try {
        const r = await postFunction("shop-order-status", { reference: pending.reference, email: pending.email });
        if (stop) return;
        if (r.status === "paid") setState("paid");
        else if (r.status === "payment_failed" || r.status === "cancelled") setState("failed");
      } catch {
        /* keep waiting; a network blip should not look like a failed payment */
      }
    };
    check();
    const id = window.setInterval(() => {
      setTries((n) => n + 1);
      check();
    }, 3000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [pending.reference, pending.email, state]);

  useEffect(() => {
    if (tries >= 40 && state === "waiting") setState("slow"); // about two minutes
  }, [tries, state]);

  useEffect(() => {
    if (state === "paid" && !paidFired.current) {
      paidFired.current = true;
      clearPending();
      onPaid();
    }
  }, [state, onPaid]);

  const box = "mx-auto max-w-2xl rounded-2xl border border-forest-800/15 bg-sand-50 p-10 text-center";
  if (state === "paid") {
    return (
      <div role="status" className={box}>
        <div className="mx-auto inline-flex rounded-2xl bg-gold-400/40 p-5 text-forest-800"><CheckCircle2 size={44} aria-hidden="true" /></div>
        <h2 className="mt-6 font-display text-3xl font-semibold text-forest-800">Payment received.</h2>
        <p className="mt-4 text-lg leading-relaxed text-forest-700 text-pretty">
          Thank you. Your order reference is <strong className="text-forest-900">{pending.reference}</strong>. Please keep it; the team will be in touch about delivery.
        </p>
        <Button to="/shop" variant="forest" className="mt-8">Back to the shop</Button>
      </div>
    );
  }
  if (state === "failed" || cancelled) {
    return (
      <div role="alert" className={box}>
        <h2 className="font-display text-2xl font-semibold text-forest-800">{state === "failed" ? "The payment did not go through." : "Payment was not completed."}</h2>
        <p className="mt-3 text-forest-700">You have not been charged for order {pending.reference}. Your cart is still here, so you can try again.</p>
        <button type="button" onClick={() => { clearPending(); onClose(); }} className="mt-6 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-sand-50 hover:bg-forest-600">
          Back to cart
        </button>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" className={box}>
      <Loader2 size={36} className="mx-auto animate-spin text-forest-800" aria-hidden="true" />
      <h2 className="mt-5 font-display text-2xl font-semibold text-forest-800">
        {pending.method === "mpesa" ? "Check your phone" : "Confirming your payment"}
      </h2>
      <p className="mt-3 text-forest-700 text-pretty">
        {pending.method === "mpesa"
          ? "Approve the M-Pesa prompt by entering your PIN. This page updates by itself."
          : "We are waiting for confirmation from the card payment."}
      </p>
      {state === "slow" && (
        <p className="mt-4 rounded-lg bg-gold-400/30 px-4 py-3 text-sm text-forest-800">
          Still nothing yet. If you already paid, confirmation can take a few minutes; keep your reference <strong>{pending.reference}</strong>.
          <button type="button" onClick={() => { setTries(0); setState("waiting"); }} className="ml-2 font-semibold underline">Check again</button>
        </p>
      )}
      {pending.method === "mpesa" && (
        <form onSubmit={sendCode} className="mx-auto mt-6 max-w-sm border-t border-forest-800/10 pt-5 text-left">
          <label htmlFor="mpesa-code" className="text-sm font-semibold text-forest-800">Already paid? Enter your M-Pesa confirmation code</label>
          <div className="mt-2 flex gap-2">
            <input id="mpesa-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={14} autoComplete="off" placeholder="QGH7XYZ123"
              className="min-w-0 flex-1 rounded-lg border border-forest-800/25 bg-white px-3 py-2 font-mono text-sm uppercase tracking-wider text-forest-900" />
            <button type="submit" disabled={claim.busy} className="rounded-lg bg-forest-800 px-4 py-2 text-sm font-semibold text-sand-50 disabled:opacity-60">{claim.busy ? "Checking" : "Check"}</button>
          </div>
          {claim.error && <p role="alert" className="mt-2 text-sm text-clay-700">{claim.error}</p>}
          {claim.msg && <p className="mt-2 rounded-lg bg-gold-400/30 px-3 py-2 text-sm text-forest-800">{claim.msg}</p>}
        </form>
      )}
      <p className="mt-4 text-xs text-forest-700">Order reference {pending.reference}</p>
    </div>
  );
}
