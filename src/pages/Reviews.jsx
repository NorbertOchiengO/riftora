import { PageHeader } from "../components/PageHeader.jsx";
import { TestimonialsSection } from "../components/TestimonialsSection.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function Reviews() {
  usePageMeta({
    title: "Reviews",
    description: "Traveller reviews of RIFTORA experiences, and a way to share your own.",
  });
  return (
    <>
      <PageHeader eyebrow="Traveller stories" title="Reviews from the road.">
        Honest words from travellers who went on a journey with us.
      </PageHeader>
      <TestimonialsSection />
    </>
  );
}
