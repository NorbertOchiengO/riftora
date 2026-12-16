import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useProducts } from "./productContext.jsx";

const STORAGE_KEY = "riftora-cart-v1";
const MAX_QTY = 20;

const CartContext = createContext(null);

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    // Clamp quantities. Lines for products that no longer exist are dropped
    // later (once the product list has loaded) when the items are derived.
    return raw
      .filter((l) => l && typeof l.id === "string" && /^[a-z0-9-]{1,80}$/.test(l.id))
      .map((l) => ({ id: l.id, qty: Math.min(MAX_QTY, Math.max(1, Math.floor(Number(l.qty)) || 1)) }));
  } catch {
    return [];
  }
}

/** Shop cart. Kept in this browser only (localStorage); payment happens at checkout. */
export function CartProvider({ children }) {
  const { byId } = useProducts();
  const [lines, setLines] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      /* storage unavailable (private window) — the cart still works for this visit */
    }
  }, [lines]);

  const add = useCallback((id, qty = 1) => {
    setLines((prev) => {
      const found = prev.find((l) => l.id === id);
      if (found) return prev.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, l.qty + qty) } : l));
      return [...prev, { id, qty: Math.min(MAX_QTY, qty) }];
    });
  }, []);
  const setQty = useCallback((id, qty) => {
    setLines((prev) =>
      qty < 1 ? prev.filter((l) => l.id !== id) : prev.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, qty) } : l)),
    );
  }, []);
  const remove = useCallback((id) => setLines((prev) => prev.filter((l) => l.id !== id)), []);
  const clear = useCallback(() => setLines([]), []);

  const value = useMemo(() => {
    const items = lines
      .filter((l) => byId[l.id] && !byId[l.id].soldOut)
      .map((l) => ({ ...byId[l.id], qty: byId[l.id].stock != null ? Math.min(l.qty, byId[l.id].stock) : l.qty }));
    return {
      items,
      count: items.reduce((n, i) => n + i.qty, 0),
      total: items.reduce((n, i) => n + i.qty * i.price, 0),
      add,
      setQty,
      remove,
      clear,
    };
  }, [lines, byId, add, setQty, remove, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}
