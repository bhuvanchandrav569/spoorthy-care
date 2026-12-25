import { SCHEMA_VERSION } from "../config/facility";
import type { MedicationDatabase } from "../types";
import { DOSE_OUTCOMES, FLOORS, GENDERS, MEDICATION_FORMS, PILL_LOOKS, STOCK_UNITS } from "../types";
import { isClockTime, isIsoDate } from "./time";

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isOptionalText = (value: unknown): boolean => value === undefined || isText(value);
const isNum = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const oneOf = (allowed: readonly string[], value: unknown): boolean =>
  typeof value === "string" && allowed.includes(value);

function toRows(value: unknown): Row[] | null {
  if (!Array.isArray(value)) return null;
  const items: unknown[] = value;
  return items.every(isRow) ? (items as Row[]) : null;
}

/** Returns a message if the link is unusable, or null if it is empty or a valid http(s) URL. */
export function imageUrlProblem(raw: string): string | null {
  const value = raw.trim();
  if (value === "") return null;
  if (value.length > 2048) return "The image link is too long.";
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? null : "Use an http or https image link.";
  } catch {
    return "Enter a full image link starting with https://";
  }
}

/** Checks the SHAPE of data read from storage before it is trusted as a typed database. */
export function isDatabase(value: unknown): value is MedicationDatabase {
  if (!isRow(value) || value.schemaVersion !== SCHEMA_VERSION) return false;

  const residents = toRows(value.residents);
  const medications = toRows(value.medications);
  const prescriptions = toRows(value.prescriptions);
  const inventory = toRows(value.inventory);
  const doseLogs = toRows(value.doseLogs);
  const adjustments = toRows(value.stockAdjustments);

  if (!residents || !medications || !prescriptions || !inventory || !doseLogs || !adjustments) {
    return false;
  }

  return (
    residents.every(
      (r) =>
        isId(r.id) && isText(r.name) && isNum(r.age) && oneOf(GENDERS, r.gender) &&
        isText(r.medicalCondition) && oneOf(FLOORS, r.floor) &&
        isText(r.roomNumber) && isText(r.createdAt) &&
        oneOf(["active", "discharged"], r.status) && isOptionalText(r.dischargedAt)
    ) &&
    medications.every(
      (m) =>
        isId(m.id) && isText(m.name) && isText(m.strength) && oneOf(MEDICATION_FORMS, m.form) &&
        (m.pillLook === undefined || oneOf(PILL_LOOKS, m.pillLook)) &&
        isOptionalText(m.packagingImageUrl)
    ) &&
    prescriptions.every(
      (p) =>
        isId(p.id) && isId(p.residentId) && isId(p.medicationId) && isNum(p.doseQuantity) &&
        oneOf(STOCK_UNITS, p.doseUnit) && Array.isArray(p.scheduledTimes) &&
        p.scheduledTimes.every(isText) && isText(p.startDate) && isOptionalText(p.endDate) &&
        typeof p.active === "boolean"
    ) &&
    inventory.every(
      (i) =>
        isId(i.id) && isId(i.medicationId) && isNum(i.initialQuantity) && isNum(i.packSize) &&
        isNum(i.quantityAvailable) &&
        isNum(i.lowStockThreshold) && oneOf(STOCK_UNITS, i.unit) && isText(i.updatedAt)
    ) &&
    doseLogs.every(
      (d) =>
        isId(d.id) && isId(d.scheduledDoseOccurrenceId) && isId(d.prescriptionId) &&
        isId(d.residentId) && isId(d.medicationId) && oneOf(DOSE_OUTCOMES, d.outcome) &&
        isText(d.localDate) && isText(d.scheduledTime) && isText(d.scheduledAt) &&
        isText(d.actualTimestamp) && isNum(d.quantityRecorded) && oneOf(STOCK_UNITS, d.unit) &&
        isId(d.staffId) && isOptionalText(d.staffName) && isOptionalText(d.reason)
    ) &&
    adjustments.every(
      (a) =>
        isId(a.id) && isId(a.inventoryId) && isNum(a.quantityChange) && isNum(a.quantityAfter) &&
        isText(a.reason) && isId(a.staffId) && isOptionalText(a.staffName) && isText(a.timestamp)
    )
  );
}

function assertUnique(label: string, ids: string[]): void {
  if (new Set(ids).size !== ids.length) {
    throw new Error(`Database contains duplicate ${label} IDs.`);
  }
}

/** Checks RELATIONSHIPS and business rules. Run before every save and on every load. */
export function assertValidDatabase(db: MedicationDatabase): void {
  assertUnique("resident", db.residents.map((r) => r.id));
  assertUnique("medication", db.medications.map((m) => m.id));
  assertUnique("prescription", db.prescriptions.map((p) => p.id));
  assertUnique("inventory", db.inventory.map((i) => i.id));
  assertUnique("dose log", db.doseLogs.map((d) => d.id));
  assertUnique("dose occurrence", db.doseLogs.map((d) => d.scheduledDoseOccurrenceId));
  assertUnique("stock adjustment", db.stockAdjustments.map((a) => a.id));
  assertUnique("inventory medication", db.inventory.map((i) => i.medicationId));

  const residentIds = new Set(db.residents.map((r) => r.id));
  const medicationIds = new Set(db.medications.map((m) => m.id));
  const prescriptionIds = new Set(db.prescriptions.map((p) => p.id));
  const inventoryIds = new Set(db.inventory.map((i) => i.id));

  for (const p of db.prescriptions) {
    if (!residentIds.has(p.residentId) || !medicationIds.has(p.medicationId)) {
      throw new Error("A prescription references a missing record.");
    }
    if (p.doseQuantity <= 0) throw new Error("A prescription has an invalid dose quantity.");
    if (p.scheduledTimes.length === 0 || !p.scheduledTimes.every(isClockTime)) {
      throw new Error("A prescription has invalid scheduled times.");
    }
    if (!isIsoDate(p.startDate) || (p.endDate !== undefined && (!isIsoDate(p.endDate) || p.endDate < p.startDate))) {
      throw new Error("A prescription has invalid dates.");
    }
  }

  for (const i of db.inventory) {
    if (
      !medicationIds.has(i.medicationId) ||
      i.quantityAvailable < 0 ||
      i.lowStockThreshold < 0 ||
      i.initialQuantity < 0 ||
      !Number.isInteger(i.packSize) ||
      i.packSize < 1
    ) {
      throw new Error("Inventory data is invalid.");
    }

    // Stock accounting: remaining = initial + adjustments - administered doses.
    const adjusted = db.stockAdjustments
      .filter((a) => a.inventoryId === i.id)
      .reduce((sum, a) => sum + a.quantityChange, 0);
    const administered = db.doseLogs
      .filter((l) => l.medicationId === i.medicationId && l.outcome === "administered")
      .reduce((sum, l) => sum + l.quantityRecorded, 0);
    if (Math.abs(i.initialQuantity + adjusted - administered - i.quantityAvailable) > 1e-6) {
      throw new Error("Stock accounting does not match the dose and adjustment records.");
    }
  }

  for (const log of db.doseLogs) {
    if (
      !prescriptionIds.has(log.prescriptionId) ||
      !residentIds.has(log.residentId) ||
      !medicationIds.has(log.medicationId)
    ) {
      throw new Error("A dose log references a missing record.");
    }
  }

  for (const a of db.stockAdjustments) {
    if (!inventoryIds.has(a.inventoryId)) {
      throw new Error("A stock adjustment references missing inventory.");
    }
  }
}

/*
Mentor Defense Sheet
1. Responsibility: two gates. isDatabase checks that stored JSON has the right SHAPE;
   assertValidDatabase checks that records point at each other correctly.
2. React concepts: none. Keeping validation outside the service class keeps both files short.
3. Explain it as: "TypeScript only checks code at build time. Data from LocalStorage arrives at
   runtime, so we check it again. A corrupted save is rejected, never silently overwritten."
   Likely question: "Does this make LocalStorage secure?" No. It protects integrity, not
   confidentiality; anyone at the browser can edit the data.
*/
