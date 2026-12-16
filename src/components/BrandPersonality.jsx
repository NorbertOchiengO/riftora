import { motion } from "motion/react";
import { SafeImage } from "./SafeImage.jsx";
import { SectionHeading } from "./SectionHeading.jsx";
import { posterById } from "../data/posters.js";

const traits = [
  { word: "Freedom", line: "Room to roam, and time that is yours." },
  { word: "Curiosity", line: "A pull towards the next view, trail or story." },
  { word: "Comfort", line: "Relaxed, well-looked-after getaways." },
  { word: "Trust", line: "Clear information and straight answers." },
  { word: "Discovery", line: "Beautiful places that are new to you." },
  { word: "New beginnings", line: "Every journey is a fresh start." },
];

export function BrandPersonality() {
  const a = posterById["wild-side"];
  const b = posterById.romantic;
  return (
    <section className="relative bg-sand-200 py-16 sm:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading eyebrow="The RIFTORA spirit" title="Adventure and ease, side by side.">
            RIFTORA balances the thrill of exploring with the comfort of a trip that is looked after, for travellers
            who want something memorable without the stress.
          </SectionHeading>
          <ul className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {traits.map((t) => (
              <motion.li
                key={t.word}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="border-t-2 border-gold-500 pt-3"
              >
                <p className="font-display text-xl font-semibold text-forest-800">{t.word}</p>
                <p className="mt-1 text-sm text-forest-700">{t.line}</p>
              </motion.li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="overflow-hidden rounded-2xl shadow-lg shadow-forest-900/15">
            <SafeImage src={a.src} alt={a.alt} className="aspect-[4/5] h-full w-full object-cover" loading="lazy" />
          </div>
          <div className="mt-10 overflow-hidden rounded-2xl shadow-lg shadow-forest-900/15">
            <SafeImage src={b.src} alt={b.alt} className="aspect-[4/5] h-full w-full object-cover" loading="lazy" />
          </div>
        </div>
      </div>
    </section>
  );
}
