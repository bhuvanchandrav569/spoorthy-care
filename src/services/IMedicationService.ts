import type {
  AdministerDoseInput,
  DoseLog,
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

/**
 * Every operation is async so a future HTTP/PostgreSQL implementation
 * can replace the LocalStorage one without changing any component signature.
 */
export interface IMedicationService {
  getSnapshot(): Promise<MedicationDatabase>;
  /** Called after any change, including changes made in another browser tab. */
  subscribe(listener: () => void): () => void;

  addResident(input: NewResidentInput): Promise<Resident>;
  updateResident(residentId: string, changes: Partial<NewResidentInput>): Promise<Resident>;
  /** Flags the resident discharged and deactivates their prescriptions. Never deletes anything. */
  dischargeResident(residentId: string): Promise<Resident>;

  addPrescription(input: NewPrescriptionInput): Promise<Prescription>;
  discontinuePrescription(prescriptionId: string): Promise<Prescription>;
  /** Edits dose, medicine details and (optionally) stock in ONE validated, all-or-nothing save. */
  updatePrescription(input: UpdatePrescriptionInput): Promise<Prescription>;

  adjustInventory(input: InventoryAdjustmentInput): Promise<Inventory>;

  administerDose(input: AdministerDoseInput): Promise<DoseLog>;
  skipDose(input: SkipDoseInput): Promise<DoseLog>;
}

/*
Mentor Defense Sheet
1. Responsibility: the only API the UI may use to read or change data.
2. React concepts: none directly. In Phase 2 a Context will hold one IMedicationService and
   a hook will call getSnapshot() whenever subscribe() fires.
3. Explain it as: "Components depend on this contract, not on LocalStorage. Swapping storage
   means writing one new class. Methods return Promises now, because a real server is
   asynchronous; doing that later would force edits in every component."
   Likely question: "Can PostgreSQL implement this?" Yes, through an API-backed class. The
   interface was designed for it, but authentication and error handling would still be added.
*/
