import { useEffect } from "react";
import { BRAND } from "../data/brand.js";

function setMeta(selector, attr, value) {
  const el = document.head.querySelector(selector);
  if (el) el.setAttribute(attr, value);
}

/** Sets the browser title and description for the current page. */
export function usePageMeta({ title, description }) {
  useEffect(() => {
    const full = title ? `${title} | ${BRAND.name}` : `${BRAND.name} | ${BRAND.tagline.replace(/\.$/, "")}`;
    document.title = full;
    const desc = description ?? BRAND.description;
    setMeta('meta[name="description"]', "content", desc);
    setMeta('meta[property="og:title"]', "content", full);
    setMeta('meta[property="og:description"]', "content", desc);
    setMeta('meta[name="twitter:title"]', "content", full);
    setMeta('meta[name="twitter:description"]', "content", desc);
  }, [title, description]);
}
