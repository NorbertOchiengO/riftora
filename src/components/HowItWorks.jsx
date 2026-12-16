import { motion } from "motion/react";
import { Search, GitFork, ClipboardList, MailCheck, CheckCircle2 } from "lucide-react";
import { SectionHeading } from "./SectionHeading.jsx";
import { Button } from "./Button.jsx";

// The hybrid journey: enquire OR send a booking request, then wait for the
// team to confirm. Order is real here (it is a process), so steps are numbered.
const steps = [
  { icon: Search, title: "Discover an experience", body: "Browse by category and open any experience for its itinerary outline and photos." },
  { icon: GitFork, title: "Enquire or request to book", body: "Ask a question with an enquiry, or, where an experience allows it, send a booking request." },
  { icon: ClipboardList, title: "Share your travel details", body: "Tell us your preferred date, how many are travelling and anything we should know." },
  { icon: MailCheck, title: "Get an acknowledgement", body: "You will see a confirmation on screen, with a reference number for booking requests." },
  { icon: CheckCircle2, title: "The RIFTORA team confirms", body: "A team member reviews your request and confirms details and availability with you. Nothing is booked until then." },
];

export function HowItWorks({ tone = "forest", showCta = true }) {
  const dark = tone === "forest";
  return (
    <section className={`${dark ? "on-forest bg-forest-800" : "bg-sand-50"} relative py-16 sm:py-24`}>
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading
          eyebrow="How it works"
          title="From idea to itinerary, in five steps."
          tone={dark ? "dark" : "light"}
          align="center"
        >
          Enquire about any experience, or send a booking request where one is offered. Nothing is confirmed until
          our team confirms it with you.
        </SectionHeading>

        <ol className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s, i) => (
            <motion.li
              key={s.title}
              initial={{ opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.6, ease: "easeOut", delay: i * 0.08 }}
              className="relative text-center"
            >
              <div
                className={`mx-auto inline-flex rounded-2xl p-4 ${dark ? "bg-gold-400/15 text-gold-400" : "bg-gold-400/30 text-forest-800"}`}
              >
                <s.icon size={26} aria-hidden="true" />
              </div>
              <div
                className={`mt-4 font-display text-4xl font-semibold ${dark ? "text-forest-300/60" : "text-clay-400/70"}`}
                aria-hidden="true"
              >
                {String(i + 1).padStart(2, "0")}
              </div>
              <h3 className={`mt-2 font-display text-lg font-semibold ${dark ? "text-sand-50" : "text-forest-800"}`}>
                {s.title}
              </h3>
              <p className={`mt-2 text-sm leading-relaxed text-pretty ${dark ? "text-sand-200/80" : "text-forest-700"}`}>
                {s.body}
              </p>
            </motion.li>
          ))}
        </ol>

        {showCta && (
          <div className="mt-12 flex justify-center">
            <Button to="/plan" variant={dark ? "gold" : "forest"} size="lg">
              Plan Your Getaway
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
