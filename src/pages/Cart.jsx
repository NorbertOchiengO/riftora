import { PageHeader } from "../components/PageHeader.jsx";
import { CartView } from "../components/CartView.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { usePaymentMethods } from "../lib/shopConfig.js";

export default function Cart() {
  usePageMeta({ title: "Your cart", description: "Review your RIFTORA shop cart and check out." });
  const pay = usePaymentMethods();
  return (
    <>
      <PageHeader eyebrow="Shop" title="Your cart.">
        {pay.mpesa || pay.card
          ? "Review your items, then pay securely. The team confirms delivery with you afterwards."
          : "Review your items, then send an order request. The team confirms stock, delivery and payment with you."}
      </PageHeader>
      <section className="bg-sand-200 py-14 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <CartView />
        </div>
      </section>
    </>
  );
}
