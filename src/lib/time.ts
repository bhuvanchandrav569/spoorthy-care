import { FACILITY_TIME_ZONE, FACILITY_UTC_OFFSET } from "../config/facility";
import type { ClockTime, IsoTimestamp, LocalDate } from "../types";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: FACILITY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

function facilityParts(instant: Date): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(instant)) {
    parts[part.type] = part.value;
  }
  return parts;
}

/** Today's date at the facility, NOT the UTC date. */
export function facilityDate(instant: Date = new Date()): LocalDate {
  const p = facilityParts(instant);
  return `${p.year}-${p.month}-${p.day}`;
}

export function facilityTime(instant: Date = new Date()): ClockTime {
  const p = facilityParts(instant);
  return `${p.hour}:${p.minute}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Converts a facility-local date and clock time into an absolute ISO instant. */
export function buildScheduledAt(date: LocalDate, time: ClockTime): IsoTimestamp {
  return new Date(`${date}T${time}:00${FACILITY_UTC_OFFSET}`).toISOString();
}

export function buildOccurrenceId(prescriptionId: string, date: LocalDate, time: ClockTime): string {
  return `${prescriptionId}|${date}|${time}`;
}

const displayFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: FACILITY_TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short"
});

/** Use this in the UI to show any stored ISO timestamp in facility time. */
export function formatForDisplay(iso: IsoTimestamp): string {
  return displayFormatter.format(new Date(iso));
}

/*
Mentor Defense Sheet
1. Responsibility: every date/time rule in one file. Stored values are ISO instants;
   "today" and "08:00" are always interpreted in the facility time zone.
2. React concepts: none. Pure functions are easy to test and reuse in any component.
3. Explain it as: "The browser's UTC date is wrong for 5.5 hours of every day in India.
   Using Intl with Asia/Kolkata avoids that bug, and no component calls new Date()
   directly for clinical decisions."
*/
