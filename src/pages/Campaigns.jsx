import { PageHeader } from "../components/PageHeader.jsx";
import { CampaignGallery } from "../components/CampaignGallery.jsx";
import { CtaBand } from "../components/CtaBand.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function Campaigns() {
  usePageMeta({
    title: "Campaigns",
    description: "The RIFTORA campaign posters: Kenya's coast, wildlife, trails, mountains and more. Tap any poster to see it full size.",
  });
  return (
    <>
      <PageHeader eyebrow="Campaigns" title="Kenya, in colour.">
        A look at the RIFTORA campaign artwork: coast, wild places, mountains and weekends away. Tap a poster to see it
        full size.
      </PageHeader>
      <CampaignGallery />
      <CtaBand title="Seen somewhere you'd like to go?" body="Tell us which poster caught your eye and we'll point you to the right experience." />
    </>
  );
}
