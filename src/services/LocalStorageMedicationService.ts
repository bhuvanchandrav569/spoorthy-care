import { STORAGE_KEY } from "../config/facility";
import { seedData } from "../data/seedData";
import {
  buildOccurrenceId,
  buildScheduledAt,
  facilityDate,
  isClockTime,
  isIsoDate
} from "../lib/time";
import { assertValidDatabase, imageUrlProblem, isDatabase } from "../lib/validation";
import type {
  AdministerDoseInput,
  DoseLog,
  DoseOutcome,
  Inventory,
  InventoryAdjustmentInput,
  MedicationDatabase,
  NewPrescriptionInput,
  NewResidentInput,
  Prescription,
  Resident,
  SkipDoseInput,
  UpdatePrescriptionInput
} from "../types";
import { FLOORS, GENDERS } from "../types";
import type { IMedicationService } from "./IMedicationService";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function now(): string {
  return new Date().toISOString();
}

/** Works in insecure contexts too (crypto.randomUUID needs HTTPS; getRandomValues does not). */
function createId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${hex}`;
}

function readStored(storage: Storage): MedicationDatabase {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) {
    throw new Error("No saved data found. Browser storage may have been cleared.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Saved data is corrupted. It was left untouched for recovery.");
  }

  if (!isDatabase(parsed)) {
    throw new Error("Saved data has an unsupported schema or structure. It was not overwritten.");
  }
  assertValidDatabase(parsed);
  return parsed;
}

/** Seeds storage only when it is empty. Existing data is validated, never overwritten. */
export function initializeStorage(storage: Storage): void {
  if (storage.getItem(STORAGE_KEY) === null) {
    const initial = clone(seedData);
    assertValidDatabase(initial);
    storage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return;
  }
  readStored(storage);
}

function checkResidentFields(fields: NewResidentInput): void {
  if (
    fields.name.length === 0 ||
    fields.name.length > 80 ||
    fields.roomNumber.length === 0 ||
    fields.roomNumber.length > 10 ||
    !Number.isInteger(fields.age) ||
    fields.age < 1 ||
    fields.age > 120 ||
    !FLOORS.includes(fields.floor) ||
    !GENDERS.includes(fields.gender) ||
    fields.medicalCondition.length === 0 ||
    fields.medicalCondition.length > 120
  ) {
    throw new Error("Enter a valid name, age, floor and room number.");
  }
}

export class LocalStorageMedicationService implements IMedicationService {
  private readonly storage: Storage;
  private readonly listeners = new Set<() => void>();

  constructor(storage: Storage) {
    this.storage = storage;
    window.addEventListener("storage", this.handleStorageEvent);
  }

  private readonly handleStorageEvent = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) this.notify();
  };

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * The single write path. It reloads the latest saved data (so a second tab cannot be
   * overwritten with stale data), applies the change to a copy, validates the copy, saves it,
   * and only then notifies listeners. If anything throws, nothing is saved.
   */
  private commit<T>(mutate: (draft: MedicationDatabase) => T): T {
    const draft = readStored(this.storage);
    const result = mutate(draft);
    assertValidDatabase(draft);
    this.storage.setItem(STORAGE_KEY, JSON.stringify(draft));
    this.notify();
    return result;
  }

  async getSnapshot(): Promise<MedicationDatabase> {
    return readStored(this.storage);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async addResident(input: NewResidentInput): Promise<Resident> {
    const fields: NewResidentInput = {
      name: input.name.trim(),
      age: input.age,
      gender: input.gender,
      medicalCondition: input.medicalCondition.trim(),
      floor: input.floor,
      roomNumber: input.roomNumber.trim()
    };
    checkResidentFields(fields);

    return this.commit((draft) => {
      const resident: Resident = {
        ...fields,
        id: createId("res"),
        status: "active",
        createdAt: now()
      };
      draft.residents.push(resident);
      return clone(resident);
    });
  }

  async updateResident(residentId: string, changes: Partial<NewResidentInput>): Promise<Resident> {
    return this.commit((draft) => {
      const resident = draft.residents.find((item) => item.id === residentId);
      if (!resident || resident.status !== "active") {
        throw new Error("Active resident not found.");
      }

      const merged: NewResidentInput = {
        name: (changes.name ?? resident.name).trim(),
        age: changes.age ?? resident.age,
        gender: changes.gender ?? resident.gender,
        medicalCondition: (changes.medicalCondition ?? resident.medicalCondition).trim(),
        floor: changes.floor ?? resident.floor,
        roomNumber: (changes.roomNumber ?? resident.roomNumber).trim()
      };
      checkResidentFields(merged);

      resident.name = merged.name;
      resident.age = merged.age;
      resident.gender = merged.gender;
      resident.medicalCondition = merged.medicalCondition;
      resident.floor = merged.floor;
      resident.roomNumber = merged.roomNumber;
      return clone(resident);
    });
  }

  async dischargeResident(residentId: string): Promise<Resident> {
    return this.commit((draft) => {
      const resident = draft.residents.find((item) => item.id === residentId);
      if (!resident || resident.status !== "active") {
        throw new Error("Active resident not found.");
      }

      resident.status = "discharged";
      resident.dischargedAt = now();
      draft.prescriptions.forEach((prescription) => {
        if (prescription.residentId === residentId) prescription.active = false;
      });
      return clone(resident);
    });
  }

  async addPrescription(input: NewPrescriptionInput): Promise<Prescription> {
    return this.commit((draft) => {
      const resident = draft.residents.find((item) => item.id === input.residentId);
      const inventory = draft.inventory.find((item) => item.medicationId === input.medicationId);

      if (!resident || resident.status !== "active") {
        throw new Error("Choose an active resident.");
      }
      if (!draft.medications.some((item) => item.id === input.medicationId)) {
        throw new Error("Choose a valid medication.");
      }
      if (!inventory || inventory.unit !== input.doseUnit) {
        throw new Error("Dose unit must match the stock unit of this medication.");
      }
      if (!Number.isFinite(input.doseQuantity) || input.doseQuantity <= 0) {
        throw new Error("Dose quantity must be greater than zero.");
      }

      const times = [...new Set(input.scheduledTimes)].sort();
      if (times.length === 0 || !times.every(isClockTime)) {
        throw new Error("Enter at least one valid time (HH:mm).");
      }
      if (
        !isIsoDate(input.startDate) ||
        (input.endDate !== undefined && (!isIsoDate(input.endDate) || input.endDate < input.startDate))
      ) {
        throw new Error("Enter valid start and end dates.");
      }

      const prescription: Prescription = {
        ...input,
        id: createId("rx"),
        scheduledTimes: times,
        active: true
      };
      draft.prescriptions.push(prescription);
      return clone(prescription);
    });
  }

  async discontinuePrescription(prescriptionId: string): Promise<Prescription> {
    return this.commit((draft) => {
      const prescription = draft.prescriptions.find((item) => item.id === prescriptionId);
      if (!prescription || !prescription.active) {
        throw new Error("Active prescription not found.");
      }
      prescription.active = false;
      return clone(prescription);
    });
  }

  async updatePrescription(input: UpdatePrescriptionInput): Promise<Prescription> {
    const name = input.name.trim();
    const strength = input.strength.trim();
    const imageUrl = input.packagingImageUrl.trim();

    if (!name || name.length > 80 || !strength || strength.length > 40) {
      throw new Error("Enter a medicine name (up to 80 characters) and a strength (up to 40).");
    }
    if (!Number.isFinite(input.doseQuantity) || input.doseQuantity <= 0 || input.doseQuantity > 20) {
      throw new Error("Tablets per dose must be greater than zero.");
    }
    const imageProblem = imageUrlProblem(imageUrl);
    if (imageProblem) throw new Error(imageProblem);

    return this.commit((draft) => {
      const prescription = draft.prescriptions.find((item) => item.id === input.prescriptionId);
      if (!prescription || !prescription.active) throw new Error("Active prescription not found.");

      const medication = draft.medications.find((item) => item.id === prescription.medicationId);
      const inventory = draft.inventory.find((item) => item.medicationId === prescription.medicationId);
      if (!medication || !inventory) throw new Error("Medicine or stock record not found.");

      medication.name = name;
      medication.strength = strength;
      if (imageUrl) medication.packagingImageUrl = imageUrl;
      else delete medication.packagingImageUrl;
      prescription.doseQuantity = input.doseQuantity;

      const target = input.remainingQuantity;
      if (target !== undefined && target !== inventory.quantityAvailable) {
        const reason = (input.stockReason ?? "").trim();
        const staffId = (input.staffId ?? "").trim();
        const staffName = (input.staffName ?? "").trim();
        if (!Number.isInteger(target) || target < 0) {
          throw new Error("Remaining stock must be a whole number, zero or more.");
        }
        if (!reason || !staffId) {
          throw new Error("A reason and your staff ID are required to change the stock count.");
        }

        const timestamp = now();
        draft.stockAdjustments.push({
          id: createId("adj"),
          inventoryId: inventory.id,
          quantityChange: target - inventory.quantityAvailable,
          quantityAfter: target,
          reason,
          staffId,
          ...(staffName ? { staffName } : {}),
          timestamp
        });
        inventory.quantityAvailable = target;
        inventory.updatedAt = timestamp;
      }

      return clone(prescription);
    });
  }

  async adjustInventory(input: InventoryAdjustmentInput): Promise<Inventory> {
    const reason = input.reason.trim();
    const staffId = input.staffId.trim();
    const staffName = (input.staffName ?? "").trim();
    if (!reason || !staffId || !Number.isFinite(input.quantityChange) || input.quantityChange === 0) {
      throw new Error("Enter a stock change, a reason and your staff ID.");
    }

    return this.commit((draft) => {
      const inventory = draft.inventory.find((item) => item.id === input.inventoryId);
      if (!inventory) throw new Error("Inventory item not found.");

      const quantityAfter = inventory.quantityAvailable + input.quantityChange;
      if (quantityAfter < 0) throw new Error("Stock cannot become negative.");

      const timestamp = now();
      inventory.quantityAvailable = quantityAfter;
      inventory.updatedAt = timestamp;
      draft.stockAdjustments.push({
        id: createId("adj"),
        inventoryId: inventory.id,
        quantityChange: input.quantityChange,
        quantityAfter,
        reason,
        staffId,
        ...(staffName ? { staffName } : {}),
        timestamp
      });
      return clone(inventory);
    });
  }

  async administerDose(input: AdministerDoseInput): Promise<DoseLog> {
    return this.recordDose(input, "administered");
  }

  async skipDose(input: SkipDoseInput): Promise<DoseLog> {
    const reason = input.reason.trim();
    if (!reason) throw new Error("A reason is required for a skipped or refused dose.");
    return this.recordDose(input, input.outcome, reason);
  }

  private recordDose(input: AdministerDoseInput, outcome: DoseOutcome, reason?: string): DoseLog {
    const staffId = input.staffId.trim();
    const staffName = (input.staffName ?? "").trim();
    if (!staffId) throw new Error("Staff ID is required.");
    if (!isIsoDate(input.localDate) || !isClockTime(input.scheduledTime)) {
      throw new Error("Dose date or time is invalid.");
    }
    if (input.localDate > facilityDate()) {
      throw new Error("A dose scheduled for a future date cannot be recorded.");
    }

    return this.commit((draft) => {
      const prescription = draft.prescriptions.find((item) => item.id === input.prescriptionId);
      if (!prescription || !prescription.active) throw new Error("Active prescription not found.");

      const resident = draft.residents.find((item) => item.id === prescription.residentId);
      if (!resident || resident.status !== "active") throw new Error("Resident is not active.");

      if (
        input.localDate < prescription.startDate ||
        (prescription.endDate !== undefined && input.localDate > prescription.endDate)
      ) {
        throw new Error("This date is outside the prescription's date range.");
      }
      if (!prescription.scheduledTimes.includes(input.scheduledTime)) {
        throw new Error("This time is not on the prescription's schedule.");
      }

      const occurrenceId = buildOccurrenceId(prescription.id, input.localDate, input.scheduledTime);
      if (draft.doseLogs.some((log) => log.scheduledDoseOccurrenceId === occurrenceId)) {
        throw new Error("This scheduled dose has already been recorded.");
      }

      const inventory = draft.inventory.find((item) => item.medicationId === prescription.medicationId);
      if (!inventory || inventory.unit !== prescription.doseUnit) {
        throw new Error("Matching inventory or stock unit not found.");
      }

      const timestamp = now();
      if (outcome === "administered") {
        if (inventory.quantityAvailable < prescription.doseQuantity) {
          throw new Error("Insufficient stock. Dose was not recorded.");
        }
        inventory.quantityAvailable -= prescription.doseQuantity;
        inventory.updatedAt = timestamp;
      }

      const log: DoseLog = {
        id: createId("log"),
        scheduledDoseOccurrenceId: occurrenceId,
        prescriptionId: prescription.id,
        residentId: resident.id,
        medicationId: prescription.medicationId,
        outcome,
        localDate: input.localDate,
        scheduledTime: input.scheduledTime,
        scheduledAt: buildScheduledAt(input.localDate, input.scheduledTime),
        actualTimestamp: timestamp,
        quantityRecorded: outcome === "administered" ? prescription.doseQuantity : 0,
        unit: prescription.doseUnit,
        staffId,
        ...(staffName ? { staffName } : {}),
        ...(reason ? { reason } : {})
      };
      draft.doseLogs.push(log);
      return clone(log);
    });
  }
}

/*
Mentor Defense Sheet
1. Responsibility: implements IMedicationService on top of LocalStorage. All business rules
   (duplicate prevention, stock checks, soft discharge) live here, not in components.
2. React concepts: none inside the class. It exposes subscribe() so a React hook can use the
   external-store pattern (useSyncExternalStore or useEffect) in Phase 2.
3. Explain it as: "Every write goes through commit(): reload latest data, change a copy,
   validate the copy, save once, then notify. The stock deduction and the dose log are in the
   same commit, so you can never get one without the other. The occurrence ID is built by the
   service from prescription + date + time, so the UI cannot forge or reuse one."
   Likely questions:
   - "What if two tablets use it?" Same-browser tabs are handled (reload before write). Two
     different devices need a server; LocalStorage cannot do that.
   - "Who is staffId?" Free text for now. Real login arrives with the backend.
   - "Can early or late administration be recorded?" Yes; actualTimestamp vs scheduledAt keeps
     both. Late/missed-dose rules come in Phase 3.
*/
