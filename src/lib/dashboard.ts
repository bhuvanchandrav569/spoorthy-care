import type { Floor, Medication, MedicationDatabase, Prescription, Resident } from "../types";
import { FLOORS } from "../types";
import type { MedicationStock, StockRunway } from "./stock";
import { computeMedicationStock, estimateDaysOfStock, stockStatus } from "./stock";

export interface MedicationRecord {
  prescription: Prescription;
  medication: Medication;
  stock: MedicationStock;
  /** Active residents who draw on the same stock record. */
  sharedWith: number;
  /** Estimated days of stock remaining for the shared medication batch. */
  runway: StockRunway;
}

export interface ResidentView {
  resident: Resident;
  records: MedicationRecord[];
}

export interface LowStockAlert {
  medicationName: string;
  strength: string;
  remaining: number;
  threshold: number;
  out: boolean;
}

export interface DashboardSummary {
  residents: number;
  activeRecords: number;
  unitsInStock: number;
  lowStock: LowStockAlert[];
}

export interface Filters {
  query: string;
  condition: string;
  floor: Floor | "all";
  lowStockOnly: boolean;
}

export const DEFAULT_FILTERS: Filters = { query: "", condition: "all", floor: "all", lowStockOnly: false };

export function buildResidentViews(db: MedicationDatabase): ResidentView[] {
  const activeResidents = db.residents.filter((r) => r.status === "active");
  const activeIds = new Set(activeResidents.map((r) => r.id));
  const activeRx = db.prescriptions.filter((p) => p.active && activeIds.has(p.residentId));

  const users = new Map<string, Set<string>>();
  const dailyDemand = new Map<string, number>();
  for (const rx of activeRx) {
    const set = users.get(rx.medicationId) ?? new Set<string>();
    set.add(rx.residentId);
    users.set(rx.medicationId, set);

    const rxDaily = rx.doseQuantity * rx.scheduledTimes.length;
    dailyDemand.set(rx.medicationId, (dailyDemand.get(rx.medicationId) ?? 0) + rxDaily);
  }

  return activeResidents
    .map((resident): ResidentView => {
      const records: MedicationRecord[] = [];
      for (const prescription of activeRx.filter((p) => p.residentId === resident.id)) {
        const medication = db.medications.find((m) => m.id === prescription.medicationId);
        const stock = computeMedicationStock(db, prescription.medicationId);
        if (!medication || !stock) continue;
        const dailyConsumption = dailyDemand.get(prescription.medicationId) ?? 0;
        records.push({
          prescription,
          medication,
          stock,
          sharedWith: users.get(prescription.medicationId)?.size ?? 1,
          runway: estimateDaysOfStock(stock.remaining, dailyConsumption)
        });
      }
      return { resident, records };
    })
    .sort(
      (a, b) =>
        FLOORS.indexOf(a.resident.floor) - FLOORS.indexOf(b.resident.floor) ||
        a.resident.roomNumber.localeCompare(b.resident.roomNumber, undefined, { numeric: true })
    );
}

export function computeSummary(db: MedicationDatabase, views: ResidentView[]): DashboardSummary {
  const lowStock: LowStockAlert[] = [];
  let unitsInStock = 0;

  for (const inventory of db.inventory) {
    if (inventory.unit === "tablet" || inventory.unit === "capsule") {
      unitsInStock += inventory.quantityAvailable;
    }
    const status = stockStatus(inventory);
    const medication = db.medications.find((m) => m.id === inventory.medicationId);
    if (status !== "ok" && medication) {
      lowStock.push({
        medicationName: medication.name,
        strength: medication.strength,
        remaining: inventory.quantityAvailable,
        threshold: inventory.lowStockThreshold,
        out: status === "out"
      });
    }
  }

  return {
    residents: views.length,
    activeRecords: views.reduce((sum, v) => sum + v.records.length, 0),
    unitsInStock,
    lowStock
  };
}

export function filterViews(views: ResidentView[], filters: Filters): ResidentView[] {
  const query = filters.query.trim().toLowerCase();

  return views.filter(({ resident, records }) => {
    if (query) {
      const haystack = [
        resident.name,
        resident.roomNumber,
        `room ${resident.roomNumber}`,
        resident.medicalCondition,
        ...records.map((r) => r.medication.name)
      ].map((text) => text.toLowerCase());
      if (!haystack.some((text) => text.includes(query))) return false;
    }
    if (filters.condition !== "all" && resident.medicalCondition !== filters.condition) return false;
    if (filters.floor !== "all" && resident.floor !== filters.floor) return false;
    if (filters.lowStockOnly && !records.some((r) => r.stock.status !== "ok")) return false;
    return true;
  });
}

export function distinctConditions(views: ResidentView[]): string[] {
  return [...new Set(views.map((v) => v.resident.medicalCondition))].sort((a, b) => a.localeCompare(b));
}

/*
Mentor Defense Sheet
1. Responsibility: all dashboard calculations (resident views, summary numbers, search/filter)
   as pure functions over the service snapshot. Nothing is hardcoded.
2. React concepts: the page wraps these in useMemo so they only recompute when data or filters change.
3. Explain it as: "The summary cards, alerts and filters are derived from the same database the
   service writes. Change a stock record and every number updates; there is no second copy."
*/
