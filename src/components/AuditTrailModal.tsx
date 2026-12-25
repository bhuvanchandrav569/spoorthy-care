import { X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../auth/AuthContext";
import type { AuditEntry, AuditVerification } from "../lib/auditLog";
import { ROLE_LABEL } from "../lib/permissions";
import { formatForDisplay } from "../lib/time";

const MAX_ROWS = 200;

const ACTION_TONE: Record<string, string> = {
  "access.denied": "bg-rose-50 text-rose-800 ring-rose-300",
  "auth.login_failed": "bg-amber-50 text-amber-900 ring-amber-300",
  "auth.lockout": "bg-rose-50 text-rose-800 ring-rose-300"
};

/** Admin-only viewer for the audit trail, with an integrity check of the hash chain. */
export function AuditTrailModal({ onClose }: { onClose: () => void }) {
  const { audit, can } = useAuth();
  const uid = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [version, setVersion] = useState(0);

  const state = useMemo<{ entries: AuditEntry[]; verification: AuditVerification }>(() => {
    void version; // read so that "Verify again" recomputes
    const verification = audit.verify();
    try {
      return { entries: audit.entries().slice(-MAX_ROWS).reverse(), verification };
    } catch {
      return { entries: [], verification };
    }
  }, [audit, version]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  if (!can("audit:view")) return null;
  const { entries, verification } = state;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/40 p-3 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        onKeyDown={handleKeyDown}
        className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl border border-stone-300 bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-stone-300 px-5 py-4">
          <div>
            <h2 id={`${uid}-title`} className="text-xl font-semibold text-navy">
              Audit trail
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Newest first, last {MAX_ROWS} entries. Entries can be added but not edited or deleted from this app.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close audit trail"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-stone-300 bg-white text-navy hover:bg-stone-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-3 px-5 py-3">
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ring-1 ${
              verification.ok ? "bg-emerald-50 text-emerald-900 ring-emerald-300" : "bg-rose-50 text-rose-800 ring-rose-300"
            }`}
          >
            <span className="font-semibold">
              {verification.ok
                ? `Integrity check passed: ${verification.count} entries form an unbroken chain.`
                : `Tampering detected at entry ${verification.brokenAt}: ${verification.reason}`}
            </span>
            <button
              type="button"
              onClick={() => setVersion((current) => current + 1)}
              className="min-h-11 rounded-lg border border-current bg-white px-4 text-sm font-semibold"
            >
              Verify again
            </button>
          </div>
          <p className="text-xs text-slate-500">
            This check makes changes to saved history detectable. It cannot stop someone who rewrites the whole chain on this
            device; a production system stores the trail on a server.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-auto border-t border-stone-200">
          {entries.length === 0 ? (
            <p className="px-5 py-10 text-center text-slate-600">No entries yet.</p>
          ) : (
            <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
              <caption className="sr-only">Audit trail entries</caption>
              <thead className="sticky top-0 bg-stone-100 text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2">#</th>
                  <th scope="col" className="px-4 py-2">When</th>
                  <th scope="col" className="px-4 py-2">Who</th>
                  <th scope="col" className="px-4 py-2">Action</th>
                  <th scope="col" className="px-4 py-2">Target</th>
                  <th scope="col" className="px-4 py-2">Detail</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.seq} className="border-b border-stone-200 align-top">
                    <td className="px-4 py-2 tabular-nums text-slate-500">{entry.seq}</td>
                    <td className="whitespace-nowrap px-4 py-2 tabular-nums">{formatForDisplay(entry.timestamp)}</td>
                    <td className="px-4 py-2">
                      <p className="font-semibold text-navy">{entry.actorName}</p>
                      <p className="text-xs text-slate-500">
                        {entry.actorId} · {entry.actorRole === "unknown" ? "not verified" : ROLE_LABEL[entry.actorRole]}
                      </p>
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                          ACTION_TONE[entry.action] ?? "bg-stone-100 text-slate-800 ring-stone-300"
                        }`}
                      >
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-600">{entry.target}</td>
                    <td className="px-4 py-2 text-slate-700">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

/*
Mentor Defense Sheet
1. Responsibility: lets an administrator read the audit trail and re-run the integrity check. It is hidden from
   nurses (the dashboard only shows its button when can("audit:view") is true, and the component returns nothing
   if the permission is missing).
2. React concepts: useMemo recomputes the list only when "Verify again" is pressed; createPortal and role="dialog"
   give a proper modal; Escape closes it.
3. Explain it as: "Evaluators can see every sign-in, dose, stock change and blocked attempt with who and when, and
   press Verify to prove the chain has not been altered."
*/
