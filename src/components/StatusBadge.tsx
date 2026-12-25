import type { RowStatus, SlotState } from "../lib/commandCenter";

type IconKind = "overdue" | "due" | "recorded" | "none" | "refused";

/** Tiny inline icons so status never depends on colour alone. */
function StatusIcon({ kind }: { kind: IconKind }) {
  const common = { viewBox: "0 0 16 16", className: "h-3.5 w-3.5 shrink-0", "aria-hidden": true } as const;
  switch (kind) {
    case "overdue":
      return (
        <svg {...common}>
          <path d="M8 1.8 15 14H1z" fill="currentColor" />
          <path d="M8 6v4" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="12" r="0.9" fill="white" />
        </svg>
      );
    case "due":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 4.5V8l2.4 1.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "recorded":
      return (
        <svg {...common}>
          <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "refused":
      return (
        <svg {...common}>
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "none":
      return (
        <svg {...common}>
          <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
}

interface Meta {
  label: string;
  short: string;
  icon: IconKind;
  /** Badge: tinted background, dark text, ring. */
  badge: string;
  /** Room block on the map. */
  room: string;
}

// eslint-disable-next-line react-refresh/only-export-components
export const ROW_STATUS_META: Record<RowStatus, Meta> = {
  overdue: { label: "Overdue", short: "Overdue", icon: "overdue", badge: "bg-rose-50 text-rose-800 ring-rose-300", room: "border-rose-500 bg-rose-50" },
  due: { label: "Due", short: "Due", icon: "due", badge: "bg-amber-50 text-amber-900 ring-amber-300", room: "border-amber-500 bg-amber-50" },
  recorded: { label: "All recorded", short: "Recorded", icon: "recorded", badge: "bg-emerald-50 text-emerald-900 ring-emerald-300", room: "border-emerald-600 bg-emerald-50" },
  none: { label: "None due", short: "None due", icon: "none", badge: "bg-slate-100 text-slate-700 ring-slate-300", room: "border-slate-300 bg-white" }
};

const BASE = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1";

export function StatusBadge({ status, label }: { status: RowStatus; label?: string }) {
  const meta = ROW_STATUS_META[status];
  return (
    <span className={`${BASE} ${meta.badge}`}>
      <StatusIcon kind={meta.icon} />
      {label ?? meta.label}
    </span>
  );
}

const SLOT_META: Record<SlotState, { label: string; icon: IconKind; badge: string }> = {
  upcoming: { label: "Upcoming", icon: "none", badge: "bg-slate-100 text-slate-700 ring-slate-300" },
  due: { label: "Due", icon: "due", badge: "bg-amber-50 text-amber-900 ring-amber-300" },
  overdue: { label: "Overdue", icon: "overdue", badge: "bg-rose-50 text-rose-800 ring-rose-300" },
  given: { label: "Given", icon: "recorded", badge: "bg-emerald-50 text-emerald-900 ring-emerald-300" },
  refused: { label: "Refused", icon: "refused", badge: "bg-orange-50 text-orange-900 ring-orange-300" },
  skipped: { label: "Skipped", icon: "refused", badge: "bg-violet-50 text-violet-900 ring-violet-300" }
};

export function SlotBadge({ state }: { state: SlotState }) {
  const meta = SLOT_META[state];
  return (
    <span className={`${BASE} ${meta.badge}`}>
      <StatusIcon kind={meta.icon} />
      {meta.label}
    </span>
  );
}

export function StatusTag({ status }: { status: RowStatus }) {
  const meta = ROW_STATUS_META[status];
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-navy">
      <StatusIcon kind={meta.icon} />
      {meta.short}
    </span>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: the visual language for status. Every status has a text label AND an icon shape AND a
   colour, so it is readable by colour-blind users and in greyscale.
2. Explain it as: "Red, amber, green and grey are only reinforcement. Overdue is a triangle with the word
   Overdue, due is a clock, recorded is a tick, none is a dash. Refused and skipped doses have their own
   badges (a cross), so they can never look like a given dose."
*/
