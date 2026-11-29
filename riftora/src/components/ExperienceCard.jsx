import { motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { canBook, formatPrice } from "../lib/experienceMerge.js";
import { SafeImage } from "./SafeImage.jsx";

export function ExperienceCard({ experience, index = 0, onOpen }) {
  const price = formatPrice(experience);
  return (
    <motion.article
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.6, ease: "easeOut", delay: (index % 3) * 0.1 }}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-forest-800/10 bg-sand-50 shadow-sm shadow-forest-900/5 transition-shadow hover:shadow-md hover:shadow-forest-900/10"
    >
      <button
        type="button"
        onClick={(e) => onOpen(experience, e.currentTarget)}
        className="relative aspect-[4/5] overflow-hidden bg-forest-800 text-left"
        aria-label={`View details and itinerary for ${experience.title}`}
      >
        <SafeImage
          src={experience.image}
          alt={experience.alt}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 via-transparent to-transparent" />
        <span className="absolute left-4 top-4 rounded-full bg-forest-900/80 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-gold-400 backdrop-blur-sm">
          {experience.label}
        </span>
        <span className="absolute bottom-4 right-4 rounded-full bg-sand-50/90 px-3 py-1 text-xs font-semibold text-forest-800 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100">
          View itinerary
        </span>
      </button>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="font-display text-xl font-semibold text-forest-800">{experience.title}</h3>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-forest-700 text-pretty">{experience.description}</p>
        {(price || canBook(experience)) && (
          <p className="mt-3 text-xs font-semibold text-clay-700">
            {[price, canBook(experience) ? "Booking requests open" : null].filter(Boolean).join(" · ")}
          </p>
        )}
        <button
          type="button"
          onClick={(e) => onOpen(experience, e.currentTarget)}
          className="mt-4 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-forest-800 underline decoration-gold-500 decoration-2 underline-offset-4 transition-colors hover:text-clay-700"
        >
          Explore Experience
          <ArrowUpRight
            size={16}
            aria-hidden="true"
            className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          />
        </button>
      </div>
    </motion.article>
  );
}
