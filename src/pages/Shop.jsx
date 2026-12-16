import { PageHeader } from "../components/PageHeader.jsx";
import { ProductCard } from "../components/ProductCard.jsx";
import { Button } from "../components/Button.jsx";
import { Link } from "../lib/router.jsx";
import { useCart } from "../lib/cartContext.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { shopCategories, formatKES } from "../data/products.js";
import { useProducts } from "../lib/productContext.jsx";
import { usePaymentMethods } from "../lib/shopConfig.js";

export default function Shop() {
  usePageMeta({
    title: "Shop",
    description: "RIFTORA travel and adventure merchandise for nature walks, beach trips, caving and mountain trekking. Send an order request and the team confirms the details.",
  });
  const { count, total } = useCart();
  const { products } = useProducts();
  const pay = usePaymentMethods();
  const payLabel = pay.mpesa && pay.card ? "M-Pesa or card" : pay.mpesa ? "M-Pesa" : "card";

  return (
    <>
      <PageHeader
        eyebrow="The RIFTORA shop"
        title="Gear for the journey."
        aside={
          <Link
            to="/cart"
            className="inline-flex items-center gap-3 self-start rounded-full border border-gold-400/50 px-5 py-3 text-sm font-semibold text-sand-50 transition-colors hover:border-gold-400 hover:bg-white/5 lg:self-end"
          >
            View cart
            <span className="rounded-full bg-gold-400 px-2.5 py-0.5 text-xs font-bold text-forest-900">
              {count > 0 ? `${count} · ${formatKES(total)}` : "empty"}
            </span>
          </Link>
        }
      >
        Branded essentials for nature walks, beach days, caves and summits. Add items to your cart and send an order
        request; the team confirms details with you.
      </PageHeader>

      <section className="bg-sand-200 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <nav aria-label="Shop categories" className="flex flex-wrap gap-2">
            {shopCategories.map((c) => (
              <Link
                key={c.id}
                to={`/shop#${c.id}`}
                className="rounded-full border border-forest-800/30 px-4 py-2 text-sm font-semibold text-forest-800 transition-colors hover:border-forest-800 hover:bg-forest-800/5"
              >
                {c.name}
              </Link>
            ))}
          </nav>

          <p className="mt-6 max-w-3xl rounded-xl border border-forest-800/15 bg-sand-50 px-4 py-3 text-sm text-forest-700">
            {pay.mpesa || pay.card
              ? `You can pay by ${payLabel} at checkout. Delivery, if any, is confirmed by the team after your order.`
              : "Online payment is not available yet. Sending an order request does not charge you; the team confirms availability, delivery and payment with you directly."}
          </p>

          <div className="mt-12 space-y-16">
            {shopCategories.map((c) => (
              <section key={c.id} id={c.id} aria-labelledby={`${c.id}-h`}>
                <h2 id={`${c.id}-h`} className="font-display text-2xl font-semibold text-forest-800 sm:text-3xl">
                  {c.name} gear
                </h2>
                <p className="mt-2 max-w-2xl text-forest-700 text-pretty">{c.blurb}</p>
                <ul className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-3 lg:gap-6">
                  {products
                    .filter((p) => p.categoryId === c.id)
                    .map((p, i) => (
                      <ProductCard key={p.id} product={p} index={i} />
                    ))}
                </ul>
              </section>
            ))}
          </div>

          {count > 0 && (
            <div className="mt-16 flex justify-center">
              <Button to="/cart" variant="forest" size="lg">
                Review cart and checkout
              </Button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
