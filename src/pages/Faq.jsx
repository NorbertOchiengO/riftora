import { PageHeader } from "../components/PageHeader.jsx";
import { FAQSection } from "../components/FAQSection.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function Faq() {
  usePageMeta({
    title: "FAQ",
    description: "Answers about booking with RIFTORA: enquiries, booking requests, confirmation, travel dates, groups, cancellations, payments and support.",
  });
  return (
    <>
      <PageHeader eyebrow="Good to know" title="Questions, answered.">
        How enquiries and booking requests work, and what to expect next.
      </PageHeader>
      <FAQSection />
    </>
  );
}
