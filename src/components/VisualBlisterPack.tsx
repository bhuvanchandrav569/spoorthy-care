import type { CSSProperties } from "react";
import type { PillLook } from "../types";

export interface VisualBlisterPackProps {
  /** Pockets on this strip. Clamped to 1-30 so the drawing never exceeds the pack. */
  totalCapacity: number;
  /** Tablets still in their pockets. Pockets with index >= remainingPills are drawn as used. */
  remainingPills: number;
  /** Of the used pockets, how many came from recorded administration events. */
  administeredPills?: number;
  look?: PillLook;
  label?: string;
}

/* ------------------------------------------------------------------------------------------
   THEME: every colour, shadow and size lives here. Tweak a string, the whole strip changes.
   Arbitrary values use "_" for spaces. Layers are drawn back to front in the JSX below.
------------------------------------------------------------------------------------------ */
const THEME = {
  /** Aluminium sheet: diagonal metallic gradient, rim ring, raised-edge shadows. */
  foil:
    "relative w-full max-w-[22rem] rounded-2xl bg-gradient-to-br from-slate-50 via-slate-300 to-slate-100 p-3 pb-2 ring-1 ring-slate-400/70 " +
    "shadow-[0_16px_24px_-12px_rgba(15,23,42,0.5),0_2px_4px_rgba(15,23,42,0.2),inset_0_1px_1px_rgba(255,255,255,0.95),inset_0_-2px_4px_rgba(71,85,105,0.3)]",
  /** Fine brushed-metal lines. Raise opacity for a rougher foil. */
  grain:
    "pointer-events-none absolute inset-0 rounded-2xl opacity-40 mix-blend-overlay " +
    "bg-[repeating-linear-gradient(112deg,rgba(255,255,255,0.6)_0px,rgba(255,255,255,0.6)_1px,rgba(71,85,105,0.3)_1px,rgba(71,85,105,0.3)_3px,transparent_3px,transparent_8px)]",
  /** Soft diagonal light reflection across the whole sheet. */
  sheen: "pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-tr from-transparent via-white/50 to-transparent",
  pocket: "relative aspect-[3/4]",
  /** Pressed ring around each cavity. */
  well: "absolute -inset-[4%] rounded-full bg-slate-400/25 shadow-[inset_0_2px_4px_rgba(15,23,42,0.35)]",
  /** Transparent plastic bubble over the pill. */
  dome:
    "pointer-events-none absolute inset-0 z-20 rounded-full ring-1 ring-slate-400/60 bg-gradient-to-b from-white/20 to-slate-600/20 " +
    "shadow-[inset_0_2px_3px_rgba(255,255,255,0.85),inset_0_-5px_9px_rgba(51,65,85,0.32),0_2px_3px_rgba(15,23,42,0.25)]",
  /** Bright specular glint on the bubble. */
  glint: "pointer-events-none absolute left-[14%] top-[8%] z-20 h-[24%] w-[40%] -rotate-[25deg] rounded-full bg-gradient-to-br from-white/90 to-white/0",
  /** Shared by every pill: lift (drop-shadow-md) plus inner lighting. */
  pill:
    "absolute z-10 rounded-full ring-1 ring-black/10 drop-shadow-md " +
    "shadow-[inset_-3px_-4px_6px_rgba(0,0,0,0.16),inset_2px_2px_3px_rgba(255,255,255,0.85)]",
  /** Specular highlight painted on the pill itself. */
  pillHighlight: "absolute left-[16%] top-[8%] h-[32%] w-[38%] rounded-full bg-gradient-to-br from-white/95 to-white/0",
  /** Scored line on tablets. */
  score: "absolute inset-x-[12%] top-1/2 h-px bg-slate-500/30",
  /** Used pocket: crushed, deeply indented foil. */
  used:
    "absolute inset-0 rounded-full bg-gradient-to-br from-slate-500/40 via-slate-300/60 to-slate-100/80 ring-1 ring-slate-500/50 " +
    "shadow-[inset_0_5px_9px_rgba(15,23,42,0.55),inset_0_-2px_3px_rgba(255,255,255,0.9)]",
  tear: "absolute inset-[16%] h-[68%] w-[68%] drop-shadow-sm",
  mark: "absolute inset-0 m-auto h-[34%] w-[34%]",
  caption: "mt-2 select-none text-center text-[9px] tracking-[0.18em] text-slate-500/80"
} as const;

const WHITE_BODY = "bg-[radial-gradient(circle_at_30%_26%,#ffffff_0%,#f4f0e6_52%,#cbc4b3_100%)]";
const PEACH_BODY = "bg-[radial-gradient(circle_at_30%_26%,#fff3e8_0%,#f7cfae_52%,#d99a6a_100%)]";
const CAPSULE_BODY = "bg-[linear-gradient(to_bottom,#6db3e8_0%,#2f6ea5_49%,#f6f3ea_51%,#d3cdbd_100%)]";

/** Decorative only. A pill's look must never be used to identify a medicine. */
const LOOKS: Record<PillLook, { box: string; body: string; scored: boolean }> = {
  "round-white": { box: "inset-x-[17%] inset-y-[24%]", body: WHITE_BODY, scored: true },
  "oval-white": { box: "inset-x-[27%] inset-y-[13%]", body: WHITE_BODY, scored: true },
  "round-peach": { box: "inset-x-[17%] inset-y-[24%]", body: PEACH_BODY, scored: true },
  "oval-peach": { box: "inset-x-[27%] inset-y-[13%]", body: PEACH_BODY, scored: true },
  "capsule-blue": { box: "inset-x-[31%] inset-y-[9%] rotate-[28deg]", body: CAPSULE_BODY, scored: false }
};

type PocketState = "remaining" | "administered" | "removed";

const MAX_CAPACITY = 30;
const MAX_COLUMNS = 5;

function noise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Deterministic jagged foil outline, so the same pocket always looks the same. */
function tornFoilPath(seed: number): string {
  const points = 13;
  const segments: string[] = [];
  for (let k = 0; k < points; k += 1) {
    const angle = (k / points) * Math.PI * 2;
    const jitter = 0.55 + 0.45 * noise(seed * 31 + k);
    segments.push(`${k === 0 ? "M" : "L"}${(Math.cos(angle) * 15 * jitter).toFixed(1)} ${(Math.sin(angle) * 19 * jitter).toFixed(1)}`);
  }
  return `${segments.join(" ")} Z`;
}

function RemainingPocket({ look, index }: { look: PillLook; index: number }) {
  const { box, body, scored } = LOOKS[look];
  const delay: CSSProperties = { animationDelay: `${index * 35}ms` };

  return (
    <div className={THEME.pocket}>
      <div className={THEME.well} />
      <div className={`pill-enter ${THEME.pill} ${box} ${body}`} style={delay}>
        {scored && <div className={THEME.score} />}
        <div className={THEME.pillHighlight} />
      </div>
      <div className={THEME.dome} />
      <div className={THEME.glint} />
    </div>
  );
}

function UsedPocket({ state, index }: { state: Exclude<PocketState, "remaining">; index: number }) {
  return (
    <div className={THEME.pocket}>
      <div className={THEME.used} />
      <svg viewBox="-20 -24 40 48" className={THEME.tear} aria-hidden="true">
        <path d={tornFoilPath(index + 1)} fill="#d3d9de" fillOpacity="0.85" stroke="#74808a" strokeOpacity="0.7" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M-9 -2 L-1 -9 L3 1 L11 -5" fill="none" stroke="#5d6a74" strokeOpacity="0.5" strokeWidth="0.8" strokeLinecap="round" />
      </svg>
      <svg viewBox="-10 -10 20 20" className={THEME.mark} aria-hidden="true">
        {state === "administered" ? (
          <path d="M-6 0 L-1.5 4.5 L6.5 -5" fill="none" stroke="#2f6b3a" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M-5 0 H5" fill="none" stroke="#475560" strokeOpacity="0.75" strokeWidth="2.4" strokeLinecap="round" />
        )}
      </svg>
    </div>
  );
}

export function VisualBlisterPack({
  totalCapacity,
  remainingPills,
  administeredPills = 0,
  look = "round-white",
  label = "Tablet strip"
}: VisualBlisterPackProps) {
  const capacity = Math.min(MAX_CAPACITY, Math.max(1, Math.floor(totalCapacity)));
  const remaining = Math.min(capacity, Math.max(0, Math.floor(remainingPills)));
  const used = capacity - remaining;
  const administered = Math.min(used, Math.max(0, Math.floor(administeredPills)));
  const removed = used - administered;
  const columns = Math.min(MAX_COLUMNS, capacity);

  const states: PocketState[] = Array.from({ length: capacity }, (_, index) => {
    if (index < remaining) return "remaining";
    return index - remaining < administered ? "administered" : "removed";
  });

  const description = `${label}: ${remaining} of ${capacity} remaining, ${administered} recorded as administered, ${removed} removed by stock adjustment.`;

  return (
    <div role="img" aria-label={description} className={THEME.foil}>
      <div className={THEME.grain} />
      <div className={THEME.sheen} />

      <div className="relative grid gap-x-2 gap-y-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {states.map((state, index) =>
          state === "remaining" ? (
            <RemainingPocket key={index} look={look} index={index} />
          ) : (
            <UsedPocket key={index} state={state} index={index} />
          )
        )}
      </div>

      <p className={`relative ${THEME.caption}`}>DEMO ILLUSTRATION - VERIFY BY NAME AND STRENGTH</p>
    </div>
  );
}

/*
Mentor Defense Sheet: how the 3D rendering works, with no heavy libraries
1. The strip is ordinary HTML, styled only with Tailwind utilities, stacked back to front: foil sheet
   (metallic bg-gradient-to-br, ring, layered box-shadows), brushed grain, sheen, then per pocket a pressed
   well, the pill, a transparent dome and a glint. Depth is faked with light physics: a bright inset shadow
   on the top-left edge, a dark one on the bottom-right, and drop-shadow-md under raised objects.
2. Pill volume = a radial gradient whose bright centre sits at the top-left (a light source), plus an inner
   shadow on the opposite side and a white specular gradient. A used pocket reverses the shadows (dark inset
   shadow on top) so it reads as pressed in, with a deterministic torn-foil outline and a tick or dash.
3. It is driven by three numbers (capacity, remaining, administered), clamped so it can never draw more
   pockets than the pack. All design values sit in THEME, so a mentor's "make the foil warmer" is one edit.
   Pill look is decorative: the medicine name and strength on the card are what identify it.
*/
