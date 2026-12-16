import { PageHeader } from "../components/PageHeader.jsx";
import { CategoryTiles } from "../components/CategoryTiles.jsx";
import { ExperiencesGrid } from "../components/ExperiencesSection.jsx";
import { SectionHeading } from "../components/SectionHeading.jsx";
import { Button } from "../components/Button.jsx";
import { CtaBand } from "../components/CtaBand.jsx";
import { useExperiences } from "../lib/experienceContext.jsx";
import { useSearchParams } from "../lib/router.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { categoryById } from "../data/categories.js";
import { countByCategory } from "../lib/categoryCounts.js";

const FEATURED = 6; // the rest live on /experiences/all

export default function Experiences() {
  const experiences = useExperiences();
  const [params, setParams] = useSearchParams();
  const requested = params.get("category");
  const category = categoryById[requested] ?? null;

  usePageMeta({
    title: category ? category.name : "Experiences",
    description: category
      ? `${category.name} with RIFTORA. ${category.blurb}`
      : "Browse RIFTORA experiences across Kenya by category: coastal getaways, safari, nature walks, mountain treks, weekend escapes and more.",
  });

  return (
    <>
      <PageHeader eyebrow="Experiences" title="Find your next journey in Kenya.">
        Browse by category, open any experience for its itinerary outline and photos, then enquire or send a booking
        request.
      </PageHeader>

      <section className="bg-sand-200 pt-14 sm:pt-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <h2 className="sr-only">Categories</h2>
          <CategoryTiles
            counts={countByCategory(experiences)}
            activeId={category?.id}
            hrefFor={(c) => (c.id === category?.id ? "/experiences#results" : `/experiences?category=${c.id}#results`)}
          />
        </div>
      </section>

      <section id="results" className="bg-sand-200 py-14 sm:py-20" aria-labelledby="results-heading">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeading id="results-heading" eyebrow={category ? "Category" : "All experiences"} title={category ? category.name : "Everything we have listed."}>
              {category ? category.blurb : undefined}
            </SectionHeading>
            {category && (
              <Button variant="outline-light" onClick={() => setParams({ category: null })} className="shrink-0">
                Show all experiences
              </Button>
            )}
          </div>
          <ExperiencesGrid
            categoryId={category?.id ?? null}
            limit={category ? null : FEATURED}
            emptyTo={category ? `/plan?category=${category.id}` : "/plan"}
            emptyTitle={category ? `${category.name}: coming soon.` : undefined}
            emptyBody={
              category
                ? "We have not listed an experience in this category yet. Tell us what you would like and the RIFTORA team will get back to you."
                : undefined
            }
          />
          {!category && experiences.length > FEATURED && (
            <div className="mt-10 flex flex-col items-center gap-3 rounded-2xl border border-forest-800/10 bg-sand-50 p-6 text-center">
              <p className="font-display text-2xl font-semibold text-forest-800">See all experiences</p>
              <p className="max-w-lg text-sm text-forest-700 text-pretty">
                Browse every experience in one feed and read comments from travellers who went.
              </p>
              <Button to="/experiences/all" variant="forest">See all experiences</Button>
            </div>
          )}
        </div>
      </section>

      <CtaBand title="Can't find what you're after?" body="Describe the trip you have in mind and we'll help you shape it." />
    </>
  );
}
