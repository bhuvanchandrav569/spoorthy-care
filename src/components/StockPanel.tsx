import { useId, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { MedicationStock, RunwayTone, StockRunway, StockStatus } from "../lib/stock";
import type { IMedicationService } from "../services/IMedicationService";
import type { PillLook } from "../types";
import { VisualBlisterPack } from "./VisualBlisterPack";

const MAX_VISIBLE_STRIPS = 3;

const ADJUST_REASONS = [
  "Refill received",
  "Damaged/dropped",
  "Audit count correction",
  "Returned"
] as const;

const UNIT_LABEL: Record<string, string> = {
  tablet: "tablets",
  capsule: "capsules",
  ml: "ml",
  other: "units"
};

// eslint-disable-next-line react-refresh/only-export-components
export const STATUS_STYLE: Record<StockStatus, { label: string; className: string }> = {
  ok: { label: "In stock", className: "bg-sage-100 text-sage-700 ring-sage-200" },
  low: { label: "Low stock", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  out: { label: "Out of stock", className: "bg-rose-50 text-rose-700 ring-rose-200" }
};

const RUNWAY_STYLE: Record<RunwayTone, string> = {
  ok: "bg-emerald-50 text-emerald-900 ring-emerald-300",
  warn: "bg-amber-50 text-amber-900 ring-amber-300",
  critical: "bg-rose-50 text-rose-800 ring-rose-300",
  unknown: "bg-slate-100 text-slate-700 ring-slate-300"
};

function Stat({ label, value, emphasis = false }: { label: string; value: number; emphasis?: boolean }) {
  return (
    <div className="rounded-xl bg-ivory px-3 py-2 ring-1 ring-sage-100">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${emphasis ? "text-sage-700" : "text-navy"}`}>{value}</dd>
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500" aria-label="Strip legend">
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-full bg-gradient-to-br from-white to-stone-300 ring-1 ring-slate-300" /> In stock
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-full bg-gradient-to-br from-slate-300 to-slate-500 ring-1 ring-sage-600" /> Recorded as given
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-full bg-gradient-to-br from-slate-300 to-slate-400 ring-1 ring-slate-400" /> Empty / removed
      </li>
    </ul>
  );
}

function QuickStockAdjuster({
  stock,
  unit,
  service
}: {
  stock: MedicationStock;
  unit: string;
  service: IMedicationService;
}) {
  const { currentUser, can } = useAuth();
  const uid = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!can("stock:adjust")) {
    return (
      <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs text-slate-600 ring-1 ring-stone-200">
        Manual stock adjustments require an Admin / Doctor account.
      </p>
    );
  }

  const stripSize = stock.inventory.packSize;

  const applyAdjustment = async (delta: number): Promise<void> => {
    setFeedback(null);
    if (!reason) {
      setError("Choose a reason before adjusting stock.");
      return;
    }
    if (stock.remaining + delta < 0) {
      setError("Stock cannot drop below 0.");
      return;
    }
    if (!currentUser) {
      setError("Sign in to adjust stock.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await service.adjustInventory({
        inventoryId: stock.inventory.id,
        quantityChange: delta,
        reason,
        staffId: currentUser.id,
        staffName: currentUser.name
      });
      setFeedback(`Saved: ${delta > 0 ? "+" : ""}${delta} ${unit} (${reason})`);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not adjust stock.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-stone-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${uid}-reason`} className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Quick adjust
        </label>
        <span className="text-xs text-slate-500">
          Remaining: <strong className="tabular-nums text-navy">{stock.remaining}</strong> {unit}
        </span>
      </div>

      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          id={`${uid}-reason`}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(null);
          }}
          disabled={busy}
          className="min-h-10 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 text-sm text-navy focus:border-teal-700 disabled:opacity-60"
        >
          <option value="">Select reason (required)</option>
          {ADJUST_REASONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick stock adjustment buttons">
          <button
            type="button"
            disabled={busy || stock.remaining <= 0}
            onClick={() => void applyAdjustment(-1)}
            title={stock.remaining <= 0 ? "Stock is already 0" : `Remove 1 ${unit}`}
            className="min-h-10 rounded-lg border border-stone-300 bg-stone-50 px-3 text-sm font-semibold tabular-nums text-navy hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            -1
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyAdjustment(1)}
            title={`Add 1 ${unit}`}
            className="min-h-10 rounded-lg border border-teal-300 bg-teal-50 px-3 text-sm font-semibold tabular-nums text-teal-900 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            +1
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyAdjustment(stripSize)}
            title={`Add ${stripSize} ${unit} (1 strip)`}
            className="min-h-10 rounded-lg bg-teal-700 px-3 text-sm font-semibold tabular-nums text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            +{stripSize} (1 strip)
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800 ring-1 ring-rose-200">
          {error}
        </p>
      )}
      {feedback && !error && (
        <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
          {feedback}
        </p>
      )}
    </div>
  );
}

export function StockPanel({
  stock,
  look,
  medicationName,
  runway,
  sharedWith,
  service
}: {
  stock: MedicationStock;
  look: PillLook;
  medicationName: string;
  runway?: StockRunway;
  sharedWith?: number;
  service?: IMedicationService;
}) {
  const unit = UNIT_LABEL[stock.inventory.unit] ?? "units";
  const open = stock.strips.filter((strip) => strip.remaining > 0);
  const visible = open.length > 0 ? open.slice(0, MAX_VISIBLE_STRIPS) : stock.strips.slice(-1);
  const hiddenOpen = open.length - (open.length > 0 ? visible.length : 0);
  const emptyStrips = stock.strips.length - open.length;
  const residentCount = sharedWith ?? 1;

  return (
    <div className="mt-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <div className="space-y-3">
          {visible.map((strip) => (
            <div key={strip.id}>
              {stock.strips.length > 1 && (
                <p className="mb-1 text-xs font-medium text-slate-500">
                  Strip {stock.strips.indexOf(strip) + 1} of {stock.strips.length}
                </p>
              )}
              <VisualBlisterPack
                totalCapacity={strip.capacity}
                remainingPills={strip.remaining}
                administeredPills={strip.administeredUsed}
                look={look}
                label={`${medicationName} strip`}
              />
            </div>
          ))}
          {hiddenOpen > 0 && (
            <p className="text-sm font-medium text-sage-700">
              + {hiddenOpen} more strip{hiddenOpen > 1 ? "s" : ""} with {unit} not shown
            </p>
          )}
          {stock.strips.length > 1 && (
            <p className="text-xs text-slate-500">
              {stock.strips.length}-strip pack: {open.length} with {unit}, {emptyStrips} empty
            </p>
          )}
          <Legend />
        </div>

        <dl className="grid grid-cols-3 gap-2 sm:grid-cols-1 sm:content-start">
          <Stat label={`Original ${unit}`} value={stock.received} />
          <Stat label="Recorded as given" value={stock.administered} />
          <Stat label="Remaining" value={stock.remaining} emphasis />
          {runway && (
            <div className={`col-span-3 rounded-xl px-3 py-2 ring-1 sm:col-span-1 ${RUNWAY_STYLE[runway.tone]}`}>
              <dt className="text-[11px] font-semibold uppercase tracking-wide opacity-80">Estimated runway</dt>
              <dd className="text-sm font-bold tabular-nums">{runway.label}</dd>
              {runway.dailyConsumption > 0 && (
                <p className="mt-0.5 text-[11px] opacity-85">
                  Uses {runway.dailyConsumption} {unit}/day
                  {residentCount > 1 ? ` (${residentCount} residents)` : ""}
                </p>
              )}
            </div>
          )}
          {stock.otherRemoved > 0 && (
            <p className="col-span-3 text-xs text-slate-500 sm:col-span-1">
              {stock.otherRemoved} removed by logged stock adjustments (for example an opening count).
            </p>
          )}
          <p className="col-span-3 text-xs text-slate-500 sm:col-span-1">Alert at {stock.inventory.lowStockThreshold} or fewer.</p>
        </dl>
      </div>

      {service && <QuickStockAdjuster stock={stock} unit={unit} service={service} />}
    </div>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: shows one medicine's stock, strips, estimated days remaining, and (for admins)
   a quick `-1 / +1 / +1 strip` stock adjuster that writes through `adjustInventory()` so every
   change hits `inventory`, `stock_adjustments`, and the immutable `audit_logs` trigger.
2. Runway highlight thresholds: amber when `< 7 days` left, red when `< 3 days` left, green otherwise.
3. Safety: `-1` is disabled at 0 and the RPC + database CHECK constraint also block negative stock.
*/
