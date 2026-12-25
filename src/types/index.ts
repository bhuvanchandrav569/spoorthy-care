export const FLOORS = ["Ground", "1", "2"] as const;
export const STOCK_UNITS = ["tablet", "capsule", "ml", "other"] as const;
export const MEDICATION_FORMS = ["tablet", "capsule", "liquid", "other"] as const;
export const GENDERS = ["male", "female"] as const;
export const PILL_LOOKS = ["round-white", "oval-white", "round-peach", "oval-peach", "capsule-blue"] as const;
export const DOSE_OUTCOMES = ["administered", "skipped", "refused"] as const;

export type Gender = (typeof GENDERS)[number];
/** Decorative only. Never use appearance to identify a medicine. */
export type PillLook = (typeof PILL_LOOKS)[number];
export type Floor = (typeof FLOORS)[number];
export type StockUnit = (typeof STOCK_UNITS)[number];
export type MedicationForm = (typeof MEDICATION_FORMS)[number];
export type DoseOutcome = (typeof DOSE_OUTCOMES)[number];
export type SkipOutcome = Exclude<DoseOutcome, "administered">;
export type ResidentStatus = "active" | "discharged";

/** "YYYY-MM-DD" in the facility time zone. */
export type LocalDate = string;
/** "HH:mm" 24-hour clock in the facility time zone. */
export type ClockTime = string;
/** ISO 8601 instant, e.g. "2026-10-14T02:30:00.000Z". */
export type IsoTimestamp = string;

export interface Resident {
  id: string;
  name: string;
  age: number;
  gender: Gender;
  /** Fictional demo information. */
  medicalCondition: string;
  floor: Floor;
  roomNumber: string;
  avatarUrl?: string;
  status: ResidentStatus;
  createdAt: IsoTimestamp;
  dischargedAt?: IsoTimestamp;
}

export interface Medication {
  id: string;
  name: string;
  strength: string;
  form: MedicationForm;
  /** Decorative pill illustration only. */
  pillLook?: PillLook;
  /** Optional http(s) link to a photo of the packaging, for demonstration. */
  packagingImageUrl?: string;
  instructions?: string;
}

export interface Prescription {
  id: string;
  residentId: string;
  medicationId: string;
  doseQuantity: number;
  doseUnit: StockUnit;
  scheduledTimes: ClockTime[];
  instructions?: string;
  startDate: LocalDate;
  endDate?: LocalDate;
  active: boolean;
}

export interface Inventory {
  id: string;
  medicationId: string;
  /** Quantity received when the stock record was opened. */
  initialQuantity: number;
  /** Pockets per strip, used only to draw strips. */
  packSize: number;
  quantityAvailable: number;
  lowStockThreshold: number;
  unit: StockUnit;
  updatedAt: IsoTimestamp;
}

export interface DoseLog {
  id: string;
  /** Derived by the service: prescriptionId|localDate|HH:mm. Unique per log. */
  scheduledDoseOccurrenceId: string;
  prescriptionId: string;
  residentId: string;
  medicationId: string;
  outcome: DoseOutcome;
  localDate: LocalDate;
  scheduledTime: ClockTime;
  /** The scheduled slot as an absolute instant. */
  scheduledAt: IsoTimestamp;
  /** When the nurse actually recorded the event. */
  actualTimestamp: IsoTimestamp;
  quantityRecorded: number;
  unit: StockUnit;
  /** Authenticated staff ID of whoever recorded the event. */
  staffId: string;
  /** Their name at the time, so the record stays readable if the directory changes. */
  staffName?: string;
  reason?: string;
}

export interface StockAdjustment {
  id: string;
  inventoryId: string;
  quantityChange: number;
  quantityAfter: number;
  reason: string;
  staffId: string;
  staffName?: string;
  timestamp: IsoTimestamp;
}

export interface MedicationDatabase {
  schemaVersion: 2;
  residents: Resident[];
  medications: Medication[];
  prescriptions: Prescription[];
  inventory: Inventory[];
  doseLogs: DoseLog[];
  stockAdjustments: StockAdjustment[];
}

/** Identifies one scheduled dose. The service derives the occurrence ID from it. */
export interface DoseSlotInput {
  prescriptionId: string;
  localDate: LocalDate;
  scheduledTime: ClockTime;
  staffId: string;
  staffName?: string;
}

export type AdministerDoseInput = DoseSlotInput;

export interface SkipDoseInput extends DoseSlotInput {
  outcome: SkipOutcome;
  reason: string;
}

/** One atomic edit of a prescription, its medicine record and (optionally) its stock count. */
export interface UpdatePrescriptionInput {
  prescriptionId: string;
  name: string;
  strength: string;
  doseQuantity: number;
  /** Empty string removes the image. */
  packagingImageUrl: string;
  /** New stock count. Recorded as a stock adjustment, never as an overwrite. */
  remainingQuantity?: number;
  stockReason?: string;
  staffId?: string;
  staffName?: string;
}

export interface InventoryAdjustmentInput {
  inventoryId: string;
  quantityChange: number;
  reason: string;
  staffId: string;
  staffName?: string;
}

export interface NewResidentInput {
  name: string;
  age: number;
  gender: Gender;
  medicalCondition: string;
  floor: Floor;
  roomNumber: string;
}

export interface NewPrescriptionInput {
  residentId: string;
  medicationId: string;
  doseQuantity: number;
  doseUnit: StockUnit;
  scheduledTimes: ClockTime[];
  instructions?: string;
  startDate: LocalDate;
  endDate?: LocalDate;
}

/*
Mentor Defense Sheet
1. Responsibility: the shared vocabulary of the app. Every layer imports these types.
2. React concepts: none. Types are erased at build time; the const arrays (FLOORS etc.)
   exist at runtime so the validator and the types never disagree.
3. Explain it as: "Medication is the catalogue item, Prescription is the instruction for
   one resident, DoseLog is the event that actually happened. Keeping them separate means
   history never changes when a prescription does."
   Likely question: "Why scheduledTime AND scheduledAt?" Nurses think in clock times;
   reports and sorting need absolute instants. We store both, derived once, in the service.
*/
