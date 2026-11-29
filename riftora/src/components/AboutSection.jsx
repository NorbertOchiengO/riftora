import { motion } from "motion/react";
import { SafeImage } from "./SafeImage.jsx";
import { Button } from "./Button.jsx";
import { SectionHeading } from "./SectionHeading.jsx";
import { posterById } from "../data/posters.js";

// About RIFTORA. No years of experience, customer numbers, awards or partner
// claims appear here because none have been verified.
export function AboutSection({ withLink = false }) {
  const poster = posterById["kenya-stories"];
  return (
    <section className="relative bg-sand-50 py-16 sm:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <SectionHeading eyebrow="About RIFTORA" title="Discover Kenya, beyond the ordinary.">
            RIFTORA is a travel and experience-discovery platform that starts with Kenya.
          </SectionHeading>
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: "easeOut", delay: 0.1 }}
            className="mt-6 max-w-2xl space-y-5 text-lg leading-relaxed text-forest-700 text-pretty"
          >
            <p>
              From coastal getaways and wildlife safaris to forest trails, mountain treks and easy weekend escapes,
              we bring Kenya's most memorable places and experiences together in one place, so you can find the one
              that fits your next break.
            </p>
            <p>
              Our aim is to make exceptional getaways feel within reach for more people: individuals, couples,
              families and groups. Premium in feel, welcoming and accessible in approach, and always built around
              freedom, curiosity and a fresh start.
            </p>
          </motion.div>
          {withLink && (
            <div className="mt-8">
              <Button to="/about" variant="outline-light">
                More about RIFTORA
              </Button>
            </div>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="lg:col-span-5"
        >
          <div className="mx-auto max-w-sm overflow-hidden rounded-2xl shadow-xl shadow-forest-900/15">
            <SafeImage src={poster.full} alt={poster.alt} className="aspect-[4/5] w-full object-cover" loading="lazy" />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
