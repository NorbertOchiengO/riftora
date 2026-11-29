import { BRAND } from "../data/brand.js";

/**
 * The official RIFTORA logo (supplied artwork, trimmed — never recoloured,
 * cropped or stretched). Size it by height; width follows the file's aspect
 * ratio. The artwork is dark green, so place it on light surfaces (sand,
 * white) or on a sand plate — not directly on Deep Forest.
 */
export function Logo({ className = "h-14", alt = `${BRAND.name} — ${BRAND.tagline}` }) {
  return (
    <img
      src={BRAND.logo}
      alt={alt}
      width={Math.round(64 * BRAND.logoAspect)}
      height={64}
      className={`w-auto ${className}`}
      decoding="async"
    />
  );
}
