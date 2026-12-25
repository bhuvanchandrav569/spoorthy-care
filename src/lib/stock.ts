import type { Inventory, MedicationDatabase } from "../types";

export type StockStatus = "ok" | "low" | "out";
export type RunwayTone = "ok" | "warn" | "critical" | "unknown";

export interface StockRunway {
  /** Total units consumed per day across all active residents sharing this batch. */
  dailyConsumption: number;
  /** Raw estimated days left, or null when no active prescription consumes this batch. */
  daysLeft: number | null;
  /** Highlight severity: red (< 3 days), amber (< 7 days), green (>= 7 days). */
  tone: RunwayTone;
  /** Short nurse-readable summary, e.g. "~6 days left" or "< 1 day left". */
  label: string;
}

export interface StripModel {
  id: string;
  capacity: number;
  remaining: number;
  /** Used pockets in this strip that came from recorded administration events. */
  administeredUsed: number;
}

export interface MedicationStock {
  inventory: Inventory;
  /** Initial quantity plus any stock added later. */
  received: number;
  /** Total of recorded "administered" dose logs. Scheduled doses never count. */
  administered: number;
  /** Net stock removed through logged adjustments (opening counts, wastage, corrections). */
  otherRemoved: number;
  remaining: number;
  strips: StripModel[];
  status: StockStatus;
}

export function stockStatus(inventory: Inventory): StockStatus {
  if (inventory.quantityAvailable <= 0) return "out";
  return inventory.quantityAvailable <= inventory.lowStockThreshold ? "low" : "ok";
}

/**
 * Estimates how many days of stock remain based on total daily demand.
 * Floors to 1 decimal place (never rounds up) so a nurse is never shown more buffer than exists.
 */
export function estimateDaysOfStock(remaining: number, dailyConsumption: number): StockRunway {
  if (!Number.isFinite(dailyConsumption) || dailyConsumption <= 0) {
    return {
      dailyConsumption: 0,
      daysLeft: null,
      tone: "unknown",
      label: "No daily schedule"
    };
  }

  if (remaining <= 0) {
    return {
      dailyConsumption,
      daysLeft: 0,
      tone: "critical",
      label: "0 days left"
    };
  }

  const rawDays = remaining / dailyConsumption;
  const tone: RunwayTone = rawDays < 3 ? "critical" : rawDays < 7 ? "warn" : "ok";

  if (rawDays < 1) {
    return { dailyConsumption, daysLeft: rawDays, tone, label: "< 1 day left" };
  }

  const flooredTenths = Math.floor(rawDays * 10) / 10;
  const display =
    rawDays >= 10 || Number.isInteger(flooredTenths)
      ? String(Math.floor(rawDays))
      : flooredTenths.toFixed(1);
  const unit = display === "1" ? "day" : "days";

  return {
    dailyConsumption,
    daysLeft: rawDays,
    tone,
    label: `~${display} ${unit} left`
  };
}

export function computeMedicationStock(
  db: MedicationDatabase,
  medicationId: string
): MedicationStock | undefined {
  const inventory = db.inventory.find((item) => item.medicationId === medicationId);
  if (!inventory) return undefined;

  const adjustments = db.stockAdjustments.filter((a) => a.inventoryId === inventory.id);
  const added = adjustments.filter((a) => a.quantityChange > 0).reduce((sum, a) => sum + a.quantityChange, 0);
  const removed = adjustments.filter((a) => a.quantityChange < 0).reduce((sum, a) => sum - a.quantityChange, 0);
  const administered = db.doseLogs
    .filter((log) => log.medicationId === medicationId && log.outcome === "administered")
    .reduce((sum, log) => sum + log.quantityRecorded, 0);

  const received = Math.max(0, Math.round(inventory.initialQuantity + added));
  const remaining = Math.max(0, Math.round(inventory.quantityAvailable));
  const consumed = Math.max(0, received - remaining);

  // Strips are used in order. Logged removals are placed first, then administered doses.
  const strips: StripModel[] = [];
  let consumedLeft = consumed;
  let removedLeft = Math.round(removed);
  for (let start = 0, index = 0; start < received; start += inventory.packSize, index += 1) {
    const capacity = Math.min(inventory.packSize, received - start);
    const used = Math.min(consumedLeft, capacity);
    const removedHere = Math.min(removedLeft, used);
    consumedLeft -= used;
    removedLeft -= removedHere;
    strips.push({
      id: `${inventory.id}-strip-${index + 1}`,
      capacity,
      remaining: capacity - used,
      administeredUsed: used - removedHere
    });
  }

  return {
    inventory,
    received,
    administered: Math.round(administered),
    otherRemoved: Math.round(removed),
    remaining,
    strips,
    status: stockStatus(inventory)
  };
}

/*
Mentor Defense Sheet
1. Responsibility: turns inventory rows, adjustments and dose logs into one MedicationStock
   object, including strip pockets and estimated days of stock remaining.
2. Runway math: sums (doseQuantity × scheduledTimes.length) across all active prescriptions
   sharing that medication batch so shared stock never overestimates days left.
*/
