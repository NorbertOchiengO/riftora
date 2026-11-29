import { motion, useReducedMotion } from "motion/react";
import { Compass } from "lucide-react";
import { Button } from "./Button.jsx";
import { SafeImage } from "./SafeImage.jsx";
import { Link } from "../lib/router.jsx";
import { BRAND } from "../data/brand.js";
import { posterById } from "../data/posters.js";

// Three campaign posters, chosen for the brand's range: wild, coast, summit.
const mosaic = [posterById.safari, posterById.coast, posterById.summit];

export function HeroSection() {
  const reduce = useReducedMotion();
  const container = { hidden: {}, show: { transition: { staggerChildren: 0.12, delayChildren: 0.15 } } };
  const item = {
    hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 24 },
    show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: "easeOut" } },
  };
  return (
    <section className="on-forest relative overflow-hidden bg-forest-800 pt-28 pb-16 sm:pt-36 sm:pb-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <motion.div variants={container} initial="hidden" animate="show">
          <motion.span
            variants={item}
            className="inline-flex items-center gap-2 rounded-full border border-gold-400/50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-gold-400"
          >
            <Compass size={14} aria-hidden="true" />
            Travel &amp; experiences in Kenya
          </motion.span>

          <motion.h1
            variants={item}
            className="mt-6 font-display text-5xl font-semibold leading-[1.04] tracking-tight text-sand-50 text-balance sm:text-6xl lg:text-7xl"
          >
            Journeys Beyond the <span className="text-gold-400">Ordinary.</span>
          </motion.h1>

          <motion.p variants={item} className="mt-6 max-w-xl text-lg leading-relaxed text-sand-200/90 text-pretty">
            Discover extraordinary places, unforgettable experiences and beautiful escapes across Kenya. Your next
            adventure starts here.
          </motion.p>

          <motion.div variants={item} className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button to="/experiences" variant="gold" size="lg">
              Explore Experiences
            </Button>
            <Button to="/plan" variant="outline-dark" size="lg">
              Plan Your Getaway
            </Button>
          </motion.div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.35, ease: "easeOut" }}
          className="grid grid-cols-3 items-end gap-3 sm:gap-4"
        >
          {mosaic.map((p, i) => (
            <Link
              key={p.id}
              to={`/experiences?category=${p.categoryId}`}
              aria-label={`${p.title} — browse this category`}
              className={`group block overflow-hidden rounded-2xl bg-forest-700 ring-1 ring-gold-400/30 ${
                i === 1 ? "translate-y-0" : "sm:translate-y-6"
              }`}
            >
              <SafeImage
                src={p.src}
                alt={p.alt}
                className="aspect-[4/5] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                fetchPriority={i === 1 ? "high" : undefined}
              />
            </Link>
          ))}
        </motion.div>
      </div>
      <p className="sr-only">{BRAND.name}. {BRAND.tagline}</p>
    </section>
  );
}
