import { useEffect, useRef } from "react";
import { motion } from "motion/react";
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
  const rootRef = useRef(null);
  const closeBtnRef = useRef(null);

  // Escape closes only the lightbox (not the modal behind it); Tab stays inside.
  useFocusTrap(rootRef, true, { onEscape: onClose, initialFocusRef: closeBtnRef });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowRight") onNavigate(1);
      if (e.key === "ArrowLeft") onNavigate(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNavigate]);

  if (!img) return null;

  return (
    <motion.div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-forest-950/95 p-4"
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
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2.5 text-sand-50 transition-colors hover:bg-white/20"
      >
        <X size={22} />
      </button>
      <motion.figure
        key={index}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.25, ease: "easeOut" }}
        onClick={(e) => e.stopPropagation()}
        className="max-h-full"
      >
        <SafeImage
          src={img.full ?? img.src.replace(/w=\d+/, "w=1600").replace(/h=\d+/, "h=1200")}
          alt={img.alt}
          className="max-h-[80vh] max-w-[90vw] rounded-xl object-contain"
        />
        <figcaption className="mt-3 text-center text-sm text-sand-200/80">
          {img.alt} — {index + 1} of {images.length}
        </figcaption>
      </motion.figure>
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(-1);
            }}
            aria-label="Previous photo"
            className="absolute left-4 rounded-full bg-white/10 px-4 py-3 text-sand-50 transition-colors hover:bg-white/20"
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
            className="absolute right-4 rounded-full bg-white/10 px-4 py-3 text-sand-50 transition-colors hover:bg-white/20"
          >
            ›
          </button>
        </>
      )}
    </motion.div>
  );
}

