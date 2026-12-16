import { HeroSection } from "../components/HeroSection.jsx";
import { SectionHeading } from "../components/SectionHeading.jsx";
import { CategoryTiles } from "../components/CategoryTiles.jsx";
import { ExperiencesGrid } from "../components/ExperiencesSection.jsx";
import { WhyRiftora } from "../components/WhyRiftora.jsx";
import { ProductCard } from "../components/ProductCard.jsx";
import { TestimonialsSection } from "../components/TestimonialsSection.jsx";
import { CtaBand } from "../components/CtaBand.jsx";
import { Button } from "../components/Button.jsx";
import { useExperiences } from "../lib/experienceContext.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { products as builtInProducts } from "../data/products.js";
import { useProducts } from "../lib/productContext.jsx";
import { countByCategory } from "../lib/categoryCounts.js";

export default function Home() {
  usePageMeta({});
  const experiences = useExperiences();
  const { byId } = useProducts();
  const featuredShop = [1, 6, 12, 20].map((i) => byId[builtInProducts[i].id]).filter(Boolean);

  return (
    <>
      <HeroSection />

      <section className="bg-sand-200 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <SectionHeading eyebrow="Find your kind of journey" title="Explore Kenya by what you love.">
            Pick a category to see the experiences we have listed, or tell us what you are after.
          </SectionHeading>
          <div className="mt-12">
            <CategoryTiles counts={countByCategory(experiences)} hrefFor={(c) => `/experiences?category=${c.id}#results`} />
          </div>
        </div>
      </section>

      <section className="bg-sand-50 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeading eyebrow="Featured experiences" title="Curated adventures, chosen for how they feel." />
            <Button to="/experiences" variant="outline-light" className="shrink-0">
              View all experiences
            </Button>
          </div>
          <div className="mt-12">
            <ExperiencesGrid limit={3} />
          </div>
        </div>
      </section>

      <WhyRiftora tone="forest" />

      <section className="bg-sand-200 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeading eyebrow="The RIFTORA shop" title="Gear for the journey.">
              Branded travel and adventure essentials. Send an order request and the team confirms the details.
            </SectionHeading>
            <Button to="/shop" variant="outline-light" className="shrink-0">
              Visit the shop
            </Button>
          </div>
          <ul className="mt-12 grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
            {featuredShop.map((p, i) => (
              <ProductCard key={p.id} product={p} index={i} />
            ))}
          </ul>
        </div>
      </section>

      <TestimonialsSection compact limit={3} tone="light" />

      <CtaBand />
    </>
  );
}
