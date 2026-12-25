import type { ClockTime, DoseLog, Floor, IsoTimestamp, Resident, StockUnit } from "../types";
import { FLOORS } from "../types";
import type { ResidentView } from "./dashboard";
import { buildOccurrenceId, buildScheduledAt, facilityDate } from "./time";

/**
 * The configured dose window. A scheduled dose is "due" from earlyMinutes before its time until graceMinutes
 * after it. After that, if nothing is recorded, it is "overdue". Change these two numbers to change every
 * status in the application.
 */
export const DOSE_WINDOW = { earlyMinutes: 60, graceMinutes: 60 } as const;

export type SlotState = "upcoming" | "due" | "overdue" | "given" | "skipped" | "refused";
/** overdue = red, due = amber, recorded = green, none = neutral. */
export type RowStatus = "overdue" | "due" | "recorded" | "none";

export interface DoseSlot {
  /** Scheduled-dose occurrence ID, identical to the one the service derives. */
  key: string;
  prescriptionId: string;
  medicationName: string;
  strength: string;
  doseText: string;
  time: ClockTime;
  scheduledAt: IsoTimestamp;
  /** Minutes since the scheduled time. Negative means the dose is still in the future. */
  minutesFromScheduled: number;
  state: SlotState;
  /** The recorded event, if any. Skipped and refused doses keep their real outcome here. */
  log?: DoseLog;
}

export interface CommandRow {
  id: string;
  view: ResidentView;
  slots: DoseSlot[];
  dueCount: number;
  overdueCount: number;
  givenCount: number;
  skippedCount: number;
  refusedCount: number;
  status: RowStatus;
  /** Most urgent unrecorded dose today, or null when nothing is left. */
  next: DoseSlot | null;
  /** 0 = most urgent. Used for sorting. */
  urgency: number;
  searchText: string;
}

export interface CommandSummary {
  residents: number;
  dueDoses: number;
  overdueDoses: number;
}

const URGENCY: Record<RowStatus, number> = { overdue: 0, due: 1, none: 2, recorded: 3 };

function describeDose(quantity: number, unit: StockUnit): string {
  const noun = unit === "other" ? "unit" : unit;
  return `${quantity} ${noun}${quantity === 1 || unit === "ml" ? "" : "s"}`;
}

/** Decides one slot's state from the clock and the (possible) recorded event. */
export function classifySlot(minutesFromScheduled: number, log: DoseLog | undefined): SlotState {
  if (log) {
    if (log.outcome === "administered") return "given";
    return log.outcome === "refused" ? "refused" : "skipped";
  }
  if (minutesFromScheduled < -DOSE_WINDOW.earlyMinutes) return "upcoming";
  if (minutesFromScheduled <= DOSE_WINDOW.graceMinutes) return "due";
  return "overdue";
}

function statusOf(slots: readonly DoseSlot[]): RowStatus {
  const inWindow = slots.filter((slot) => slot.state !== "upcoming");
  if (inWindow.some((slot) => slot.state === "overdue")) return "overdue";
  if (inWindow.some((slot) => slot.state === "due")) return "due";
  return inWindow.length > 0 ? "recorded" : "none";
}

/**
 * Builds one row per resident from the existing resident views and dose logs. Only today's scheduled doses at
 * the facility are considered; a slot counts as accounted for only if a dose log exists for its occurrence ID.
 */
export function buildCommandRows(
  views: readonly ResidentView[],
  doseLogs: readonly DoseLog[],
  now: Date
): CommandRow[] {
  const today = facilityDate(now);
  const logsByOccurrence = new Map<string, DoseLog>();
  for (const log of doseLogs) logsByOccurrence.set(log.scheduledDoseOccurrenceId, log);

  return views.map((view): CommandRow => {
    const slots: DoseSlot[] = [];

    for (const record of view.records) {
      const { prescription, medication } = record;
      if (prescription.startDate > today) continue;
      if (prescription.endDate !== undefined && prescription.endDate < today) continue;

      for (const time of prescription.scheduledTimes) {
        const scheduledAt = buildScheduledAt(today, time);
        const minutes = Math.round((now.getTime() - Date.parse(scheduledAt)) / 60_000);
        const key = buildOccurrenceId(prescription.id, today, time);
        const log = logsByOccurrence.get(key);

        slots.push({
          key,
          prescriptionId: prescription.id,
          medicationName: medication.name,
          strength: medication.strength,
          doseText: describeDose(prescription.doseQuantity, prescription.doseUnit),
          time,
          scheduledAt,
          minutesFromScheduled: minutes,
          state: classifySlot(minutes, log),
          ...(log ? { log } : {})
        });
      }
    }

    slots.sort((a, b) => a.time.localeCompare(b.time) || a.medicationName.localeCompare(b.medicationName));

    const count = (state: SlotState): number => slots.filter((slot) => slot.state === state).length;
    const status = statusOf(slots);
    const next =
      slots.find((slot) => slot.state === "overdue" || slot.state === "due") ??
      slots.find((slot) => slot.state === "upcoming") ??
      null;
    const { resident } = view;

    return {
      id: resident.id,
      view,
      slots,
      dueCount: count("due"),
      overdueCount: count("overdue"),
      givenCount: count("given"),
      skippedCount: count("skipped"),
      refusedCount: count("refused"),
      status,
      next,
      urgency: URGENCY[status],
      searchText: `${resident.name} ${resident.roomNumber} room ${resident.roomNumber} ${resident.medicalCondition}`.toLowerCase()
    };
  });
}

export function summarizeRows(rows: readonly CommandRow[]): CommandSummary {
  return {
    residents: rows.length,
    dueDoses: rows.reduce((sum, row) => sum + row.dueCount, 0),
    overdueDoses: rows.reduce((sum, row) => sum + row.overdueCount, 0)
  };
}

/** Text such as "1 refused" so a refusal is never mistaken for a given dose. */
export function outcomeNote(row: CommandRow): string {
  const parts: string[] = [];
  if (row.refusedCount > 0) parts.push(`${row.refusedCount} refused`);
  if (row.skippedCount > 0) parts.push(`${row.skippedCount} skipped`);
  return parts.join(", ");
}

export interface CommandFilters {
  query: string;
  floor: Floor | "all";
  status: RowStatus | "all";
}

export function filterRows(rows: readonly CommandRow[], filters: CommandFilters): CommandRow[] {
  const query = filters.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.floor !== "all" && row.view.resident.floor !== filters.floor) return false;
    if (filters.status !== "all" && row.status !== filters.status) return false;
    return query === "" || row.searchText.includes(query);
  });
}

export type SortKey = "room" | "name" | "urgency";
export type SortDirection = "asc" | "desc";

function compareRooms(a: Resident, b: Resident): number {
  return (
    FLOORS.indexOf(a.floor) - FLOORS.indexOf(b.floor) ||
    a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
  );
}

export function sortRows(rows: readonly CommandRow[], key: SortKey, direction: SortDirection): CommandRow[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const ra = a.view.resident;
    const rb = b.view.resident;
    let result: number;
    if (key === "name") result = ra.name.localeCompare(rb.name);
    else if (key === "urgency") result = a.urgency - b.urgency || b.overdueCount - a.overdueCount || compareRooms(ra, rb);
    else result = compareRooms(ra, rb);
    return result * sign;
  });
}

function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Short human text for a slot: "Overdue by 1 h 25 min", "Due in 20 min", "Opens in 2 h". */
export function slotTiming(slot: DoseSlot): string {
  const m = slot.minutesFromScheduled;
  switch (slot.state) {
    case "overdue": return `Overdue by ${formatDuration(m)}`;
    case "due": return m === 0 ? "Due now" : m < 0 ? `Due in ${formatDuration(-m)}` : `Due ${formatDuration(m)} ago`;
    case "upcoming": return `Opens in ${formatDuration(-m - DOSE_WINDOW.earlyMinutes)}`;
    case "given": return "Given";
    case "refused": return "Refused";
    case "skipped": return "Skipped";
  }
}

/*
Mentor Defense Sheet
1. Responsibility: the single place that decides what "due", "overdue" and "recorded" mean. It reads the
   residents' active prescriptions, expands today's scheduled times into dose slots, and matches each slot to a
   dose log by its occurrence ID (prescription|date|time), exactly the ID the service uses to block duplicates.
2. Rules (DOSE_WINDOW): a slot is "upcoming" until 60 minutes before its time, "due" until 60 minutes after,
   then "overdue" if no log exists. A resident is red if any slot is overdue, amber if any is due, green if
   every slot whose window has opened is accounted for, and neutral if nothing has opened or there is no
   medication. Skipped and refused doses are accounted for but keep their own labels; they are never counted
   as given.
3. Explain it as: "The map, the table and the drawer all read these rows, so they cannot disagree. Recording a
   dose adds a log, the service notifies, the rows are rebuilt, and every colour updates."
*/
