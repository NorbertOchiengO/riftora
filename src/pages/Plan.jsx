import { PageHeader } from "../components/PageHeader.jsx";
import { BookingEnquiry } from "../components/BookingEnquiry.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function Plan() {
  usePageMeta({
    title: "Plan your getaway",
    description: "Enquire about a RIFTORA experience or send a booking request. The team reviews every request and confirms with you.",
  });
  return (
    <>
      <PageHeader eyebrow="Plan your getaway" title="Ready for your next journey?">
        Ask a question or send a booking request. Nothing is confirmed until the RIFTORA team confirms it with you.
      </PageHeader>
      <BookingEnquiry />
    </>
  );
}
