import { Package } from "lucide-react";
import { useState } from "react";

/** Class strings in one place so sizing and shadow are easy to tweak. */
const STYLE = {
  image: "shrink-0 rounded-xl bg-white object-cover shadow-md ring-1 ring-slate-300/70",
  fallback:
    "flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-sage-50 text-center text-[10px] leading-tight text-slate-500 ring-1 ring-sage-200"
} as const;

/**
 * Shows a packaging photo from a link. Remote images often fail (blocked hot-linking, expired links),
 * so a failed load swaps to a neutral tile instead of a broken-image icon.
 * Render with key={url} so a new link gets a fresh attempt.
 */
export function PackagingImage({ url, alt, className = "h-16 w-16" }: { url: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className={`${STYLE.fallback} ${className}`} role="img" aria-label="Packaging image unavailable">
        <Package className="h-5 w-5 text-sage-600" aria-hidden="true" />
        <span>Image unavailable</span>
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${STYLE.image} ${className}`}
    />
  );
}

/*
Mentor Defense Sheet
1. Responsibility: displays an optional packaging photo safely, with a graceful fallback.
2. React concepts: one piece of state (failed) set by the image's onError event; the parent's key={url}
   resets it when the link changes.
3. Explain it as: "A photo is only decoration for the demo. If the link breaks the card still reads
   correctly, because the medicine name and strength are text."
*/
