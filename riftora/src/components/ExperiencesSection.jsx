import { useState } from "react";
import { useExperiences } from "../lib/experienceContext.jsx";
import { useEnquiry } from "../lib/enquiryContext.jsx";
import { ExperienceCard } from "./ExperienceCard.jsx";
import { ExperienceModal } from "./ExperienceModal.jsx";
import { Button } from "./Button.jsx";

/**
 * Experience cards + the detail modal. `categoryId` filters the list and
 * `limit` caps it (home page). Selecting an experience in the modal routes to
 * the Plan page with that experience preselected.
 */
export function ExperiencesGrid({ categoryId = null, limit = null, emptyTitle, emptyBody, emptyTo = "/plan" }) {
  const experiences = useExperiences();
  const { startRequest } = useEnquiry();
  const [selected, setSelected] = useState(null);

  let list = categoryId ? experiences.filter((e) => e.categoryId === categoryId) : experiences;
  if (limit) list = list.slice(0, limit);

  return (
    <>
      {list.length === 0 ? (
        <div className="rounded-2xl border border-forest-800/15 bg-sand-50 p-8 text-center">
          <p className="font-display text-2xl font-semibold text-forest-800">{emptyTitle ?? "Nothing listed here yet."}</p>
          <p className="mx-auto mt-3 max-w-xl text-forest-700 text-pretty">
            {emptyBody ??
              "We are still adding experiences in this category. Tell us what you have in mind and the RIFTORA team will get back to you."}
          </p>
          <Button to={emptyTo} variant="forest" className="mt-6">
            Tell us what you're looking for
          </Button>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((exp, i) => (
            <ExperienceCard key={exp.id} experience={exp} index={i} onOpen={setSelected} />
          ))}
        </div>
      )}

      <ExperienceModal
        experience={selected}
        onClose={() => setSelected(null)}
        onRequest={(exp, mode) => {
          // Close the modal, preselect the experience and go to the Plan page.
          setSelected(null);
          startRequest(exp, mode);
        }}
      />
    </>
  );
}
