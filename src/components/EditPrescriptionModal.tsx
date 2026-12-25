import { X } from "lucide-react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { imageUrlProblem } from "../lib/validation";
import type { MedicationRecord } from "../lib/dashboard";
import type { IMedicationService } from "../services/IMedicationService";
import { PackagingImage } from "./PackagingImage";

/** Class strings in one place so colours, blur and spacing are easy to tweak. */
const STYLE = {
  overlay: "fixed inset-0 z-50 flex items-end justify-center bg-navy/40 p-3 backdrop-blur-sm sm:items-center sm:p-6",
  panel:
    "relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/70 bg-white/90 p-5 " +
    "shadow-2xl ring-1 ring-sage-200 backdrop-blur-md sm:p-7",
  label: "mb-1.5 block text-sm font-semibold text-navy",
  hint: "mt-1 text-xs text-slate-500",
  field:
    "min-h-12 w-full rounded-xl border border-sage-200 bg-white/80 px-3 text-navy shadow-inner " +
    "placeholder:text-slate-400 focus:border-sage-500 disabled:opacity-60",
  primary:
    "min-h-12 rounded-xl bg-navy px-6 font-semibold text-white shadow-md hover:bg-navy/90 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "min-h-12 rounded-xl border border-sage-200 bg-white px-6 font-semibold text-sage-700 hover:bg-sage-50 disabled:opacity-50",
  notice: "rounded-2xl px-4 py-3 text-sm ring-1"
} as const;

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className={STYLE.label}>
        {label}
      </label>
      {children}
      {hint && <p className={STYLE.hint}>{hint}</p>}
    </div>
  );
}

interface EditPrescriptionModalProps {
  record: MedicationRecord;
  residentName: string;
  service: IMedicationService;
  onClose: () => void;
}

export function EditPrescriptionModal({ record, residentName, service, onClose }: EditPrescriptionModalProps) {
  const { prescription, medication, stock, sharedWith } = record;
  const currentStock = stock.inventory.quantityAvailable;
  const uid = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(medication.name);
  const [strength, setStrength] = useState(medication.strength);
  const [dose, setDose] = useState(String(prescription.doseQuantity));
  const [remaining, setRemaining] = useState(String(currentStock));
  const [imageUrl, setImageUrl] = useState(medication.packagingImageUrl ?? "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Focus the first field, lock page scroll, and give focus back to the Edit button on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    firstFieldRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, []);

  const remainingNumber = remaining.trim() === "" ? Number.NaN : Number(remaining);
  const stockChanged = Number.isFinite(remainingNumber) && remainingNumber !== currentStock;
  const trimmedImage = imageUrl.trim();
  const previewUrl = trimmedImage !== "" && imageUrlProblem(trimmedImage) === null ? trimmedImage : null;

  const dirty =
    name.trim() !== medication.name ||
    strength.trim() !== medication.strength ||
    Number(dose) !== prescription.doseQuantity ||
    trimmedImage !== (medication.packagingImageUrl ?? "") ||
    stockChanged;

  const validate = (): string | null => {
    if (!name.trim() || name.trim().length > 80) return "Enter the medicine name (up to 80 characters).";
    if (!strength.trim() || strength.trim().length > 40) return "Enter the dosage strength, for example 40 mg.";
    const doseNumber = Number(dose);
    if (!Number.isInteger(doseNumber) || doseNumber < 1 || doseNumber > 20) {
      return "Tablets per dose must be a whole number from 1 to 20.";
    }
    if (!Number.isFinite(remainingNumber)) return "Enter the remaining tablets.";
    if (stockChanged && (!Number.isInteger(remainingNumber) || remainingNumber < 0)) {
      return "Remaining tablets must be a whole number, 0 or more.";
    }
    const imageProblem = imageUrlProblem(trimmedImage);
    if (imageProblem) return imageProblem;
    if (stockChanged && !reason.trim()) return "Enter a reason to change the stock count.";
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (saving) return;

    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await service.updatePrescription({
        prescriptionId: prescription.id,
        name,
        strength,
        doseQuantity: Number(dose),
        packagingImageUrl: trimmedImage,
        remainingQuantity: remainingNumber,
        ...(stockChanged ? { stockReason: reason } : {})
      });
      onClose();
    } catch (reasonForFailure: unknown) {
      setError(reasonForFailure instanceof Error ? reasonForFailure.message : "The changes could not be saved.");
      setSaving(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" && !saving) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;

    const focusable = dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])");
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const change = stockChanged ? remainingNumber - currentStock : 0;

  return createPortal(
    <div
      className={STYLE.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        onKeyDown={handleKeyDown}
        className={STYLE.panel}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sage-600">Edit prescription and stock</p>
            <h2 id={`${uid}-title`} className="mt-1 text-2xl font-semibold leading-tight text-navy">
              {medication.name} {medication.strength}
            </h2>
            <p className="mt-1 text-sm text-slate-600">For {residentName}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className={`${STYLE.secondary} px-3`}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {sharedWith > 1 && (
          <p className={`${STYLE.notice} mt-4 bg-amber-50 text-amber-900 ring-amber-200`}>
            This medicine and its stock are shared with {sharedWith - 1} other resident{sharedWith - 1 > 1 ? "s" : ""}.
            Name, strength, image and remaining tablets change for everyone who uses it.
          </p>
        )}

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4" noValidate>
          <Field label="Medicine name" htmlFor={`${uid}-name`}>
            <input
              ref={firstFieldRef}
              id={`${uid}-name`}
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={saving}
              className={STYLE.field}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Dosage strength" htmlFor={`${uid}-strength`} hint="For example 40 mg">
              <input
                id={`${uid}-strength`}
                type="text"
                value={strength}
                onChange={(event) => setStrength(event.target.value)}
                disabled={saving}
                className={STYLE.field}
              />
            </Field>
            <Field label="Tablets per dose" htmlFor={`${uid}-dose`} hint="Schedule times are not changed here">
              <input
                id={`${uid}-dose`}
                type="number"
                inputMode="numeric"
                min={1}
                max={20}
                step={1}
                value={dose}
                onChange={(event) => setDose(event.target.value)}
                disabled={saving}
                className={STYLE.field}
              />
            </Field>
          </div>

          <Field label="Remaining tablets" htmlFor={`${uid}-remaining`} hint={`Currently ${currentStock}`}>
            <input
              id={`${uid}-remaining`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={remaining}
              onChange={(event) => setRemaining(event.target.value)}
              disabled={saving}
              className={STYLE.field}
            />
          </Field>

          {stockChanged && (
            <div className={`${STYLE.notice} space-y-3 bg-sage-50 text-sage-700 ring-sage-200`}>
              <p>
                Stock {currentStock} → {remainingNumber} ({change > 0 ? "+" : ""}
                {change}). This is saved as a stock adjustment under your sign-in, not an overwrite.
              </p>
              <Field label="Reason" htmlFor={`${uid}-reason`}>
                <input
                  id={`${uid}-reason`}
                  type="text"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Physical count"
                  disabled={saving}
                  className={STYLE.field}
                />
              </Field>
            </div>
          )}

          <Field
            label="Packaging image link (optional)"
            htmlFor={`${uid}-image`}
            hint="Paste the image address (right-click the picture, copy image address), not the web page link."
          >
            <input
              id={`${uid}-image`}
              type="url"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
              placeholder="https://"
              disabled={saving}
              className={STYLE.field}
            />
          </Field>

          {previewUrl && (
            <div className="flex items-center gap-3">
              <PackagingImage key={previewUrl} url={previewUrl} alt={`${name} packaging preview`} className="h-20 w-20" />
              <p className="text-xs text-slate-500">Preview. If it does not load, the website blocks outside use of the image.</p>
            </div>
          )}

          {error && (
            <p role="alert" className={`${STYLE.notice} bg-rose-50 text-rose-700 ring-rose-200`}>
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} disabled={saving} className={STYLE.secondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving || !dirty} className={STYLE.primary}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
          <p className="text-center text-xs text-slate-500">
            Demonstration data. Verify every change against the prescription label.
          </p>
        </form>
      </div>
    </div>,
    document.body
  );
}

/*
Mentor Defense Sheet: state flow, modal back to the card
1. The modal owns only form state (strings the nurse is typing). Nothing is written until Save. On Save it
   calls service.updatePrescription(...), which validates and saves medicine details, dose and any stock
   change in ONE all-or-nothing commit. A stock change is stored as a stock adjustment (reason + staff ID),
   so the accounting rule original + adjustments - administered = remaining still holds.
2. After the commit the service notifies its subscribers; useDatabase reloads the snapshot; the dashboard
   recomputes its views; the card re-renders with the new name, strips and image. The modal then calls
   onClose(), which the card handles by setting its own `editing` state to false. Data flows down as props,
   events flow up as callbacks, and the service is the single source of truth.
3. Details a judge may ask about: createPortal mounts the dialog on document.body so no parent style can clip
   it; role="dialog" + aria-modal, Escape to close, a small focus trap and focus restoration make it keyboard
   and screen-reader friendly; the glass look is just bg-white/90 + backdrop-blur-md.
*/
