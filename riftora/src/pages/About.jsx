import { PageHeader } from "../components/PageHeader.jsx";
import { AboutSection } from "../components/AboutSection.jsx";
import { BrandPersonality } from "../components/BrandPersonality.jsx";
import { WhyRiftora } from "../components/WhyRiftora.jsx";
import { CtaBand } from "../components/CtaBand.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

export default function About() {
  usePageMeta({
    title: "About",
    description: "RIFTORA is a Kenyan travel and experience-discovery platform for individuals, couples, families and groups looking for memorable getaways.",
  });
  return (
    <>
      <PageHeader eyebrow="About" title="Journeys Beyond the Ordinary.">
        Who RIFTORA is, what we are building and the spirit behind every journey.
      </PageHeader>
      <AboutSection />
      <BrandPersonality />
      <WhyRiftora tone="forest" />
      <CtaBand />
    </>
  );
}
