import { useEffect } from "react";

// Reference-counted so stacked overlays (modal + lightbox, menu) never fight
// over `document.body.style.overflow`.
let locks = 0;
let previous = "";

// Locks body scrolling while a modal or lightbox is open.
export function useBodyScrollLock(locked) {
  useEffect(() => {
    if (!locked) return;
    if (locks === 0) previous = document.body.style.overflow;
    locks += 1;
    document.body.style.overflow = "hidden";
    return () => {
      locks -= 1;
      if (locks === 0) document.body.style.overflow = previous;
    };
  }, [locked]);
}
