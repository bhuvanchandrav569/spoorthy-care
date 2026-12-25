import { X } from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { floorLabel } from "../data/facilityLayout";
import type { CommandRow, DoseSlot } from "../lib/commandCenter";
import { slotTiming } from "../lib/commandCenter";
import { facilityDate, facilityTime } from "../lib/time";
import type { IMedicationService } from "../services/IMedicationService";
import type { Gender, SkipOutcome } from "../types";
import { MedicationBlock } from "./ResidentCard";
import { ResidentAvatar } from "./ResidentAvatar";
import { SlotBadge, StatusBadge } from "./StatusBadge";

const GENDER_LABEL: Record<Gender, string> = { male: "Male", female: "Female" };
const OTHER_REASON = "Other (describe below)";
const SKIP_REASONS = [
  "Refused by resident",
  "Sleeping",
  "Unwell or nil by mouth",
  "Away from room",
  "Medicine not available",
  OTHER_REASON
] as const;

const STYLE = {
  field: "min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-navy focus:border-teal-700",
  primary:
    "min-h-12 rounded-lg bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "min-h-12 rounded-lg border border-stone-300 bg-white px-5 text-sm font-semibold text-navy hover:bg-stone-50 disabled:opacity-50",
  sectionTitle: "text-xs font-semibold uppercase tracking-[0.14em] text-slate-500"
} as const;

/** Below 1024px the drawer behaves as a modal sheet; above it, it sits beside the page. */
function useIsDesktop(): boolean {
  const query = "(min-width: 1024px)";
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const list = window.matchMedia(query);
    const update = (): void => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, []);

  return matches;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : "The action could not be completed.";
}

type RowMode = "idle" | "give" | "skip";

function DoseRow({
  slot,
  residentName,
  service
}: {
  slot: DoseSlot;
  residentName: string;
  service: IMedicationService;
}) {
  const [mode, setMode] = useState<RowMode>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SkipOutcome>("refused");
  const [reasonChoice, setReasonChoice] = useState("");
  const [note, setNote] = useState("");
  const uid = useId();
  const { currentUser, can } = useAuth();

  const actionable = can("dose:record") && slot.log === undefined && (slot.state === "due" || slot.state === "overdue");
  const localDate = facilityDate(new Date(slot.scheduledAt));
  const slotInput = { prescriptionId: slot.prescriptionId, localDate, scheduledTime: slot.time, staffId: currentUser ? currentUser.id : "" };

  const begin = (next: RowMode): void => {
    if (!currentUser) {
      setError("Sign in to record a dose.");
      return;
    }
    setError(null);
    setMode(next);
  };

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setMode("idle");
    } catch (reason: unknown) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };

  const confirmGiven = (): Promise<void> => run(() => service.administerDose(slotInput));

  const confirmSkip = (): Promise<void> => {
    if (!reasonChoice) {
      setError("Choose a reason. A refused or skipped dose must be explained.");
      return Promise.resolve();
    }
    if (reasonChoice === OTHER_REASON && !note.trim()) {
      setError("Describe the reason.");
      return Promise.resolve();
    }
    const reason = reasonChoice === OTHER_REASON ? note.trim() : note.trim() ? `${reasonChoice} - ${note.trim()}` : reasonChoice;
    return run(() => service.skipDose({ ...slotInput, outcome, reason }));
  };

  const log = slot.log;

  return (
    <li className="rounded-xl border border-stone-300 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-navy">
            <span className="tabular-nums">{slot.time}</span>
            <span>{slot.medicationName}</span>
            <span className="rounded bg-navy px-1.5 py-0.5 text-sm text-white">{slot.strength}</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {slot.doseText} per dose{log ? "" : ` · ${slotTiming(slot)}`}
          </p>
        </div>
        <SlotBadge state={slot.state} />
      </div>

      {log && (
        <p className="mt-2 text-xs text-slate-600">
          {log.outcome === "administered" ? "Given" : log.outcome === "refused" ? "Refused" : "Skipped"} at{" "}
          {facilityTime(new Date(log.actualTimestamp))} · by {log.staffName ? `${log.staffName} (${log.staffId})` : log.staffId}
          {log.reason ? ` · Reason: ${log.reason}` : ""}
        </p>
      )}

      {actionable && mode === "idle" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => begin("give")} className={STYLE.primary}>
            Record as given
          </button>
          <button type="button" onClick={() => begin("skip")} className={STYLE.secondary}>
            Refused or skipped
          </button>
        </div>
      )}

      {actionable && mode === "give" && (
        <div className="mt-3 rounded-lg bg-teal-50 p-3 ring-1 ring-teal-200">
          <p className="text-sm text-navy">
            Confirm you gave <strong>{slot.doseText}</strong> of{" "}
            <strong>
              {slot.medicationName} {slot.strength}
            </strong>{" "}
            to {residentName} (scheduled {slot.time}). Stock will be reduced.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void confirmGiven()} className={STYLE.primary}>
              {busy ? "Saving…" : "Confirm given"}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode("idle")} className={STYLE.secondary}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {actionable && mode === "skip" && (
        <div className="mt-3 space-y-3 rounded-lg bg-stone-50 p-3 ring-1 ring-stone-300">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-outcome`} className="mb-1 block text-xs font-semibold text-navy">
                Outcome
              </label>
              <select
                id={`${uid}-outcome`}
                value={outcome}
                onChange={(event) => setOutcome(event.target.value === "skipped" ? "skipped" : "refused")}
                className={STYLE.field}
              >
                <option value="refused">Refused by resident</option>
                <option value="skipped">Skipped by staff</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-reason`} className="mb-1 block text-xs font-semibold text-navy">
                Reason (required)
              </label>
              <select
                id={`${uid}-reason`}
                value={reasonChoice}
                onChange={(event) => setReasonChoice(event.target.value)}
                className={STYLE.field}
              >
                <option value="">Select a reason</option>
                {SKIP_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={`${uid}-note`} className="mb-1 block text-xs font-semibold text-navy">
              Note {reasonChoice === OTHER_REASON ? "(required)" : "(optional)"}
            </label>
            <input id={`${uid}-note`} type="text" value={note} onChange={(event) => setNote(event.target.value)} className={STYLE.field} />
          </div>
          <p className="text-xs text-slate-600">
            This is recorded as {outcome}. No stock is used and it is not counted as given.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void confirmSkip()} className={STYLE.primary}>
              {busy ? "Saving…" : `Record ${outcome}`}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode("idle")} className={STYLE.secondary}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
          {error}
        </p>
      )}
    </li>
  );
}

/** Admin-only. Discharging keeps every dose record; it only removes the resident from the active lists. */
function DischargeControl({
  residentId,
  residentName,
  medicationCount,
  service,
  onDone
}: {
  residentId: string;
  residentName: string;
  medicationCount: number;
  service: IMedicationService;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uid = useId();
  const matches = typed.trim().toLowerCase() === residentName.trim().toLowerCase();

  const confirm = async (): Promise<void> => {
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    try {
      await service.dischargeResident(residentId);
      onDone();
    } catch (reason: unknown) {
      setError(messageOf(reason));
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${uid}-title`}>
      <h3 id={`${uid}-title`} className={STYLE.sectionTitle}>
        Administration (Admin / Doctor)
      </h3>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className={`${STYLE.secondary} mt-3`}>
          Discharge resident…
        </button>
      ) : (
        <div className="mt-3 space-y-3 rounded-lg bg-rose-50 p-3 ring-1 ring-rose-200">
          <p className="text-sm text-rose-900">
            This removes {residentName} from the active lists and stops {medicationCount} active medication record
            {medicationCount === 1 ? "" : "s"}. Their dose history is kept. Type their full name to confirm.
          </p>
          <input
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            aria-label="Type the resident's full name to confirm discharge"
            autoComplete="off"
            className={STYLE.field}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!matches || busy}
              onClick={() => void confirm()}
              className="min-h-12 rounded-lg bg-rose-700 px-5 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Saving…" : "Confirm discharge"}
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setTyped(""); setError(null); }} className={STYLE.secondary}>
              Cancel
            </button>
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-white px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

interface MedicationDrawerProps {
  row: CommandRow;
  service: IMedicationService;
  onClose: () => void;
}

export function MedicationDrawer({ row, service, onClose }: MedicationDrawerProps) {
  const { resident } = row.view;
  const uid = useId();
  const isDesktop = useIsDesktop();
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { currentUser, can } = useAuth();

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // Escape closes the drawer, unless a nested modal (such as the edit dialog) is open and should take it.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[aria-modal="true"]:not([data-drawer])')) return;
      onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (isDesktop || event.key !== "Tab" || !drawerRef.current) return;
    const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
      "button:not([disabled]), input:not([disabled]), select:not([disabled])"
    );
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

  return (
    <>
      <div className="fixed inset-0 z-30 bg-navy/30 lg:hidden" onClick={onClose} aria-hidden="true" />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal={!isDesktop}
        aria-labelledby={`${uid}-title`}
        data-drawer="true"
        onKeyDown={handleKeyDown}
        className="drawer-in fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-stone-50 shadow-2xl ring-1 ring-stone-300 sm:max-w-lg lg:w-[32rem] lg:max-w-none"
      >
        <header className="shrink-0 border-b border-stone-300 bg-white px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <ResidentAvatar name={resident.name} avatarUrl={resident.avatarUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <h2 id={`${uid}-title`} className="text-xl font-semibold leading-tight text-navy">
                {resident.name}
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                {resident.age} years · {GENDER_LABEL[resident.gender]} · Room {resident.roomNumber}, {floorLabel(resident.floor)}
              </p>
              <p className="mt-0.5 text-sm text-slate-600">{resident.medicalCondition}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={row.status} label={row.view.records.length === 0 ? "No medication" : undefined} />
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                  Demo data
                </span>
              </div>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close resident details"
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-stone-300 bg-white text-navy hover:bg-stone-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div key={resident.id} className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
          <section aria-labelledby={`${uid}-doses`}>
            <h3 id={`${uid}-doses`} className={STYLE.sectionTitle}>
              Today&rsquo;s doses
            </h3>

            <p className="mt-2 text-xs text-slate-600">
              Signed in as{" "}
              <strong title={currentUser ? `Staff ID: ${currentUser.id}` : undefined}>
                {currentUser ? currentUser.name : "nobody"}
              </strong>
              . Doses are saved under this identity and cannot be recorded for anyone else.
            </p>
            {!can("dose:record") && (
              <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm text-slate-700 ring-1 ring-stone-300">
                Your role can review doses but not record them. Sign in as a nurse to record a dose.
              </p>
            )}

            {row.slots.length === 0 ? (
              <p className="mt-3 rounded-lg bg-white px-4 py-3 text-sm text-slate-600 ring-1 ring-stone-300">
                {row.view.records.length === 0 ? "This resident has no active medication records." : "No doses are scheduled today."}
              </p>
            ) : (
              <ol className="mt-3 space-y-3">
                {row.slots.map((slot) => (
                  <DoseRow key={slot.key} slot={slot} residentName={resident.name} service={service} />
                ))}
              </ol>
            )}
          </section>

          {row.view.records.length > 0 && (
            <section aria-labelledby={`${uid}-meds`}>
              <h3 id={`${uid}-meds`} className={STYLE.sectionTitle}>
                Medications and stock
              </h3>
              <div className="mt-3 space-y-4">
                {row.view.records.map((record) => (
                  <MedicationBlock key={record.prescription.id} record={record} residentName={resident.name} service={service} />
                ))}
              </div>
            </section>
          )}

          {can("resident:discharge") && (
            <DischargeControl
              residentId={resident.id}
              residentName={resident.name}
              medicationCount={row.view.records.length}
              service={service}
              onDone={onClose}
            />
          )}

          <p className="text-xs text-slate-500">
            Demonstration data. Pill pictures are illustrations only: identify every medicine by its name and
            strength, and verify against the prescription before giving it.
          </p>
        </div>
      </aside>
    </>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: the single-resident workspace. It receives one CommandRow (already derived from the data)
   and the service. The top section lists today's dose slots with the actions the service really supports:
   administerDose (with a confirmation step), skipDose (refused or skipped, with a required reason), and, in
   the medication blocks, the existing edit dialog for stock and medicine details. Blister-pack graphics are
   reused through MedicationBlock, so they appear only here, for one patient at a time.
2. Connection to the views: the drawer has no selection state. The Dashboard Shell owns selectedResidentId and
   renders this component whenever it is not null; the map and the table both call the same onSelect, and
   onClose clears it. After an action the service notifies, the shell rebuilds the rows, and this drawer
   receives the updated row, so the new badge appears immediately.
3. Safety and accessibility: a dose cannot be recorded without a staff ID, a confirmation, and (for refusals) a
   reason; the service still rejects duplicates and insufficient stock, and the error is shown in place.
   Below 1024px it is a modal sheet with a focus trap; on laptops it is a side panel so the nurse can switch
   residents. Escape and the visible close button both close it, and focus returns to where it came from.
*/
