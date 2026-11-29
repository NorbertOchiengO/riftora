import { useState } from "react";
import { Minus, Plus, Trash2, CheckCircle2, ShoppingBag } from "lucide-react";
import { Field, Honeypot } from "./FormFields.jsx";
import { Button } from "./Button.jsx";
import { SafeImage } from "./SafeImage.jsx";
import { useCart } from "../lib/cartContext.jsx";
import { formatKES } from "../data/products.js";
import { postFunction, ApiError } from "../lib/api.js";
import { validateOrder } from "../lib/validation.js";
import { useSearchParams } from "../lib/router.jsx";
import { usePaymentMethods } from "../lib/shopConfig.js";
import { CheckoutPanel, PaymentStatus, loadPending, clearPending } from "./CheckoutPanel.jsx";

const initial = { name: "", email: "", phone: "", message: "", website: "" };

/**
 * Cart + "order request". No payment is taken: the request goes to the team,
 * who confirm stock, delivery and payment directly. It is sent through the
 * same `enquiry` function as other requests, with the items listed in the
 * message, so it appears in the team's enquiries.
 */
export function CartView() {
  const { items, total, count, setQty, remove, clear } = useCart();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle");
  const [serverError, setServerError] = useState(null);
  const pay = usePaymentMethods();
  const [params] = useSearchParams();
  const [pending, setPending] = useState(loadPending);
  const payOnline = pay.mpesa || pay.card;

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const found = validateOrder(values);
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`order-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    setStatus("submitting");
    setServerError(null);
    const lines = items
      .map((i) => `- ${i.qty} x ${i.name} @ ${formatKES(i.price)} = ${formatKES(i.qty * i.price)}`)
      .join("\n");
    const message =
      `SHOP ORDER REQUEST\n${lines}\nTotal (before any delivery): ${formatKES(total)}` +
      (values.message.trim() ? `\n\nNotes from customer:\n${values.message.trim()}` : "");
    try {
      await postFunction("enquiry", {
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        message,
        website: values.website,
      });
      clear();
      setValues(initial);
      setStatus("success");
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setStatus("idle");
    }
  }

  if (pending) {
    return (
      <PaymentStatus
        pending={pending}
        cancelled={params.get("cancelled") === "1" && params.get("order") === pending.reference}
        onPaid={clear}
        onClose={() => { clearPending(); setPending(null); }}
      />
    );
  }

  if (status === "success") {
    return (
      <div role="status" className="mx-auto max-w-2xl rounded-2xl border border-forest-800/15 bg-sand-50 p-10 text-center">
        <div className="mx-auto inline-flex rounded-2xl bg-gold-400/40 p-5 text-forest-800">
          <CheckCircle2 size={44} aria-hidden="true" />
        </div>
        <h2 className="mt-6 font-display text-3xl font-semibold text-forest-800">Order request received.</h2>
        <p className="mt-4 text-lg leading-relaxed text-forest-700 text-pretty">
          Thank you. The RIFTORA team will confirm availability, delivery and payment with you directly.{" "}
          <strong className="text-forest-900">Nothing has been charged and your order is not confirmed yet.</strong>
        </p>
        <Button to="/shop" variant="forest" className="mt-8">
          Back to the shop
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-forest-800/15 bg-sand-50 p-10 text-center">
        <div className="mx-auto inline-flex rounded-2xl bg-gold-400/30 p-4 text-forest-800">
          <ShoppingBag size={32} aria-hidden="true" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-forest-800">Your cart is empty.</h2>
        <p className="mt-2 text-forest-700">Browse RIFTORA merchandise and add what you like.</p>
        <Button to="/shop" variant="forest" className="mt-6">
          Visit the shop
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1.2fr_1fr] lg:gap-14">
      <section aria-labelledby="cart-heading">
        <h2 id="cart-heading" className="font-display text-2xl font-semibold text-forest-800">
          Your cart ({count} item{count === 1 ? "" : "s"})
        </h2>
        <ul className="mt-5 divide-y divide-forest-800/15 border-y border-forest-800/15">
          {items.map((i) => (
            <li key={i.id} className="flex gap-4 py-4">
              <SafeImage src={i.image} alt={i.alt} className="h-20 w-20 shrink-0 rounded-xl bg-sand-300 object-cover sm:h-24 sm:w-24" />
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-forest-800 text-pretty">{i.name}</p>
                  <button
                    type="button"
                    onClick={() => remove(i.id)}
                    aria-label={`Remove ${i.name}`}
                    className="rounded-full p-1.5 text-forest-700 transition-colors hover:bg-clay-100 hover:text-clay-800"
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center rounded-full border border-forest-800/25">
                    <button
                      type="button"
                      onClick={() => setQty(i.id, i.qty - 1)}
                      aria-label={`Decrease quantity of ${i.name}`}
                      className="rounded-full p-2 text-forest-800 hover:bg-forest-800/10"
                    >
                      <Minus size={15} aria-hidden="true" />
                    </button>
                    <span className="min-w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                      {i.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQty(i.id, i.qty + 1)}
                      aria-label={`Increase quantity of ${i.name}`}
                      className="rounded-full p-2 text-forest-800 hover:bg-forest-800/10"
                    >
                      <Plus size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-forest-800">{formatKES(i.qty * i.price)}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-5 flex items-baseline justify-between text-lg font-semibold text-forest-800">
          <span>Total</span>
          <span className="tabular-nums">{formatKES(total)}</span>
        </p>
        <p className="mt-2 text-sm text-forest-700">Delivery, if any, is confirmed by the team and is not included above.</p>
      </section>

      {payOnline ? (
        <CheckoutPanel items={items} total={total} methods={pay} onStarted={setPending} />
      ) : (
      <form
        noValidate
        onSubmit={handleSubmit}
        aria-label="Order request form"
        className="relative h-fit rounded-2xl border border-forest-800/15 bg-sand-50 p-6 sm:p-8"
      >
        <Honeypot value={values.website} onChange={handleChange} />
        <h2 className="font-display text-2xl font-semibold text-forest-800">Send an order request</h2>
        <p className="mt-2 text-sm leading-relaxed text-forest-700">
          Online payment is not available yet. The team will contact you to confirm stock, delivery and payment.
          Nothing is charged by sending this request.
        </p>
        <div className="mt-6 grid gap-5">
          <Field idPrefix="order" label="Full name" name="name" value={values.name} onChange={handleChange} error={errors.name} required autoComplete="name" maxLength={120} />
          <Field idPrefix="order" label="Email" name="email" type="email" value={values.email} onChange={handleChange} error={errors.email} required autoComplete="email" maxLength={254} />
          <Field idPrefix="order" label="Phone (optional)" name="phone" type="tel" value={values.phone} onChange={handleChange} error={errors.phone} autoComplete="tel" maxLength={25} />
          <Field idPrefix="order" as="textarea" label="Notes (optional)" name="message" value={values.message} onChange={handleChange} error={errors.message} rows={3} maxLength={1000} placeholder="Sizes, colours, delivery area..." />
        </div>
        {serverError && (
          <p role="alert" className="mt-5 rounded-lg border border-clay-600 bg-clay-100 px-4 py-3 text-sm font-medium text-clay-800">
            {serverError}
          </p>
        )}
        <Button type="submit" variant="forest" size="lg" className="mt-6 w-full" disabled={status === "submitting"} aria-busy={status === "submitting"}>
          {status === "submitting" ? "Sending..." : "Send Order Request"}
        </Button>
      </form>
      )}
    </div>
  );
}
