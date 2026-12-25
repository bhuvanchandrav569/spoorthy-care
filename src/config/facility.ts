/** Facility-wide constants. Change these in one place if the home moves or the schema changes. */
export const FACILITY_TIME_ZONE = "Asia/Kolkata";

/**
 * Fixed UTC offset for FACILITY_TIME_ZONE. India has no daylight saving time,
 * so this never changes. If you ever deploy in a DST region, replace
 * buildScheduledAt() in lib/time.ts with a timezone library.
 */
export const FACILITY_UTC_OFFSET = "+05:30";

/** v3 = same schema as v2, new 42-resident demo roster. Older keys are never read or deleted. */
export const STORAGE_KEY = "spoorthy-care-db-v3";
export const SCHEMA_VERSION = 2;

/*
Mentor Defense Sheet
1. Responsibility: single home for configuration values; nothing here has logic.
2. React concepts: none, deliberately. Plain constants are importable anywhere.
3. Explain it as: "Time zone, storage key and schema version live in one file, so a
   change never requires hunting through the codebase."
*/
