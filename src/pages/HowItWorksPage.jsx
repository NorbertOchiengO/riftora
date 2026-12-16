import { PageHeader } from "../components/PageHeader.jsx";
import { HowItWorks } from "../components/HowItWorks.jsx";
import { CtaBand } from "../components/CtaBand.jsx";
import { Button } from "../components/Button.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function HowItWorksPage() {
  usePageMeta({
    title: "How it works",
    description: "How RIFTORA works: discover an experience, enquire or send a booking request, and wait for the team to confirm. No online payment is taken.",
  });
  return (
    <>
      <PageHeader eyebrow="How it works" title="Simple to start. Clear at every step.">
        Two ways to begin: ask a question with an enquiry, or send a booking request where an experience allows it.
      </PageHeader>
      <HowItWorks tone="light" showCta={false} />
      <section className="bg-sand-200 py-14 sm:py-16">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 px-5 text-center sm:px-8">
          <p className="text-lg text-forest-700 text-pretty">
            Wondering about cancellations, payments or what is included? We have answered the common questions.
          </p>
          <Button to="/faq" variant="outline-light">
            Read the FAQ
          </Button>
        </div>
      </section>
      <CtaBand />
    </>
  );
}
