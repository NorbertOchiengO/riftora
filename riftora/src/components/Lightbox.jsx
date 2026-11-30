import { useEffect, useRef } from "react";
import { motion, useMotionValue, useTransform } from "motion/react";
import { X } from "lucide-react";
import { useBodyScrollLock } from "../lib/useBodyScrollLock.js";
import { useFocusTrap } from "../lib/useFocusTrap.js";
import { SafeImage } from "./SafeImage.jsx";

/**
 * Full-screen photo viewer. `images` are { src, alt, full? } — `full` is the
 * large version when the thumbnail is a smaller file. Escape closes only this
 * viewer (not a modal behind it); arrow keys move between photos.
 */
export function Lightbox({ images, index, onClose, onNavigate }) {
  useBodyScrollLock(true);
  const img = images[index];
  const dragX = useMotionValue(0);
  const tilt = useTransform(dragX, [-320, 0, 320], [-9, 0, 9]);
  const lift = useTransform(dragX, [-320, 0, 320], [10, 0, 10]);
  const rootRef = useRef(null);
  const closeBtnRef = useRef(null);

  // Escape closes only the lightbox (not the modal behind it); Tab stays inside.
  useFocusTrap(rootRef, true, { onEscape: onClose, initialFocusRef: closeBtnRef });

  // Hide every scrollbar while the viewer is open (including the page or modal behind it).
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = "*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}";
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowRight") onNavigate(1);
      if (e.key === "ArrowLeft") onNavigate(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNavigate]);

  if (!img) return null;

  const n = images.length;
  const half = Math.floor(n / 2);
  // Signed circular distance of each photo from the one in front.
  const offsetOf = (i) => ((i - index + n + half) % n) - half;
  const urlOf = (im) => im.full ?? im.src.replace(/w=\d+/, "w=1600").replace(/h=\d+/, "h=1200");
  const cards = images
    .map((im, i) => ({ im, i, d: offsetOf(i) }))
    .filter((c) => Math.abs(c.d) <= 3);

  return (
    <motion.div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-forest-950/95 p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label="Close photo viewer"
        className="absolute right-4 top-4 z-10 rounded-full bg-white/10 p-2.5 text-sand-50 transition-colors hover:bg-white/20"
      >
        <X size={22} />
      </button>
      <figure className="max-h-full" onClick={(e) => e.stopPropagation()}>
        <div className="relative mx-auto w-fit">
          {/* Invisible copy of the front photo gives the stack its size (same as before). */}
          <SafeImage
            src={urlOf(img)}
            alt=""
            aria-hidden="true"
            className="invisible max-h-[78vh] max-w-[82vw] rounded-xl object-contain"
          />
          {cards.map(({ im, i, d }) => {
            const front = d === 0;
            const abs = Math.abs(d);
            return (
              <motion.div
                key={i}
                initial={false}
                animate={{
                  x: d * 36,
                  rotate: d * 3.5,
                  scale: 1 - abs * 0.045,
                  opacity: abs > 2 ? 0 : 1,
                  filter: `brightness(${1 - abs * 0.22})`,
                }}
                transition={{
                  type: "spring",
                  stiffness: 140,
                  damping: 20,
                  mass: 0.9,
                  opacity: { duration: 0.35, ease: "easeOut" },
                  filter: { duration: 0.45, ease: "easeOut" },
                }}
                style={{ zIndex: 10 - abs, pointerEvents: abs > 2 ? "none" : "auto" }}
                className="absolute inset-0"
              >
                <motion.div
                  drag={front && n > 1 ? "x" : false}
                  dragSnapToOrigin
                  dragElastic={0.6}
                  dragTransition={{ bounceStiffness: 220, bounceDamping: 24 }}
                  whileTap={front ? { cursor: "grabbing" } : undefined}
                  style={front ? { x: dragX, rotate: tilt, y: lift } : undefined}
                  onDragEnd={(_, info) => {
                    if (info.offset.x < -60 || info.velocity.x < -500) onNavigate(1);
                    else if (info.offset.x > 60 || info.velocity.x > 500) onNavigate(-1);
                  }}
                  onClick={() => {
                    if (!front) onNavigate(d);
                  }}
                  className={`h-full w-full overflow-hidden rounded-xl shadow-2xl shadow-black/50 ${front ? "cursor-grab" : "cursor-pointer"}`}
                >
                  <SafeImage
                    src={front ? urlOf(im) : im.src}
                    alt={front ? im.alt : ""}
                    draggable={false}
                    className="h-full w-full select-none object-cover"
                  />
                </motion.div>
              </motion.div>
            );
          })}
        </div>
        <figcaption className="mt-5 text-center text-sm text-sand-200/80">
          {img.alt} — {index + 1} of {n}
        </figcaption>
      </figure>
      {n > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(-1);
            }}
            aria-label="Previous photo"
            className="absolute left-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sand-50 transition-colors hover:bg-white/25 sm:left-6"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(1);
            }}
            aria-label="Next photo"
            className="absolute right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sand-50 transition-colors hover:bg-white/25 sm:right-6"
          >
            ›
          </button>
        </>
      )}
    </motion.div>
  );
}
