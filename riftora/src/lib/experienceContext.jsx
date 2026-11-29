import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { experiences as staticExperiences } from "../data/experiences.js";
import { mergeExperiences } from "./experienceMerge.js";
import { supabase } from "./supabase.js";

const ExperienceContext = createContext(
  mergeExperiences(staticExperiences, null),
);

const PUBLIC_COLUMNS =
  "id, slug, status, title, tagline, description, full_description, category, category_slug, booking_mode, is_active, duration_label, price_from, price_currency, price_note, pricing_unit, availability_note, available_from, available_to, min_group_size, max_group_size, sort_order, itinerary, gallery, hero_image, card_image, poster_alt, destination, location, highlights, includes, excludes, important_info";

/**
 * Provides the public experience list: the static content in
 * `data/experiences.js` overlaid with the admin-managed settings from
 * `public.experiences`. If the database is unreachable the static list is
 * used, so the site never renders empty because of a backend problem.
 */
export function ExperienceProvider({ children }) {
  const [rows, setRows] = useState(null);
  const [hidden, setHidden] = useState([]);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    supabase
      .from("experiences")
      .select(PUBLIC_COLUMNS)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.warn("Experience settings unavailable, using defaults:", error.message);
          return;
        }
        setRows(data);
      });
    // Ids of built-in experiences the team has taken down (ids only).
    Promise.resolve(supabase.rpc("unpublished_experience_ids")).then(({ data, error }) => {
      if (!cancelled && !error && Array.isArray(data)) setHidden(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(() => mergeExperiences(staticExperiences, rows, hidden), [rows, hidden]);
  return <ExperienceContext.Provider value={value}>{children}</ExperienceContext.Provider>;
}

export function useExperiences() {
  return useContext(ExperienceContext);
}
