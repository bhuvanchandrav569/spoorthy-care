import type { AuditAction, AuditLog } from "../lib/auditLog";
import type { Permission, StaffUser } from "../lib/permissions";
import { PermissionDeniedError, can } from "../lib/permissions";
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
import type { IMedicationService } from "./IMedicationService";

interface AuditNote {
  target: string;
  detail: string;
}

function describeUpdate(before: MedicationDatabase, input: UpdatePrescriptionInput): string {
  const prescription = before.prescriptions.find((item) => item.id === input.prescriptionId);
  const medication = prescription ? before.medications.find((item) => item.id === prescription.medicationId) : undefined;
  const inventory = prescription ? before.inventory.find((item) => item.medicationId === prescription.medicationId) : undefined;
  if (!prescription || !medication) return "Prescription edited";

  const changes: string[] = [];
  if (input.name.trim() !== medication.name) changes.push(`name ${medication.name} -> ${input.name.trim()}`);
  if (input.strength.trim() !== medication.strength) changes.push(`strength ${medication.strength} -> ${input.strength.trim()}`);
  if (input.doseQuantity !== prescription.doseQuantity) changes.push(`dose ${prescription.doseQuantity} -> ${input.doseQuantity}`);
  const hadImage = medication.packagingImageUrl !== undefined;
  const nextImage = input.packagingImageUrl.trim();
  if (nextImage === "" && hadImage) changes.push("packaging image removed");
  else if (nextImage !== "" && nextImage !== medication.packagingImageUrl) changes.push(hadImage ? "packaging image changed" : "packaging image added");
  if (inventory && input.remainingQuantity !== undefined && input.remainingQuantity !== inventory.quantityAvailable) {
    changes.push(`stock ${inventory.quantityAvailable} -> ${input.remainingQuantity} (reason: ${(input.stockReason ?? "").trim()})`);
  }
  return changes.length > 0 ? changes.join("; ") : "No field changed";
}

/**
 * The only service the screens receive after sign-in. It wraps the real service and, for every call:
 *   1. checks the signed-in user's role is allowed (so hiding a button is never the only protection),
 *   2. overwrites staffId and staffName with the authenticated user, whatever the screen sent,
 *   3. writes an audit entry once the change has been saved.
 * A backend would do the same three things on the server.
 */
export class SecuredMedicationService implements IMedicationService {
  private readonly inner: IMedicationService;
  private readonly actor: StaffUser;
  private readonly audit: AuditLog;

  constructor(inner: IMedicationService, actor: StaffUser, audit: AuditLog) {
    this.inner = inner;
    this.actor = actor;
    this.audit = audit;
  }

  getSnapshot(): Promise<MedicationDatabase> {
    return this.inner.getSnapshot();
  }

  subscribe(listener: () => void): () => void {
    return this.inner.subscribe(listener);
  }

  private record(action: AuditAction, target: string, detail: string): void {
    this.audit.append({ actorId: this.actor.id, actorName: this.actor.name, actorRole: this.actor.role, action, target, detail });
  }

  private authorize(permission: Permission, attempted: string, target: string): void {
    if (can(this.actor.role, permission)) return;
    try {
      this.record("access.denied", target, `Blocked: ${attempted} (needs ${permission})`);
    } catch {
      /* A failure to log the refusal must not turn the refusal into a success. */
    }
    throw new PermissionDeniedError(permission);
  }

  private async audited<T>(
    permission: Permission,
    action: AuditAction,
    target: string,
    run: () => Promise<T>,
    describe: (result: T) => AuditNote
  ): Promise<T> {
    this.authorize(permission, action, target);
    const result = await run();
    const note = describe(result);
    try {
      this.record(action, note.target, note.detail);
    } catch {
      throw new Error("The change was saved, but writing its audit entry failed. Tell an administrator.");
    }
    return result;
  }

  addResident(input: NewResidentInput): Promise<Resident> {
    return this.audited(
      "resident:admit",
      "resident.admitted",
      "resident:new",
      () => this.inner.addResident(input),
      (resident) => ({ target: `resident:${resident.id}`, detail: `Admitted to floor ${resident.floor}, room ${resident.roomNumber}` })
    );
  }

  updateResident(residentId: string, changes: Partial<NewResidentInput>): Promise<Resident> {
    return this.audited(
      "resident:edit",
      "resident.updated",
      `resident:${residentId}`,
      () => this.inner.updateResident(residentId, changes),
      () => ({ target: `resident:${residentId}`, detail: `Fields changed: ${Object.keys(changes).join(", ")}` })
    );
  }

  dischargeResident(residentId: string): Promise<Resident> {
    return this.audited(
      "resident:discharge",
      "resident.discharged",
      `resident:${residentId}`,
      () => this.inner.dischargeResident(residentId),
      () => ({ target: `resident:${residentId}`, detail: "Discharged. Prescriptions deactivated; all dose history kept." })
    );
  }

  addPrescription(input: NewPrescriptionInput): Promise<Prescription> {
    return this.audited(
      "prescription:edit",
      "prescription.added",
      `resident:${input.residentId}`,
      () => this.inner.addPrescription(input),
      (prescription) => ({
        target: `prescription:${prescription.id}`,
        detail: `Added for resident ${prescription.residentId}, medication ${prescription.medicationId}`
      })
    );
  }

  discontinuePrescription(prescriptionId: string): Promise<Prescription> {
    return this.audited(
      "prescription:edit",
      "prescription.discontinued",
      `prescription:${prescriptionId}`,
      () => this.inner.discontinuePrescription(prescriptionId),
      () => ({ target: `prescription:${prescriptionId}`, detail: "Discontinued. History kept." })
    );
  }

  updatePrescription(input: UpdatePrescriptionInput): Promise<Prescription> {
    const target = `prescription:${input.prescriptionId}`;
    const context: { before: MedicationDatabase | null } = { before: null };

    return this.audited(
      "prescription:edit",
      "prescription.updated",
      target,
      async () => {
        const before = await this.inner.getSnapshot();
        context.before = before;
        const prescription = before.prescriptions.find((item) => item.id === input.prescriptionId);
        const inventory = prescription ? before.inventory.find((item) => item.medicationId === prescription.medicationId) : undefined;
        if (inventory && input.remainingQuantity !== undefined && input.remainingQuantity !== inventory.quantityAvailable) {
          this.authorize("stock:adjust", "prescription.updated (stock change)", target);
        }
        return this.inner.updatePrescription({ ...input, staffId: this.actor.id, staffName: this.actor.name });
      },
      () => ({ target, detail: context.before ? describeUpdate(context.before, input) : "Prescription edited" })
    );
  }

  adjustInventory(input: InventoryAdjustmentInput): Promise<Inventory> {
    return this.audited(
      "stock:adjust",
      "stock.adjusted",
      `inventory:${input.inventoryId}`,
      () => this.inner.adjustInventory({ ...input, staffId: this.actor.id, staffName: this.actor.name }),
      (inventory) => ({
        target: `inventory:${inventory.id}`,
        detail: `${input.quantityChange > 0 ? "+" : ""}${input.quantityChange}, now ${inventory.quantityAvailable} (reason: ${input.reason.trim()})`
      })
    );
  }

  administerDose(input: AdministerDoseInput): Promise<DoseLog> {
    return this.audited(
      "dose:record",
      "dose.administered",
      `prescription:${input.prescriptionId}`,
      () => this.inner.administerDose({ ...input, staffId: this.actor.id, staffName: this.actor.name }),
      (log) => ({ target: `resident:${log.residentId}`, detail: `Given ${log.scheduledDoseOccurrenceId}` })
    );
  }

  skipDose(input: SkipDoseInput): Promise<DoseLog> {
    return this.audited(
      "dose:record",
      input.outcome === "refused" ? "dose.refused" : "dose.skipped",
      `prescription:${input.prescriptionId}`,
      () => this.inner.skipDose({ ...input, staffId: this.actor.id, staffName: this.actor.name }),
      (log) => ({
        target: `resident:${log.residentId}`,
        detail: `${log.outcome === "refused" ? "Refused" : "Skipped"} ${log.scheduledDoseOccurrenceId} (reason: ${log.reason ?? ""})`
      })
    );
  }
}

/*
Mentor Defense Sheet
1. Responsibility: the security checkpoint between the screens and the data. After sign-in the screens are
   given THIS object instead of the raw service, so every action passes through it.
2. What it enforces: (a) permission: a nurse cannot edit prescriptions or stock even if someone calls the method
   directly from the console of a running page; (b) identity: staffId and staffName always come from the signed-in
   session, never from a text box, which is what makes the chain of custody believable; (c) audit: each saved change
   writes an entry with the user and an ISO timestamp.
3. Honest limit: it runs in the browser, so someone with DevTools could skip it and write to LocalStorage
   directly. On a server the same class becomes the API layer, where the browser cannot skip it.
*/
