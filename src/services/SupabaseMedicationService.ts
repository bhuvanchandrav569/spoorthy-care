import type { PostgrestError, RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { SCHEMA_VERSION } from "../config/facility";
import { getSupabaseClient } from "../lib/supabase";
import { facilityDate, isClockTime, isIsoDate } from "../lib/time";
import { imageUrlProblem } from "../lib/validation";
import type {
  AdministerDoseInput,
  DoseLog,
  DoseOutcome,
  Floor,
  Gender,
  Inventory,
  InventoryAdjustmentInput,
  Medication,
  MedicationDatabase,
  MedicationForm,
  NewPrescriptionInput,
  NewResidentInput,
  PillLook,
  Prescription,
  Resident,
  ResidentStatus,
  SkipDoseInput,
  StockAdjustment,
  StockUnit,
  UpdatePrescriptionInput
} from "../types";
import { FLOORS, GENDERS } from "../types";
import type { IMedicationService } from "./IMedicationService";

/* ---------- Database row shapes (snake_case columns from PostgreSQL) ---------- */

interface ResidentRow {
  id: string;
  name: string;
  age: number;
  gender: Gender;
  medical_condition: string;
  floor: Floor;
  room_number: string;
  avatar_url: string | null;
  status: ResidentStatus;
  created_at: string;
  discharged_at: string | null;
}

interface MedicationRow {
  id: string;
  name: string;
  strength: string;
  form: MedicationForm;
  pill_look: PillLook | null;
  packaging_image_url: string | null;
  instructions: string | null;
}

interface PrescriptionRow {
  id: string;
  resident_id: string;
  medication_id: string;
  dose_quantity: number | string;
  dose_unit: StockUnit;
  scheduled_times: string[];
  instructions: string | null;
  start_date: string;
  end_date: string | null;
  active: boolean;
}

interface InventoryRow {
  id: string;
  medication_id: string;
  initial_quantity: number | string;
  pack_size: number;
  blister_pack_remaining: number | string;
  low_stock_threshold: number | string;
  unit: StockUnit;
  updated_at: string;
}

interface DoseLogRow {
  id: string;
  occurrence_id: string;
  prescription_id: string;
  resident_id: string;
  medication_id: string;
  status: DoseOutcome;
  local_date: string;
  scheduled_time: string;
  scheduled_at: string;
  actual_timestamp: string;
  quantity_recorded: number | string;
  unit: StockUnit;
  staff_id: string;
  staff_name: string | null;
  reason: string | null;
}

interface StockAdjustmentRow {
  id: string;
  inventory_id: string;
  quantity_change: number | string;
  quantity_after: number | string;
  reason: string;
  staff_id: string;
  staff_name: string | null;
  timestamp: string;
}

const REALTIME_TABLES = [
  "residents",
  "medications",
  "prescriptions",
  "inventory",
  "dose_logs",
  "stock_adjustments"
] as const;

/* ---------- Pure row -> domain mappers ---------- */

function mapResident(row: ResidentRow): Resident {
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    gender: row.gender,
    medicalCondition: row.medical_condition,
    floor: row.floor,
    roomNumber: row.room_number,
    ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    status: row.status,
    createdAt: row.created_at,
    ...(row.discharged_at ? { dischargedAt: row.discharged_at } : {})
  };
}

function mapMedication(row: MedicationRow): Medication {
  return {
    id: row.id,
    name: row.name,
    strength: row.strength,
    form: row.form,
    ...(row.pill_look ? { pillLook: row.pill_look } : {}),
    ...(row.packaging_image_url ? { packagingImageUrl: row.packaging_image_url } : {}),
    ...(row.instructions ? { instructions: row.instructions } : {})
  };
}

function mapPrescription(row: PrescriptionRow): Prescription {
  return {
    id: row.id,
    residentId: row.resident_id,
    medicationId: row.medication_id,
    doseQuantity: Number(row.dose_quantity),
    doseUnit: row.dose_unit,
    scheduledTimes: [...row.scheduled_times],
    ...(row.instructions ? { instructions: row.instructions } : {}),
    startDate: row.start_date,
    ...(row.end_date ? { endDate: row.end_date } : {}),
    active: row.active
  };
}

function mapInventory(row: InventoryRow): Inventory {
  return {
    id: row.id,
    medicationId: row.medication_id,
    initialQuantity: Number(row.initial_quantity),
    packSize: Number(row.pack_size),
    quantityAvailable: Number(row.blister_pack_remaining),
    lowStockThreshold: Number(row.low_stock_threshold),
    unit: row.unit,
    updatedAt: row.updated_at
  };
}

function mapDoseLog(row: DoseLogRow): DoseLog {
  return {
    id: row.id,
    scheduledDoseOccurrenceId: row.occurrence_id,
    prescriptionId: row.prescription_id,
    residentId: row.resident_id,
    medicationId: row.medication_id,
    outcome: row.status,
    localDate: row.local_date,
    scheduledTime: row.scheduled_time,
    scheduledAt: row.scheduled_at,
    actualTimestamp: row.actual_timestamp,
    quantityRecorded: Number(row.quantity_recorded),
    unit: row.unit,
    staffId: row.staff_id,
    ...(row.staff_name ? { staffName: row.staff_name } : {}),
    ...(row.reason ? { reason: row.reason } : {})
  };
}

function mapStockAdjustment(row: StockAdjustmentRow): StockAdjustment {
  return {
    id: row.id,
    inventoryId: row.inventory_id,
    quantityChange: Number(row.quantity_change),
    quantityAfter: Number(row.quantity_after),
    reason: row.reason,
    staffId: row.staff_id,
    ...(row.staff_name ? { staffName: row.staff_name } : {}),
    timestamp: row.timestamp
  };
}

function toError(error: PostgrestError | null, fallback: string): Error {
  return new Error(error?.message ? error.message : fallback);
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

export class SupabaseMedicationService implements IMedicationService {
  private readonly client: SupabaseClient;
  private readonly listeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;

  constructor(client: SupabaseClient = getSupabaseClient()) {
    this.client = client;
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  private ensureRealtimeChannel(): void {
    if (this.channel !== null) return;

    const channel = this.client.channel("spoorthy-care-realtime");
    for (const table of REALTIME_TABLES) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          this.notify();
        }
      );
    }
    channel.subscribe();
    this.channel = channel;
  }

  private teardownRealtimeChannel(): void {
    if (this.channel === null) return;
    const activeChannel = this.channel;
    this.channel = null;
    void this.client.removeChannel(activeChannel);
  }

  /** Cleanly stops the shared Realtime subscription (useful on unmount or tests). */
  dispose(): void {
    this.listeners.clear();
    this.teardownRealtimeChannel();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.ensureRealtimeChannel();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.teardownRealtimeChannel();
      }
    };
  }

  async getSnapshot(): Promise<MedicationDatabase> {
    const [residentsRes, medicationsRes, prescriptionsRes, inventoryRes, doseLogsRes, adjustmentsRes] =
      await Promise.all([
        this.client.from("residents").select("*").order("room_number", { ascending: true }),
        this.client.from("medications").select("*").order("name", { ascending: true }),
        this.client.from("prescriptions").select("*").order("id", { ascending: true }),
        this.client.from("inventory").select("*").order("id", { ascending: true }),
        this.client.from("dose_logs").select("*").order("scheduled_at", { ascending: true }),
        this.client.from("stock_adjustments").select("*").order("timestamp", { ascending: true })
      ]);

    if (residentsRes.error) throw toError(residentsRes.error, "Unable to load residents.");
    if (medicationsRes.error) throw toError(medicationsRes.error, "Unable to load medications.");
    if (prescriptionsRes.error) throw toError(prescriptionsRes.error, "Unable to load prescriptions.");
    if (inventoryRes.error) throw toError(inventoryRes.error, "Unable to load inventory.");
    if (doseLogsRes.error) throw toError(doseLogsRes.error, "Unable to load dose logs.");
    if (adjustmentsRes.error) throw toError(adjustmentsRes.error, "Unable to load stock adjustments.");

    return {
      schemaVersion: SCHEMA_VERSION,
      residents: (residentsRes.data as ResidentRow[]).map(mapResident),
      medications: (medicationsRes.data as MedicationRow[]).map(mapMedication),
      prescriptions: (prescriptionsRes.data as PrescriptionRow[]).map(mapPrescription),
      inventory: (inventoryRes.data as InventoryRow[]).map(mapInventory),
      doseLogs: (doseLogsRes.data as DoseLogRow[]).map(mapDoseLog),
      stockAdjustments: (adjustmentsRes.data as StockAdjustmentRow[]).map(mapStockAdjustment)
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

    const { data, error } = await this.client
      .from("residents")
      .insert({
        name: fields.name,
        age: fields.age,
        gender: fields.gender,
        medical_condition: fields.medicalCondition,
        floor: fields.floor,
        room_number: fields.roomNumber,
        status: "active"
      })
      .select("*")
      .single();

    if (error || !data) throw toError(error, "Unable to add resident.");
    this.notify();
    return mapResident(data as ResidentRow);
  }

  async updateResident(residentId: string, changes: Partial<NewResidentInput>): Promise<Resident> {
    const existingRes = await this.client
      .from("residents")
      .select("*")
      .eq("id", residentId)
      .eq("status", "active")
      .maybeSingle();

    if (existingRes.error) throw toError(existingRes.error, "Unable to load resident.");
    if (!existingRes.data) throw new Error("Active resident not found.");

    const existing = existingRes.data as ResidentRow;
    const merged: NewResidentInput = {
      name: (changes.name ?? existing.name).trim(),
      age: changes.age ?? existing.age,
      gender: changes.gender ?? existing.gender,
      medicalCondition: (changes.medicalCondition ?? existing.medical_condition).trim(),
      floor: changes.floor ?? existing.floor,
      roomNumber: (changes.roomNumber ?? existing.room_number).trim()
    };
    checkResidentFields(merged);

    const { data, error } = await this.client
      .from("residents")
      .update({
        name: merged.name,
        age: merged.age,
        gender: merged.gender,
        medical_condition: merged.medicalCondition,
        floor: merged.floor,
        room_number: merged.roomNumber
      })
      .eq("id", residentId)
      .eq("status", "active")
      .select("*")
      .single();

    if (error || !data) throw toError(error, "Unable to update resident.");
    this.notify();
    return mapResident(data as ResidentRow);
  }

  async dischargeResident(residentId: string): Promise<Resident> {
    const { data, error } = await this.client.rpc("discharge_resident", {
      p_resident_id: residentId
    });

    if (error || !data) throw toError(error, "Unable to discharge resident.");
    this.notify();
    return mapResident(data as ResidentRow);
  }

  async addPrescription(input: NewPrescriptionInput): Promise<Prescription> {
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

    const { data: invData, error: invError } = await this.client
      .from("inventory")
      .select("unit")
      .eq("medication_id", input.medicationId)
      .maybeSingle();

    if (invError) throw toError(invError, "Unable to verify medication stock unit.");
    if (!invData || (invData as { unit: StockUnit }).unit !== input.doseUnit) {
      throw new Error("Dose unit must match the stock unit of this medication.");
    }

    const { data, error } = await this.client
      .from("prescriptions")
      .insert({
        resident_id: input.residentId,
        medication_id: input.medicationId,
        dose_quantity: input.doseQuantity,
        dose_unit: input.doseUnit,
        scheduled_times: times,
        instructions: input.instructions?.trim() || null,
        start_date: input.startDate,
        end_date: input.endDate ?? null,
        active: true
      })
      .select("*")
      .single();

    if (error || !data) throw toError(error, "Unable to add prescription.");
    this.notify();
    return mapPrescription(data as PrescriptionRow);
  }

  async discontinuePrescription(prescriptionId: string): Promise<Prescription> {
    const { data, error } = await this.client
      .from("prescriptions")
      .update({ active: false })
      .eq("id", prescriptionId)
      .eq("active", true)
      .select("*")
      .single();

    if (error || !data) throw toError(error, "Active prescription not found.");
    this.notify();
    return mapPrescription(data as PrescriptionRow);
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

    const { data, error } = await this.client.rpc("update_prescription_bundle", {
      p_prescription_id: input.prescriptionId,
      p_name: name,
      p_strength: strength,
      p_dose_quantity: input.doseQuantity,
      p_packaging_image_url: imageUrl,
      p_remaining_quantity: input.remainingQuantity ?? null,
      p_stock_reason: input.stockReason?.trim() || null
    });

    if (error || !data) throw toError(error, "Unable to update prescription.");
    this.notify();
    return mapPrescription(data as PrescriptionRow);
  }

  async adjustInventory(input: InventoryAdjustmentInput): Promise<Inventory> {
    const reason = input.reason.trim();
    if (!reason || !Number.isFinite(input.quantityChange) || input.quantityChange === 0) {
      throw new Error("Enter a non-zero stock change and a reason.");
    }

    const { data, error } = await this.client.rpc("adjust_inventory", {
      p_inventory_id: input.inventoryId,
      p_quantity_change: input.quantityChange,
      p_reason: reason
    });

    if (error || !data) throw toError(error, "Unable to adjust inventory.");
    this.notify();
    return mapInventory(data as InventoryRow);
  }

  async administerDose(input: AdministerDoseInput): Promise<DoseLog> {
    return this.recordDose(input, "administered", null);
  }

  async skipDose(input: SkipDoseInput): Promise<DoseLog> {
    const reason = input.reason.trim();
    if (!reason) {
      throw new Error("A reason is required for a skipped or refused dose.");
    }
    return this.recordDose(input, input.outcome, reason);
  }

  private async recordDose(
    input: AdministerDoseInput,
    status: DoseOutcome,
    reason: string | null
  ): Promise<DoseLog> {
    if (!isIsoDate(input.localDate) || !isClockTime(input.scheduledTime)) {
      throw new Error("Dose date or time is invalid.");
    }
    if (input.localDate > facilityDate()) {
      throw new Error("A dose scheduled for a future date cannot be recorded.");
    }

    // Atomic PostgreSQL transaction: records dose_logs row and decrements inventory
    // only when status === "administered", preventing duplicates and negative stock.
    const { data, error } = await this.client.rpc("administer_dose", {
      p_prescription_id: input.prescriptionId,
      p_local_date: input.localDate,
      p_scheduled_time: input.scheduledTime,
      p_status: status,
      p_reason: reason
    });

    if (error || !data) throw toError(error, "Unable to record dose.");
    this.notify();
    return mapDoseLog(data as DoseLogRow);
  }
}

/*
Mentor Defense Sheet
1. Responsibility: drop-in Supabase/PostgreSQL implementation of IMedicationService.
   No UI component changes are required because components only depend on the interface.
2. Atomicity: dose logging calls `supabase.rpc("administer_dose", ...)` so checking for
   duplicates, checking stock, decrementing `blister_pack_remaining`, inserting `dose_logs`,
   and firing the immutable `audit_logs` trigger all happen in ONE database transaction.
3. Live sync: `subscribe()` opens one shared Supabase Realtime channel watching all six
   clinical tables and cleans it up automatically when the last listener unsubscribes.
4. Explain it as: "Same contract as LocalStorage, but the database—not the browser—now
   enforces stock safety, duplicate prevention, role permissions, and audit history."
*/
