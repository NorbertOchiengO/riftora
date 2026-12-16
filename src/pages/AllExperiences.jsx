import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowUpRight, MessageCircle, PenLine, RefreshCw } from "lucide-react";
import { PageHeader } from "../components/PageHeader.jsx";
import { SafeImage } from "../components/SafeImage.jsx";
import { Avatar, Stars } from "../components/TestimonialsSection.jsx";
import { ExperienceModal } from "../components/ExperienceModal.jsx";
import { Button } from "../components/Button.jsx";
import { Link } from "../lib/router.jsx";
import { useExperiences } from "../lib/experienceContext.jsx";
import { useEnquiry } from "../lib/enquiryContext.jsx";
import { supabase } from "../lib/supabase.js";
import { usePageMeta } from "../lib/usePageMeta.js";
import { categories } from "../data/categories.js";
import { formatPrice } from "../lib/experienceMerge.js";

const PAGE = 6; // posts per batch, so the feed stays light however many experiences are added

/** Approved traveller reviews, grouped by experience. Only real, moderated rows. */
function useComments() {
  const [byExperience, setBy] = useState({});
  const [state, setState] = useState("loading"); // loading | ready | error
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (!supabase) { setState("error"); return; }
    let cancelled = false;
    setState("loading");
    (async () => {
      const { data, error } = await supabase
        .from("testimonials")
        .select("id, author_name, author_origin, experience_id, rating, title, body, photo_url")
        .eq("approved", true)
        .order("created_at", { ascending: false })
        .limit(500);
      if (cancelled) return;
      if (error || !Array.isArray(data)) { setState("error"); return; }
      const map = {};
      for (const r of data) if (r.experience_id) (map[r.experience_id] ??= []).push(r);
      setBy(map);
      setState("ready");
    })();
    return () => { cancelled = true; };
  }, [key]);
  return { byExperience, state, retry: () => setKey((k) => k + 1) };
}

function Comment({ c }) {
  return (
    <li className="flex gap-3">
      <div className="shrink-0 scale-75 origin-top-left -mr-2.5"><Avatar name={c.author_name} photoUrl={c.photo_url} /></div>
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-forest-700">
        <p className="text-pretty">
          <span className="font-semibold text-forest-800">{c.author_name}</span>
          {c.author_origin && <span className="text-forest-700/70"> · {c.author_origin}</span>}
        </p>
        <div className="my-0.5 scale-90 origin-left"><Stars rating={c.rating} /></div>
        <p className="text-pretty"><span className="font-medium text-forest-800">{c.title}</span> {c.body}</p>
      </div>
    </li>
  );
}

function Post({ experience, comments, commentsState, onOpen }) {
  const [open, setOpen] = useState(false);
  const price = formatPrice(experience);
  const n = comments.length;
  const avg = n ? comments.reduce((s, c) => s + c.rating, 0) / n : null;
  const shown = open ? comments : comments.slice(0, 2);
  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="overflow-hidden rounded-2xl border border-forest-800/10 bg-sand-50 shadow-sm shadow-forest-900/5"
    >
      <header className="flex items-center gap-3 p-4">
        <SafeImage src={experience.image} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-gold-400" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-forest-800">{experience.title}</p>
          <p className="truncate text-xs text-forest-700/80">{[experience.label, experience.durationLabel].filter(Boolean).join(" · ")}</p>
        </div>
        {avg !== null && (
          <span className="shrink-0 rounded-full bg-forest-800/5 px-2.5 py-1 text-xs font-semibold text-forest-800">
            ★ {avg.toFixed(1)} <span className="font-normal text-forest-700/70">({n})</span>
          </span>
        )}
      </header>

      <button type="button" onClick={(e) => onOpen(experience, e.currentTarget)} aria-label={`View details and photos for ${experience.title}`}
        className="relative block aspect-[4/5] w-full overflow-hidden bg-forest-800">
        <SafeImage src={experience.image} alt={experience.alt} className="h-full w-full object-cover" loading="lazy" />
      </button>

      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={(e) => onOpen(experience, e.currentTarget)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 underline decoration-gold-500 decoration-2 underline-offset-4 hover:text-clay-700">
            Explore experience <ArrowUpRight size={16} aria-hidden="true" />
          </button>
          {price && <span className="text-xs font-semibold text-clay-700">{price}</span>}
        </div>
        <p className="text-sm leading-relaxed text-forest-700 text-pretty">
          <span className="font-semibold text-forest-800">{experience.title}</span> {experience.description}
        </p>

        <div className="border-t border-forest-800/10 pt-3">
          {commentsState === "loading" && <div className="h-10 animate-pulse rounded-lg bg-sand-300/60" aria-busy="true" />}
          {commentsState === "error" && <p className="text-xs text-forest-700/80">Traveller comments could not be loaded right now.</p>}
          {commentsState === "ready" && n === 0 && (
            <p className="flex items-center gap-2 text-sm text-forest-700/80">
              <MessageCircle size={16} aria-hidden="true" /> No traveller comments yet.
              <Link to="/reviews" className="font-semibold text-forest-800 underline decoration-gold-500 underline-offset-4">Share yours</Link>
            </p>
          )}
          {commentsState === "ready" && n > 0 && (
            <>
              <ul className="space-y-3">{shown.map((c) => <Comment key={c.id} c={c} />)}</ul>
              {n > 2 && (
                <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
                  className="mt-3 text-sm font-semibold text-forest-700 hover:text-clay-700">
                  {open ? "Show fewer comments" : `View all ${n} comments`}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </motion.article>
  );
}

export default function AllExperiences() {
  usePageMeta({
    title: "All experiences",
    description: "Every RIFTORA experience in one feed, with comments from travellers who went.",
  });
  const experiences = useExperiences();
  const { startRequest } = useEnquiry();
  const { byExperience, state, retry } = useComments();
  const [cat, setCat] = useState("all");
  const [count, setCount] = useState(PAGE);
  const [selected, setSelected] = useState(null);

  const present = useMemo(() => categories.filter((c) => experiences.some((e) => e.categoryId === c.id)), [experiences]);
  const list = cat === "all" ? experiences : experiences.filter((e) => e.categoryId === cat);
  useEffect(() => setCount(PAGE), [cat]);

  return (
    <>
      <PageHeader eyebrow="All experiences" title="Everything we offer, and what travellers say.">
        Scroll every RIFTORA experience, read comments from people who went, and open any one for its itinerary and photos.
      </PageHeader>

      <section className="bg-sand-200 py-10 sm:py-14">
        <div className="mx-auto max-w-xl px-4 sm:px-0">
          <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter by category">
            {[{ id: "all", name: "All" }, ...present].map((c) => (
              <button key={c.id} type="button" onClick={() => setCat(c.id)} aria-pressed={cat === c.id}
                className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors ${cat === c.id ? "border-forest-800 bg-forest-800 text-sand-50" : "border-forest-800/20 bg-sand-50 text-forest-800 hover:border-forest-800/50"}`}>
                {c.short ?? c.name}
              </button>
            ))}
          </div>

          {state === "error" && (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-forest-800/15 bg-sand-50 p-4 text-sm text-forest-700">
              Traveller comments could not be loaded.
              <Button variant="outline-light" size="sm" onClick={retry}><RefreshCw size={15} aria-hidden="true" /> Retry</Button>
            </div>
          )}

          {list.length === 0 ? (
            <p className="rounded-2xl border border-forest-800/15 bg-sand-50 p-6 text-center text-forest-700">Nothing listed here yet.</p>
          ) : (
            <div className="space-y-6">
              {list.slice(0, count).map((e) => (
                <Post key={e.id} experience={e} comments={byExperience[e.id] ?? []} commentsState={state} onOpen={setSelected} />
              ))}
            </div>
          )}

          {list.length > count && (
            <div className="mt-8 text-center">
              <Button variant="outline-light" onClick={() => setCount((c) => c + PAGE)}>Load more experiences</Button>
            </div>
          )}

          <div className="mt-10 flex items-center justify-center gap-2 text-sm text-forest-700">
            <PenLine size={16} aria-hidden="true" /> Been on one?
            <Link to="/reviews" className="font-semibold text-forest-800 underline decoration-gold-500 underline-offset-4">Share your story</Link>
          </div>
        </div>
      </section>

      <ExperienceModal
        experience={selected}
        onClose={() => setSelected(null)}
        onRequest={(exp, mode) => { setSelected(null); startRequest(exp, mode); }}
      />
    </>
  );
}
