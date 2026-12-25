import { memo, useState } from "react";
import { imageUrlProblem } from "../lib/validation";

type AvatarSize = "sm" | "md" | "lg";

/** Soft background + dark text pairs. Contrast is kept high; the colour is chosen from the name. */
const PALETTE = [
  "bg-sky-100 text-sky-900",
  "bg-emerald-100 text-emerald-900",
  "bg-amber-100 text-amber-900",
  "bg-rose-100 text-rose-900",
  "bg-violet-100 text-violet-900",
  "bg-teal-100 text-teal-900"
] as const;

const SIZE: Record<AvatarSize, string> = {
  sm: "h-7 w-7 text-[11px]",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-xl"
};

function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return letters === "" ? "?" : letters;
}

function paletteFor(name: string): string {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 997;
  return PALETTE[hash % PALETTE.length];
}

function usablePhoto(url: string | undefined): url is string {
  if (url === undefined || url === "") return false;
  return url.startsWith("/") || imageUrlProblem(url) === null;
}

/**
 * Resident avatar. Uses a local or http(s) photo when one exists and loads; otherwise (no photo, or the
 * photo fails) it shows initials on a soft colour, never a broken image.
 */
export const ResidentAvatar = memo(function ResidentAvatar({
  name,
  avatarUrl,
  size = "md"
}: {
  name: string;
  avatarUrl?: string;
  size?: AvatarSize;
}) {
  const [failed, setFailed] = useState(false);
  const base = `inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-white ${SIZE[size]}`;

  if (usablePhoto(avatarUrl) && !failed) {
    return (
      <img
        src={avatarUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${base} object-cover`}
      />
    );
  }

  return (
    <span className={`${base} ${paletteFor(name)}`} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
});

/*
Mentor Defense Sheet
1. Responsibility: one avatar used by the table, the map and the drawer.
2. React concepts: React.memo (it only re-renders when name, photo or size change) and one piece of state
   (failed) set when an image cannot load.
3. Explain it as: "No real photos are used. Residents get initials on a colour derived from their name, so the
   same person always looks the same, and a missing or broken photo can never show a broken-image icon."
*/
