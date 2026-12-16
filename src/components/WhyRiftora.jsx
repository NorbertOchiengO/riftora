import { motion } from "motion/react";
import { Sparkles, Compass, Users, MapPin } from "lucide-react";
import { SectionHeading } from "./SectionHeading.jsx";

const reasons = [
  {
    icon: MapPin,
    title: "Kenya, discovered",
    body: "From the coast to the mountains, we start close to home and point you to places worth the journey.",
  },
  {
    icon: Sparkles,
    title: "Memorable, not complicated",
    body: "Each experience is described clearly, so you can picture the trip and decide with confidence.",
  },
  {
    icon: Users,
    title: "For every kind of traveller",
    body: "Solo explorers, couples, families and groups of friends are all welcome.",
  },
  {
    icon: Compass,
    title: "Premium feel, accessible approach",
    body: "A well-planned getaway should not have to feel out of reach.",
  },
];

export function WhyRiftora({ tone = "forest" }) {
  const dark = tone === "forest";
  return (
    <section className={`${dark ? "on-forest bg-forest-800" : "bg-sand-200"} relative py-16 sm:py-24`}>
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading eyebrow="Why RIFTORA" title="Travel that feels as good as it looks." tone={dark ? "dark" : "light"}>
          Everything we do is built around making your next escape easier to find, easier to plan and worth
          remembering.
        </SectionHeading>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {reasons.map((r, i) => (
            <motion.div
              key={r.title}
              initial={{ opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.6, ease: "easeOut", delay: i * 0.08 }}
              className={`rounded-2xl border p-6 ${
                dark ? "border-white/10 bg-forest-700" : "border-forest-800/10 bg-sand-50"
              }`}
            >
              <div
                className={`inline-flex rounded-xl p-3 ${dark ? "bg-gold-400/15 text-gold-400" : "bg-gold-400/30 text-forest-800"}`}
              >
                <r.icon size={22} aria-hidden="true" />
              </div>
              <h3 className={`mt-5 font-display text-lg font-semibold ${dark ? "text-sand-50" : "text-forest-800"}`}>
                {r.title}
              </h3>
              <p className={`mt-2 text-sm leading-relaxed text-pretty ${dark ? "text-sand-200/80" : "text-forest-700"}`}>
                {r.body}
              </p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
