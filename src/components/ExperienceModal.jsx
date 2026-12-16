import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Clock, Image as ImageIcon, CalendarDays, Info, MapPin } from "lucide-react";
import { useBodyScrollLock } from "../lib/useBodyScrollLock.js";
import { useFocusTrap } from "../lib/useFocusTrap.js";
import { canBook, canEnquire, formatPrice } from "../lib/experienceMerge.js";
import { SafeImage } from "./SafeImage.jsx";
import { Lightbox } from "./Lightbox.jsx";

const ALL_TABS = [
  { id: "itinerary", label: "Itinerary", icon: CalendarDays },
  { id: "details", label: "Details", icon: Info },
  { id: "gallery", label: "Gallery", icon: ImageIcon },
];

const hasDetails = (e) =>
  !!(e?.fullDescription || e?.destination || e?.location || e?.importantInfo || e?.highlights?.length || e?.includes?.length || e?.excludes?.length);

// Only show tabs that have something in them (experiences created in the
// dashboard may not have an itinerary or gallery yet).
function tabsFor(e) {
  if (!e) return ALL_TABS.slice(0, 1);
  const has = { itinerary: e.itinerary?.length > 0, details: hasDetails(e), gallery: e.gallery?.length > 0 };
  const list = ALL_TABS.filter((t) => has[t.id]);
  return list.length ? list : ALL_TABS.slice(0, 1);
}

/**
 * `preview` renders the same modal for the dashboard: the request buttons are
 * shown as they will appear but do nothing, and there is no URL side effect.
 */
export function ExperienceModal({ experience, onClose, onRequest, preview = false }) {
  const TABS = tabsFor(experience);
  const [tab, setTab] = useState(TABS[0].id);
  const [lightbox, setLightbox] = useState(null);
  const closeRef = useRef(null);
  const panelRef = useRef(null);

  useBodyScrollLock(!!experience);

  // Focus moves into the dialog, Tab is trapped, Escape closes it and focus
  // returns to the card button that opened it. While the lightbox is open it
  // owns Escape/Tab, so the modal's own trap stays quiet.
  useFocusTrap(panelRef, !!experience, {
    onEscape: () => {
      if (lightbox === null) onClose();
    },
    initialFocusRef: closeRef,
  });

  function onTabKeyDown(e) {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = null;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(`exp-tab-${TABS[next].id}`)?.focus();
  }

  const price = formatPrice(experience);
  const experienceId = experience?.id;

  // A newly opened experience always starts on the itinerary, lightbox closed.
  useEffect(() => {
    setTab(tabsFor(experience)[0].id);
    setLightbox(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experienceId]);

  return (
    <AnimatePresence>
      {experience && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[85] overflow-y-auto bg-forest-950/70 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="exp-modal-title"
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            // While the photo viewer is open the panel steps aside (it stays
            // mounted, so tab and scroll position are kept) and returns on close.
            animate={lightbox !== null ? { opacity: 0, y: 24, scale: 0.97 } : { opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.98 }}
            transition={{ duration: 0.4, ease: "easeInOut" }}
            style={lightbox !== null ? { pointerEvents: "none" } : undefined}
            aria-hidden={lightbox !== null ? true : undefined}
            onClick={(e) => e.stopPropagation()}
            className="mx-auto my-8 w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-2xl bg-sand-50 shadow-2xl sm:my-12"
          >
            {/* Hero */}
            <div className="relative">
              <SafeImage
                src={experience.heroImage}
                alt={experience.alt}
                className="aspect-[16/8] w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-900/90 via-forest-900/25 to-transparent" />
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close details"
                className="absolute right-4 top-4 rounded-full bg-forest-900/70 p-2.5 text-sand-50 backdrop-blur-sm transition-colors hover:bg-forest-900"
              >
                <X size={20} />
              </button>
              <div className="absolute bottom-0 left-0 p-6 sm:p-8">
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-forest-900">
                  {experience.label}
                </span>
                <h2 id="exp-modal-title" className="mt-3 font-display text-2xl font-semibold text-sand-50 text-balance sm:text-4xl">
                  {experience.title}
                </h2>
                <p className="mt-2 flex items-center gap-2 text-sm text-sand-100/90">
                  <Clock size={15} className="text-gold-400" />
                  {experience.tagline}
                </p>
                {(price || experience.durationLabel) && (
                  <p className="mt-2 text-sm font-semibold text-gold-400">
                    {[experience.durationLabel, price].filter(Boolean).join(" · ")}
                    {price && experience.priceNote ? (
                      <span className="ml-2 font-normal text-sand-100/80">
                        {experience.priceNote}
                      </span>
                    ) : null}
                  </p>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div
              role="tablist"
              aria-label="Experience details"
              onKeyDown={onTabKeyDown}
              className="flex gap-1 border-b border-forest-800/15 px-4 sm:px-8"
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  id={`exp-tab-${t.id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  aria-controls={`exp-panel-${t.id}`}
                  tabIndex={tab === t.id ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
                    tab === t.id
                      ? "border-clay-500 text-forest-900"
                      : "border-transparent text-forest-700/75 hover:text-forest-900"
                  }`}
                >
                  <t.icon size={15} aria-hidden="true" />
                  {t.label}
                </button>
              ))}
            </div>

            {/* Content */}
            <div
              role="tabpanel"
              id={`exp-panel-${tab}`}
              aria-labelledby={`exp-tab-${tab}`}
              className="p-6 sm:p-8"
            >
              {experience.availabilityNote && tab === "itinerary" && (
                <p className="mb-6 rounded-lg border border-forest-800/15 bg-sand-200 px-4 py-3 text-sm text-forest-700">
                  {experience.availabilityNote}
                </p>
              )}
              {tab === "itinerary" && experience.itinerary.length === 0 && (
                <p className="text-sm text-forest-700">The itinerary for this experience will be shared when you get in touch.</p>
              )}
              {tab === "itinerary" && experience.itinerary.length > 0 && (
                <ol className="relative space-y-8 border-l border-forest-800/20 pl-6">
                  {experience.itinerary.map((d, i) => (
                    <motion.li
                      key={d.day}
                      initial={{ opacity: 0, x: -16 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.4, delay: i * 0.08, ease: "easeOut" }}
                      className="relative"
                    >
                      <span className="absolute -left-[1.95rem] top-1 flex h-3.5 w-3.5 rounded-full bg-clay-500 ring-4 ring-sand-50" />
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-clay-700">
                        {d.day}
                      </p>
                      <h3 className="mt-1 font-display text-lg font-semibold text-forest-800">
                        {d.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-forest-700 text-pretty">
                        {d.body}
                      </p>
                    </motion.li>
                  ))}
                </ol>
              )}
              {tab === "itinerary" && experience.itinerary.length > 0 && (
                <p className="mt-8 text-sm text-forest-700/80">
                  This itinerary is an outline of the experience. The final plan, dates and what is included are
                  confirmed by the RIFTORA team.
                </p>
              )}

              {tab === "details" && <DetailsPanel experience={experience} />}

              {tab === "gallery" && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {experience.gallery.map((img, i) => (
                    <motion.button
                      key={img.src}
                      type="button"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.35, delay: i * 0.06 }}
                      onClick={() => setLightbox(i)}
                      className="group relative aspect-square overflow-hidden rounded-xl"
                      aria-label={`View photo: ${img.alt}`}
                    >
                      <SafeImage
                        src={img.src}
                        alt={img.alt}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                    </motion.button>
                  ))}
                </div>
              )}
            </div>

            {/* Footer CTA */}
            <div className="on-forest flex flex-col gap-3 border-t border-gold-400/30 bg-forest-800 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
              <p className="text-sm text-sand-200/85">
                {canBook(experience)
                  ? "Send a booking request — nothing is confirmed until our team confirms it with you."
                  : "Interested? Send an enquiry and we'll help you plan it."}
              </p>
              <div className="flex flex-col gap-3 sm:flex-row">
                {canBook(experience) && (
                  <button
                    type="button"
                    onClick={() => !preview && onRequest(experience, "booking")}
                    className="inline-flex items-center justify-center rounded-full bg-gold-400 px-6 py-3 text-sm font-semibold text-forest-900 transition-all hover:bg-gold-300 active:scale-[0.98]"
                  >
                    Request to Book
                  </button>
                )}
                {canEnquire(experience) && (
                  <button
                    type="button"
                    onClick={() => !preview && onRequest(experience, "enquiry")}
                    className={
                      canBook(experience)
                        ? "inline-flex items-center justify-center rounded-full border border-sand-200/40 px-6 py-3 text-sm font-semibold text-sand-50 transition-all hover:border-gold-400 hover:bg-white/5 active:scale-[0.98]"
                        : "inline-flex items-center justify-center rounded-full bg-gold-400 px-6 py-3 text-sm font-semibold text-forest-900 transition-all hover:bg-gold-300 active:scale-[0.98]"
                    }
                  >
                    {canBook(experience) ? "Send an Enquiry" : "Enquire About This Experience"}
                  </button>
                )}
              </div>
            </div>
          </motion.div>

          <AnimatePresence>
            {lightbox !== null && (
              <Lightbox
                images={experience.gallery}
                index={lightbox}
                onClose={() => setLightbox(null)}
                onNavigate={(dir) =>
                  setLightbox((cur) =>
                    (cur + dir + experience.gallery.length) % experience.gallery.length,
                  )
                }
              />
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function List({ title, items, tone }) {
  if (!items?.length) return null;
  return (
    <div>
      <h3 className="font-display text-lg font-semibold text-forest-800">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-sm text-forest-700">
        {items.map((it) => (
          <li key={it} className="flex gap-2">
            <span aria-hidden="true" className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${tone}`} />
            <span>{it}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DetailsPanel({ experience: e }) {
  const where = [e.destination, e.location].filter(Boolean).join(" · ");
  return (
    <div className="space-y-6">
      {where && (
        <p className="flex items-center gap-2 text-sm font-semibold text-forest-800">
          <MapPin size={15} aria-hidden="true" className="text-clay-600" />
          {where}
        </p>
      )}
      {e.fullDescription && <p className="whitespace-pre-line text-sm leading-relaxed text-forest-700 text-pretty">{e.fullDescription}</p>}
      <List title="Highlights" items={e.highlights} tone="bg-gold-500" />
      <div className="grid gap-6 sm:grid-cols-2">
        <List title="What's included" items={e.includes} tone="bg-forest-600" />
        <List title="What's not included" items={e.excludes} tone="bg-clay-500" />
      </div>
      {e.importantInfo && (
        <div className="rounded-lg border border-forest-800/15 bg-sand-200 px-4 py-3">
          <h3 className="text-sm font-bold text-forest-800">Important information</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-forest-700">{e.importantInfo}</p>
        </div>
      )}
    </div>
  );
}
