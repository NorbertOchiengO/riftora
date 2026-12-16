import { motion } from "motion/react";
import { SafeImage } from "./SafeImage.jsx";
import { Link } from "../lib/router.jsx";
import { categories } from "../data/categories.js";
import { posterById } from "../data/posters.js";

/**
 * Poster-backed category tiles. Each links to the Experiences page filtered to
 * that category. `counts` (id -> number) marks categories without experiences
 * as "Coming soon" rather than hiding them.
 */
export function CategoryTiles({ counts = {}, activeId = null, hrefFor = (c) => `/experiences?category=${c.id}` }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
      {categories.map((c, i) => {
        const poster = posterById[c.poster];
        const n = counts[c.id] ?? 0;
        const active = activeId === c.id;
        return (
          <motion.li
            key={c.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-40px" }}
            transition={{ duration: 0.5, ease: "easeOut", delay: (i % 5) * 0.05 }}
          >
            <Link
              to={hrefFor(c)}
              aria-current={active ? "true" : undefined}
              className={`group relative block overflow-hidden rounded-2xl bg-forest-800 ${
                active ? "ring-4 ring-gold-400" : "ring-1 ring-forest-800/10"
              }`}
            >
              <SafeImage
                src={poster.src}
                alt=""
                className="aspect-[4/5] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                loading="lazy"
              />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-forest-950 via-forest-950/80 to-transparent p-3 pt-10 text-left sm:p-4 sm:pt-12">
                <span className="block font-display text-sm font-semibold leading-snug text-sand-50 sm:text-base">
                  {c.short ?? c.name}
                </span>
                <span className="mt-1 block text-xs font-medium text-gold-300">
                  {n > 0 ? `${n} experience${n === 1 ? "" : "s"}` : "Coming soon"}
                </span>
              </span>
            </Link>
          </motion.li>
        );
      })}
    </ul>
  );
}
