import { useEffect, useState } from "react";
import { postFunction } from "./api.js";

let cached = null;

/**
 * Which payment methods the server has configured. Until it answers (or if it
 * cannot), no method is offered and the cart uses the order-request flow.
 */
export function usePaymentMethods() {
  const [state, setState] = useState(cached ?? { loaded: false, mpesa: false, card: false });
  useEffect(() => {
    if (cached) return;
    let cancelled = false;
    postFunction("shop-checkout", { action: "config" })
      .then((r) => {
        cached = { loaded: true, mpesa: !!r?.methods?.mpesa, card: !!r?.methods?.card };
        if (!cancelled) setState(cached);
      })
      .catch(() => {
        if (!cancelled) setState({ loaded: true, mpesa: false, card: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
