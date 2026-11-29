import { motion } from "motion/react";

/** Eyebrow + heading + lede used at the top of sections. `tone` matches the surface. */
export function SectionHeading({ eyebrow, title, children, tone = "light", align = "left", id }) {
  const dark = tone === "dark";
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, ease: "easeOut" }}
      className={`max-w-2xl ${align === "center" ? "mx-auto text-center" : ""}`}
    >
      {eyebrow && (
        <span
          className={`text-sm font-semibold uppercase tracking-[0.2em] ${dark ? "text-gold-400" : "text-clay-700"}`}
        >
          {eyebrow}
        </span>
      )}
      <h2
        id={id}
        className={`mt-4 font-display text-3xl font-semibold leading-tight tracking-tight text-balance sm:text-5xl ${
          dark ? "text-sand-50" : "text-forest-800"
        }`}
      >
        {title}
      </h2>
      {children && (
        <p className={`mt-5 text-lg leading-relaxed text-pretty ${dark ? "text-sand-200/80" : "text-forest-700"}`}>
          {children}
        </p>
      )}
    </motion.div>
  );
}
