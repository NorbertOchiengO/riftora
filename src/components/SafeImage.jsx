import { useState } from "react";

/**
 * Drop-in replacement for <img> that swaps in an on-brand gradient block if the
 * image fails to load (dead URL, blocked host, offline), instead of showing the
 * browser's broken-image icon. Keeps the same layout classes and alt text.
 */
export function SafeImage({ alt = "", className = "", ...props }) {
  const [failedSrc, setFailedSrc] = useState(null);

  // No image at all (e.g. a new experience whose poster hasn't been uploaded
  // yet) or a dead link: show the branded placeholder.
  if (!props.src || (failedSrc !== null && failedSrc === props.src)) {
    return (
      <div
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        className={`${className} flex items-center justify-center bg-gradient-to-br from-forest-500 via-forest-700 to-clay-700`}
      >
        {!props.src && (
          <span aria-hidden="true" className="select-none text-xs font-bold tracking-[0.3em] text-sand-100/70">
            RIFTORA
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      alt={alt}
      className={className}
      onError={() => setFailedSrc(props.src)}
      {...props}
    />
  );
}
