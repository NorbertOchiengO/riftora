import { motion } from "motion/react";

/** Forest banner at the top of every inner page. */
export function PageHeader({ eyebrow, title, children, aside }) {
  return (
    <header className="on-forest relative bg-forest-800 pt-32 pb-14 sm:pt-40 sm:pb-20">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 sm:px-8 lg:flex-row lg:items-end lg:justify-between">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="max-w-3xl"
        >
          {eyebrow && (
            <span className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">{eyebrow}</span>
          )}
          <h1 className="mt-4 font-display text-4xl font-semibold leading-[1.08] tracking-tight text-sand-50 text-balance sm:text-6xl">
            {title}
          </h1>
          {children && (
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-sand-200/85 text-pretty">{children}</p>
          )}
        </motion.div>
        {aside}
      </div>
    </header>
  );
}
