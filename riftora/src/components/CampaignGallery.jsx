import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { SafeImage } from "./SafeImage.jsx";
import { Lightbox } from "./Lightbox.jsx";
import { Button } from "./Button.jsx";
import { posters } from "../data/posters.js";
import { categoryById } from "../data/categories.js";

/**
 * The RIFTORA campaign posters. Clicking one opens the full-size viewer; each
 * links through to the matching experience category.
 */
export function CampaignGallery({ limit }) {
  const [index, setIndex] = useState(null);
  const list = limit ? posters.slice(0, limit) : posters;

  return (
    <section className="relative bg-sand-200 py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <ul className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((p, i) => (
            <motion.li
              key={p.id}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-40px" }}
              transition={{ duration: 0.5, ease: "easeOut", delay: (i % 5) * 0.06 }}
              className="group flex flex-col"
            >
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`View poster: ${p.title}`}
                className="overflow-hidden rounded-2xl bg-forest-800 shadow-md shadow-forest-900/10"
              >
                <SafeImage
                  src={p.src}
                  alt={p.alt}
                  className="aspect-[4/5] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  loading="lazy"
                />
              </button>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-clay-700">
                {categoryById[p.categoryId]?.short ?? categoryById[p.categoryId]?.name}
              </p>
            </motion.li>
          ))}
        </ul>

        {limit && (
          <div className="mt-10">
            <Button to="/campaigns" variant="outline-light">
              See all campaigns
            </Button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {index !== null && (
          <Lightbox
            images={list}
            index={index}
            onClose={() => setIndex(null)}
            onNavigate={(d) => setIndex((cur) => (cur + d + list.length) % list.length)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
