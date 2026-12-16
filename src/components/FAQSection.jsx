import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ChevronDown } from "lucide-react";
import { faqs } from "../data/faqs.js";
import { useLocation } from "../lib/router.jsx";
import { Button } from "./Button.jsx";

const groups = [...new Set(faqs.map((f) => f.group))];

export function FAQSection() {
  const { hash } = useLocation();
  const [open, setOpen] = useState(() => {
    const id = hash.slice(1);
    return faqs.some((f) => f.id === id) ? id : "how-to-book";
  });

  // A link such as /faq#cancellation opens that answer.
  useEffect(() => {
    const id = hash.slice(1);
    if (faqs.some((f) => f.id === id)) setOpen(id);
  }, [hash]);

  return (
    <section className="relative bg-sand-50 py-16 sm:py-24">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <div className="space-y-12">
          {groups.map((g) => (
            <div key={g}>
              <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-clay-700">{g}</h2>
              <div className="mt-3 divide-y divide-forest-800/15 border-y border-forest-800/15">
                {faqs
                  .filter((f) => f.group === g)
                  .map((f) => {
                    const isOpen = open === f.id;
                    return (
                      <div key={f.id} id={f.id} className="scroll-target">
                        <h3>
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? "" : f.id)}
                            className="flex w-full items-center justify-between gap-4 py-5 text-left"
                            aria-expanded={isOpen}
                            aria-controls={`${f.id}-panel`}
                          >
                            <span className="font-display text-lg font-medium text-forest-800 text-pretty">{f.q}</span>
                            <ChevronDown
                              size={20}
                              aria-hidden="true"
                              className={`shrink-0 text-clay-600 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`}
                            />
                          </button>
                        </h3>
                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              id={`${f.id}-panel`}
                              role="region"
                              aria-label={f.q}
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: "easeInOut" }}
                              className="overflow-hidden"
                            >
                              <p className="pb-5 pr-8 text-base leading-relaxed text-forest-700 text-pretty">{f.a}</p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-14 rounded-2xl bg-forest-800 p-8 text-center on-forest">
          <p className="font-display text-2xl font-semibold text-sand-50">Still have a question?</p>
          <p className="mx-auto mt-2 max-w-md text-sand-200/85 text-pretty">
            Send it with an enquiry and the RIFTORA team will reply.
          </p>
          <Button to="/plan" variant="gold" className="mt-6">
            Plan Your Getaway
          </Button>
        </div>
      </div>
    </section>
  );
}

