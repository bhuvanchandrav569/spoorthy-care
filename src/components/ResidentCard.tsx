import { Clock, MapPin, Pencil, Pill, Stethoscope } from "lucide-react";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { MedicationRecord, ResidentView } from "../lib/dashboard";
import { imageUrlProblem } from "../lib/validation";
import type { IMedicationService } from "../services/IMedicationService";
import type { Gender, PillLook, StockUnit } from "../types";
import { EditPrescriptionModal } from "./EditPrescriptionModal";
import { PackagingImage } from "./PackagingImage";
import { STATUS_STYLE, StockPanel } from "./StockPanel";

const GENDER_LABEL: Record<Gender, string> = { male: "Male", female: "Female" };
const DEFAULT_LOOK: PillLook = "round-white";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function doseText(quantity: number, unit: StockUnit): string {
  const noun = unit === "other" ? "unit" : unit;
  return `${quantity} ${noun}${quantity === 1 || unit === "ml" ? "" : "s"} per dose`;
}

export function MedicationBlock({
  record,
  residentName,
  service
}: {
  record: MedicationRecord;
  residentName: string;
  service: IMedicationService;
}) {
  const { medication, prescription, stock, sharedWith } = record;
  const status = STATUS_STYLE[stock.status];
  const [editing, setEditing] = useState(false);
  const { can } = useAuth();
  const canEdit = can("prescription:edit");
  const imageUrl = medication.packagingImageUrl;
  const showImage = imageUrl !== undefined && imageUrl !== "" && imageUrlProblem(imageUrl) === null;

  return (
    <section
      className="rounded-2xl border border-sage-100 bg-ivory/70 p-4"
      aria-label={`${medication.name} ${medication.strength}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {showImage && (
            <PackagingImage
              key={imageUrl}
              url={imageUrl}
              alt={`${medication.name} ${medication.strength} packaging (demo image)`}
              className="h-16 w-16 sm:h-20 sm:w-20"
            />
          )}
          <div className="min-w-0">
          <h4 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xl font-semibold leading-tight text-navy">
            <Pill className="h-5 w-5 shrink-0 text-sage-600" aria-hidden="true" />
            <span>{medication.name}</span>
            <span className="rounded-lg bg-navy px-2.5 py-0.5 text-base font-semibold text-white">
              {medication.strength}
            </span>
          </h4>

          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
            <Clock className="h-4 w-4 text-sage-600" aria-hidden="true" />
            <span>Scheduled</span>
            {prescription.scheduledTimes.map((time) => (
              <span
                key={time}
                className="rounded-md bg-white px-2 py-0.5 font-semibold tabular-nums text-navy ring-1 ring-sage-200"
              >
                {time}
              </span>
            ))}
            <span>· {doseText(prescription.doseQuantity, prescription.doseUnit)}</span>
          </p>

          {sharedWith > 1 && (
            <p className="mt-1 text-xs text-slate-500">
              Stock is shared with {sharedWith - 1} other resident{sharedWith - 1 > 1 ? "s" : ""}.
            </p>
          )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${status.className}`}>
            {status.label}
          </span>
          <button
            type="button"
            onClick={() => {
              if (canEdit) setEditing(true);
            }}
            disabled={!canEdit}
            title={canEdit ? undefined : "Only an Admin / Doctor can edit prescriptions and stock"}
            aria-haspopup="dialog"
            aria-label={`Edit prescription and stock for ${medication.name} ${medication.strength}`}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-sage-200 bg-white px-4 text-sm font-semibold text-sage-700 shadow-sm hover:bg-sage-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {canEdit ? "Edit" : "Edit (admin only)"}
          </button>
        </div>
      </div>

      <StockPanel
        stock={stock}
        look={medication.pillLook ?? DEFAULT_LOOK}
        medicationName={`${medication.name} ${medication.strength}`}
        runway={record.runway}
        sharedWith={sharedWith}
        service={service}
      />

      {editing && canEdit && (
        <EditPrescriptionModal
          record={record}
          residentName={residentName}
          service={service}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}

export function ResidentCard({ view, service }: { view: ResidentView; service: IMedicationService }) {
  const { resident, records } = view;

  return (
    <article className="rounded-3xl border border-sage-100 bg-white p-5 shadow-card sm:p-6">
      <header className="flex items-start gap-4">
        <div
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sage-100 text-lg font-semibold text-sage-700 ring-2 ring-sage-200"
          aria-hidden="true"
        >
          {initials(resident.name)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-semibold text-navy">{resident.name}</h3>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              Demo data
            </span>
          </div>

          <p className="mt-1 text-sm text-slate-600">
            {resident.age} years · {GENDER_LABEL[resident.gender]}
          </p>

          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ivory px-3 py-1 text-navy ring-1 ring-sage-200">
              <MapPin className="h-4 w-4 text-sage-600" aria-hidden="true" />
              Floor {resident.floor} · Room {resident.roomNumber}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sage-50 px-3 py-1 text-sage-700 ring-1 ring-sage-200">
              <Stethoscope className="h-4 w-4" aria-hidden="true" />
              {resident.medicalCondition}
            </span>
          </div>
        </div>
      </header>

      <div className="mt-5 space-y-4">
        {records.length === 0 ? (
          <p className="rounded-2xl bg-ivory px-4 py-3 text-sm text-slate-600">
            No active medication records for this resident.
          </p>
        ) : (
          records.map((record) => (
            <MedicationBlock key={record.prescription.id} record={record} residentName={resident.name} service={service} />
          ))
        )}
      </div>
    </article>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: one resident as a card: identity (name, age, gender, room, floor, condition, demo label),
   then per active prescription a medication block: optional packaging photo, name + strength first, schedule,
   stock status, an Edit button, and the strips from StockPanel.
2. State flow: the card is stateless apart from one boolean per medication block (`editing`) that shows or hides
   the modal. Edit -> setEditing(true) -> modal mounts. The modal saves through the service; the service
   notifies; useDatabase reloads; the dashboard re-renders this card with the new data; the modal calls
   onClose -> setEditing(false). The card never stores a copy of the data, so it cannot show stale values.
3. Explain it as: "Name and strength are the largest, highest-contrast items because pill colour and shape must
   never identify a medicine. The photo is a demo extra; if its link breaks, a tile replaces it."
*/
