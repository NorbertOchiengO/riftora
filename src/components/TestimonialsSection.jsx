import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { Star, Quote, RefreshCw, PenLine, ArrowRight } from "lucide-react";
import { supabase } from "../lib/supabase.js";
import { useExperiences } from "../lib/experienceContext.jsx";
import { ReviewForm } from "./ReviewForm.jsx";
import { SectionHeading } from "./SectionHeading.jsx";
import { Button } from "./Button.jsx";

const isHttps = (v) => typeof v === "string" && /^https:\/\//i.test(v);

// Photo avatar when a valid image is available, otherwise (or if it fails to
// load) the author's initial on a brand block — never a broken image icon.
export function Avatar({ name, photoUrl }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const showPhoto = isHttps(photoUrl) && failedUrl !== photoUrl;
  if (showPhoto) {
    return (
      <img
        src={photoUrl}
        alt={`Photo from ${name}'s trip`}
        className="h-11 w-11 rounded-full object-cover ring-2 ring-gold-400"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(photoUrl)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-800 font-display text-base font-semibold text-gold-400 ring-2 ring-gold-400"
    >
      {(name?.trim()?.[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function Stars({ rating }) {
  return (
    <div className="flex gap-0.5" role="img" aria-label={`Rated ${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={16}
          aria-hidden="true"
          className={n <= rating ? "fill-gold-400 text-gold-600" : "fill-transparent text-forest-800/30"}
        />
      ))}
    </div>
  );
}

function TestimonialCard({ t, index }) {
  return (
    <motion.figure
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.6, ease: "easeOut", delay: (index % 3) * 0.1 }}
      className="flex flex-col rounded-2xl border border-forest-800/10 bg-sand-50 p-6 shadow-sm shadow-forest-900/5"
    >
      <Quote size={22} aria-hidden="true" className="text-clay-500" />
      <div className="mt-3 flex items-center gap-3">
        <Avatar name={t.authorName} photoUrl={t.photoUrl} />
        <div>
          <figcaption className="text-sm font-semibold text-forest-800">{t.authorName}</figcaption>
          {(t.authorOrigin || t.experienceTitle) && (
            <p className="text-xs text-forest-700/80">
              {[t.authorOrigin, t.experienceTitle].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      </div>
      <div className="mt-3">
        <Stars rating={t.rating} />
      </div>
      <h3 className="mt-3 font-display text-base font-semibold text-forest-800 text-pretty">{t.title}</h3>
      <blockquote className="mt-2 flex-1 text-sm leading-relaxed text-forest-700 text-pretty">{t.body}</blockquote>
    </motion.figure>
  );
}

/**
 * Approved customer reviews.
 *  - `compact` (home page): shows a short row and hides itself when there is
 *    nothing to show, with a link to the Reviews page.
 *  - default (Reviews page): all states plus the "Share your story" form.
 */
export function TestimonialsSection({ compact = false, limit = 9, tone = "sand" }) {
  const experiences = useExperiences();
  const [reviews, setReviews] = useState([]);
  const [state, setState] = useState("loading"); // loading | ready | error
  const [showForm, setShowForm] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const retry = useCallback(() => {
    setState("loading");
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setState("error");
      return;
    }
    let cancelled = false;
    (async () => {
      // `approved = true` is also enforced by row-level security for visitors;
      // the explicit filter keeps pending reviews out even when a signed-in
      // team member is browsing the public page.
      const { data, error } = await supabase
        .from("testimonials")
        .select("id, author_name, author_origin, experience_id, rating, title, body, photo_url")
        .eq("approved", true)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (cancelled) return;
      if (error || !Array.isArray(data)) {
        if (error) console.error("Failed to load testimonials:", error.message);
        setState("error");
        return;
      }
      setReviews(
        data.map((r) => ({
          id: r.id,
          authorName: r.author_name,
          authorOrigin: r.author_origin,
          experienceId: r.experience_id,
          rating: r.rating,
          title: r.title,
          body: r.body,
          photoUrl: r.photo_url,
        })),
      );
      setState("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, limit]);

  const titleFor = (id) => experiences.find((x) => x.id === id)?.title ?? null;

  // On the home page a section with nothing to show would be noise.
  if (compact && (state !== "ready" || reviews.length === 0)) return null;

  return (
    <section id="testimonials" className={`relative py-16 sm:py-24 ${tone === "light" ? "bg-sand-50" : "bg-sand-200"}`}>
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        {compact ? (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeading eyebrow="Traveller stories" title="Reviews from the road.">
              Honest words from travellers who went on a journey with us.
            </SectionHeading>
            <Button to="/reviews" variant="outline-light">
              All reviews <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>
        ) : null}

        {state === "loading" && (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading reviews">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-72 animate-pulse rounded-2xl border border-forest-800/10 bg-sand-300/60" />
            ))}
          </div>
        )}

        {state === "error" && (
          <div className="mt-10 flex flex-col gap-4 rounded-2xl border border-forest-800/15 bg-sand-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-forest-700">Reviews could not be loaded right now.</p>
            <Button variant="outline-light" size="sm" onClick={retry}>
              <RefreshCw size={15} aria-hidden="true" />
              Retry
            </Button>
          </div>
        )}

        {state === "ready" && reviews.length === 0 && (
          <p className="mt-10 rounded-2xl border border-forest-800/15 bg-sand-50 p-5 text-sm text-forest-700">
            No reviews yet — be the first to share your journey.
          </p>
        )}

        {state === "ready" && reviews.length > 0 && (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {reviews.map((t, i) => (
              <TestimonialCard key={t.id} t={{ ...t, experienceTitle: titleFor(t.experienceId) }} index={i} />
            ))}
          </div>
        )}

        {!compact && (
          <div className="mt-14 border-t border-forest-800/15 pt-10">
            {showForm ? (
              <div className="mx-auto max-w-3xl">
                <ReviewForm onDone={() => setShowForm(false)} />
              </div>
            ) : (
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-xl text-forest-700 text-pretty">
                  Been on a RIFTORA experience? We'd love to hear how it went.
                </p>
                <Button variant="forest" onClick={() => setShowForm(true)} aria-expanded={showForm}>
                  <PenLine size={16} aria-hidden="true" />
                  Share your story
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
