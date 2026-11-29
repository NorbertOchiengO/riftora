import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { products as staticProducts } from "../data/products.js";
import { mergeProducts } from "./productMerge.js";
import { supabase } from "./supabase.js";

const COLUMNS = "id, status, name, category_id, description, price, currency, stock, image_url, image_alt, sort_order";

const build = (list) => ({ products: list, byId: Object.fromEntries(list.map((p) => [p.id, p])) });
const ProductContext = createContext(build(mergeProducts(staticProducts, null)));

/**
 * Public product list: the built-in catalogue overlaid with the products
 * managed in the dashboard. If the database is unreachable the built-in list
 * is used, so the shop never renders empty because of a backend problem.
 * Prices shown here are for display only; checkout re-prices on the server.
 */
export function ProductProvider({ children }) {
  const [rows, setRows] = useState(null);
  const [hidden, setHidden] = useState([]);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    Promise.resolve(supabase.from("products").select(COLUMNS)).then(({ data, error }) => {
      if (cancelled) return;
      if (error) console.warn("Shop products unavailable, using defaults:", error.message);
      else setRows(data);
    });
    Promise.resolve(supabase.rpc("unpublished_product_ids")).then(({ data, error }) => {
      if (!cancelled && !error && Array.isArray(data)) setHidden(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(() => build(mergeProducts(staticProducts, rows, hidden)), [rows, hidden]);
  return <ProductContext.Provider value={value}>{children}</ProductContext.Provider>;
}

export const useProducts = () => useContext(ProductContext);
