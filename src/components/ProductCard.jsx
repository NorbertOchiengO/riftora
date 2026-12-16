import { useState } from "react";
import { motion } from "motion/react";
import { Check, Plus } from "lucide-react";
import { SafeImage } from "./SafeImage.jsx";
import { useCart } from "../lib/cartContext.jsx";
import { formatKES } from "../data/products.js";

export function ProductCard({ product, index = 0 }) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);

  function handleAdd() {
    add(product.id);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1600);
  }

  return (
    <motion.li
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.5, ease: "easeOut", delay: (index % 3) * 0.07 }}
      className="flex flex-col overflow-hidden rounded-2xl border border-forest-800/10 bg-sand-50 shadow-sm shadow-forest-900/5"
    >
      <SafeImage
        src={product.image}
        alt={product.alt}
        className="aspect-[1/0.92] w-full bg-sand-300 object-cover"
        loading="lazy"
        width={281}
        height={258}
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="text-sm font-semibold leading-snug text-forest-800 text-pretty">{product.name}</h3>
        {product.description && <p className="flex-1 text-xs leading-relaxed text-forest-700 text-pretty">{product.description}</p>}
        {!product.description && <span className="flex-1" />}
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold text-forest-800">{formatKES(product.price)}</p>
          <button
            type="button"
            disabled={product.soldOut}
            onClick={handleAdd}
            aria-label={`Add ${product.name} to cart`}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-all active:scale-[0.97] ${
              product.soldOut
                ? "cursor-not-allowed bg-sand-300 text-forest-700"
                : added
                  ? "bg-gold-400 text-forest-900"
                  : "bg-forest-800 text-sand-50 hover:bg-forest-600"
            }`}
          >
            {product.soldOut ? null : added ? <Check size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            {product.soldOut ? "Sold out" : added ? "Added" : "Add to cart"}
          </button>
        </div>
      </div>
      <span className="sr-only" role="status">
        {added ? `${product.name} added to cart` : ""}
      </span>
    </motion.li>
  );
}
