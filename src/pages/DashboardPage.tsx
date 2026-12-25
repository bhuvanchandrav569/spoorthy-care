import { Info, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { AuditTrailModal } from "../components/AuditTrailModal";
import { FacilityMap } from "../components/FacilityMap";
import { MedicationDrawer } from "../components/MedicationDrawer";
import { ResidentTable } from "../components/ResidentTable";
import { floorLabel } from "../data/facilityLayout";
import { useDatabase } from "../hooks/useDatabase";
import type { CommandFilters, RowStatus } from "../lib/commandCenter";
import { buildCommandRows, filterRows, summarizeRows } from "../lib/commandCenter";
import { buildResidentViews, computeSummary } from "../lib/dashboard";
import { ROLE_LABEL } from "../lib/permissions";
import { buildScheduledAt, facilityDate, facilityTime } from "../lib/time";
import type { IMedicationService } from "../services/IMedicationService";
import type { Floor, MedicationDatabase } from "../types";
import { FLOORS } from "../types";

type ViewMode = "table" | "map";
type StatusFilter = RowStatus | "all";

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "overdue", label: "Overdue" },
  { value: "due", label: "Due" },
  { value: "recorded", label: "All recorded" },
  { value: "none", label: "None due" }
];

/** Preset times for the demo clock. They only change what the status colours consider "now". */
const DEMO_TIMES = ["07:30", "08:10", "08:45", "09:30", "12:00", "20:15", "21:30"] as const;
const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

const dateFormatter = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full" });

const CONTROL =
  "min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-navy shadow-sm focus:border-teal-700";

/** "live" follows the real clock (checked every 30 s, updated only when the minute changes). */
function useNow(clock: string): Date {
  const [liveNow, setLiveNow] = useState(() => new Date());

  useEffect(() => {
    if (clock !== "live") return;
    const tick = (): void =>
      setLiveNow((previous) => {
        const next = new Date();
        return Math.floor(next.getTime() / 60_000) === Math.floor(previous.getTime() / 60_000) ? previous : next;
      });
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [clock]);

  return useMemo(
    () => (clock === "live" ? liveNow : new Date(buildScheduledAt(facilityDate(liveNow), clock))),
    [clock, liveNow]
  );
}

function PageShell({ shifted, headerExtra, children }: { shifted: boolean; headerExtra?: ReactNode; children: ReactNode }) {
  return (
    <div className={`min-h-screen bg-ivory text-navy transition-[margin] duration-200 ${shifted ? "lg:mr-[32rem]" : ""}`}>
      <header className="border-b border-stone-300 bg-white">
        <div className="mx-auto flex max-w-[96rem] flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">Spoorthy Care</p>
            <h1 className="text-2xl font-semibold tracking-tight">Nurse command center</h1>
            <p className="text-sm text-slate-600">
              Spoorthy Old Age Home · Ground, Floor 1, Floor 2{IS_DEMO_MODE ? " · demonstration data" : ""}
            </p>
          </div>
          {headerExtra}
        </div>
      </header>
      <main className="mx-auto max-w-[96rem] px-4 py-4 sm:px-6">{children}</main>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: "alert" | "warn" }) {
  const toneClass =
    tone === "alert" && value > 0
      ? "border-rose-300 bg-rose-50"
      : tone === "warn" && value > 0
        ? "border-amber-300 bg-amber-50"
        : "border-stone-300 bg-white";
  return (
    <div className={`flex items-baseline gap-2 rounded-lg border px-4 py-2 ${toneClass}`}>
      <span className="text-2xl font-semibold tabular-nums">{value.toLocaleString("en-IN")}</span>
      <span className="text-sm text-slate-600">{label}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading command center" className="space-y-4">
      <div className="h-12 animate-pulse rounded-lg bg-stone-200" />
      <div className="h-[28rem] animate-pulse rounded-xl bg-stone-200/70" />
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-8 max-w-xl rounded-xl border border-rose-200 bg-white p-8">
      <h2 className="text-xl font-semibold text-rose-700">The command center could not load</h2>
      <p className="mt-3 text-sm text-slate-700">{message}</p>
      <p className="mt-2 text-xs text-slate-500">Saved data was not changed.</p>
      <button type="button" onClick={onRetry} className="mt-5 min-h-12 rounded-lg bg-navy px-5 font-semibold text-white">
        Try again
      </button>
    </div>
  );
}

function Dashboard({ database, service }: { database: MedicationDatabase; service: IMedicationService }) {
  // State that must survive switching views is held here, in the shell, never in Map, Table or Drawer.
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [floorFilter, setFloorFilter] = useState<Floor | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [mapFloor, setMapFloor] = useState<Floor>("Ground");
  const [clock, setClock] = useState("live");
  const { currentUser, logout, can } = useAuth();
  const [auditOpen, setAuditOpen] = useState(false);

  const simulated = IS_DEMO_MODE && clock !== "live";
  const effectiveClock = IS_DEMO_MODE ? clock : "live";
  const now = useNow(effectiveClock);
  const deferredQuery = useDeferredValue(query);

  const views = useMemo(() => buildResidentViews(database), [database]);
  const rows = useMemo(() => buildCommandRows(views, database.doseLogs, now), [views, database.doseLogs, now]);
  const summary = useMemo(() => summarizeRows(rows), [rows]);
  const lowStock = useMemo(() => computeSummary(database, views).lowStock.length, [database, views]);

  const filters = useMemo<CommandFilters>(
    () => ({ query: deferredQuery, floor: floorFilter, status: statusFilter }),
    [deferredQuery, floorFilter, statusFilter]
  );
  const filteredRows = useMemo(() => filterRows(rows, filters), [rows, filters]);
  const matchingIds = useMemo(() => new Set(filteredRows.map((row) => row.id)), [filteredRows]);

  const selectedRow = useMemo(
    () => (selectedResidentId === null ? null : (rows.find((row) => row.id === selectedResidentId) ?? null)),
    [rows, selectedResidentId]
  );

  const handleSelect = useCallback(
    (residentId: string): void => {
      setSelectedResidentId(residentId);
      const row = rows.find((item) => item.id === residentId);
      if (row) setMapFloor(row.view.resident.floor); // so the map opens on the selected resident's floor
    },
    [rows]
  );
  const handleClose = useCallback((): void => setSelectedResidentId(null), []);

  const handleFloorFilter = (value: Floor | "all"): void => {
    setFloorFilter(value);
    if (value !== "all") setMapFloor(value);
  };
  const handleMapFloor = (floor: Floor): void => {
    setMapFloor(floor);
    if (floorFilter !== "all") setFloorFilter(floor);
  };

  const filtersActive = query !== "" || floorFilter !== "all" || statusFilter !== "all";
  const clearFilters = (): void => {
    setQuery("");
    setFloorFilter("all");
    setStatusFilter("all");
  };

  const clockControl = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <p className="text-slate-600">
        {dateFormatter.format(now)} ·{" "}
        <span className="font-semibold tabular-nums text-navy">{facilityTime(now)}</span>
        {simulated && <span className="ml-1 rounded bg-violet-100 px-1.5 text-xs font-semibold text-violet-900">simulated</span>}
      </p>
      {IS_DEMO_MODE && (
        <div className="flex items-center gap-2">
          <label htmlFor="demo-clock" className="text-xs font-semibold text-slate-600">
            Demo clock
          </label>
          <select
            id="demo-clock"
            value={clock}
            onChange={(event) => setClock(event.target.value)}
            className="min-h-11 rounded-lg border border-stone-300 bg-white px-2 text-sm"
          >
            <option value="live">Live time</option>
            {DEMO_TIMES.map((time) => (
              <option key={time} value={time}>
                {time}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );

  const userControl = currentUser && (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <p
        title={`Staff ID: ${currentUser.id}`}
        className="rounded-lg bg-stone-50 px-3 py-1.5 text-slate-700 ring-1 ring-stone-200"
      >
        <span className="font-semibold text-navy">{currentUser.name}</span> · {ROLE_LABEL[currentUser.role]}
      </p>
      {can("audit:view") && (
        <button
          type="button"
          onClick={() => setAuditOpen(true)}
          className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold text-teal-800 hover:bg-teal-50"
        >
          Audit trail
        </button>
      )}
      <button
        type="button"
        onClick={logout}
        className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold text-navy hover:bg-stone-50"
      >
        Sign out
      </button>
    </div>
  );

  return (
    <PageShell
      shifted={selectedRow !== null}
      headerExtra={
        <div className="flex flex-col items-start gap-2 sm:items-end">
          {userControl}
          {clockControl}
        </div>
      }
    >
      <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Fictional residents, conditions, medicines and floor plan. Not for real medication administration without
          verification.{" "}
          {simulated
            ? "The demo clock changes only the status colours; recorded doses still use the real time."
            : "Statuses follow the real clock. Record a dose to see its status change."}
        </span>
      </p>

      <section aria-label="Summary" className="flex flex-wrap gap-2">
        <Metric label="residents" value={summary.residents} />
        <Metric label="pending doses" value={summary.dueDoses} tone="warn" />
        <Metric label="overdue doses" value={summary.overdueDoses} tone="alert" />
        <Metric label="low-stock medicines" value={lowStock} tone="warn" />
      </section>

      <section aria-label="Search and filters" className="mt-3 rounded-xl border border-stone-300 bg-white p-3">
        <div className="grid gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="relative">
            <label htmlFor="resident-search" className="sr-only">
              Search by resident name or room
            </label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-teal-700" aria-hidden="true" />
            <input
              id="resident-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search resident name or room number"
              className={`${CONTROL} pl-10`}
            />
          </div>

          <div>
            <label htmlFor="floor-filter" className="sr-only">
              Filter by floor
            </label>
            <select
              id="floor-filter"
              value={floorFilter}
              onChange={(event) => {
                const match = FLOORS.find((floor) => floor === event.target.value);
                handleFloorFilter(match ?? "all");
              }}
              className={CONTROL}
            >
              <option value="all">All floors</option>
              {FLOORS.map((floor) => (
                <option key={floor} value={floor}>
                  {floorLabel(floor)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="status-filter" className="sr-only">
              Filter by medication status
            </label>
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(event) => {
                const match = STATUS_OPTIONS.find((option) => option.value === event.target.value);
                setStatusFilter(match ? match.value : "all");
              }}
              className={CONTROL}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div role="group" aria-label="View mode" className="flex rounded-lg border border-stone-300 bg-stone-100 p-1">
            {(["table", "map"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className={`min-h-11 flex-1 rounded-md px-4 text-sm font-semibold ${
                  viewMode === mode ? "bg-teal-700 text-white shadow" : "text-navy hover:bg-white"
                }`}
              >
                {mode === "table" ? "Table View" : "Map View"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-600" aria-live="polite">
            Showing {filteredRows.length} of {rows.length} residents
            {viewMode === "map" && filtersActive ? " (others are dimmed on the map)" : ""}
          </p>
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-300 px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </section>

      <div className="mt-3">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center text-slate-600">
            There are no active residents yet.
          </p>
        ) : viewMode === "table" ? (
          <ResidentTable rows={filteredRows} selectedResidentId={selectedResidentId} onSelect={handleSelect} />
        ) : (
          <FacilityMap
            rows={rows}
            matchingIds={matchingIds}
            floor={mapFloor}
            onFloorChange={handleMapFloor}
            selectedResidentId={selectedResidentId}
            onSelect={handleSelect}
          />
        )}
      </div>

      {viewMode === "table" && <p className="mt-2 text-xs text-slate-500">Fictional demonstration residents. Not an authorised record.</p>}

      {selectedRow && <MedicationDrawer row={selectedRow} service={service} onClose={handleClose} />}
      {auditOpen && <AuditTrailModal onClose={() => setAuditOpen(false)} />}
    </PageShell>
  );
}

export function DashboardPage({ service }: { service: IMedicationService }) {
  const { state, retry } = useDatabase(service);

  if (state.status === "loading") {
    return (
      <PageShell shifted={false}>
        <LoadingState />
      </PageShell>
    );
  }
  if (state.status === "error") {
    return (
      <PageShell shifted={false}>
        <ErrorState message={state.message} onRetry={retry} />
      </PageShell>
    );
  }
  return <Dashboard database={state.database} service={service} />;
}

/*
Mentor Defense Sheet
1. How selectedResidentId flows. It lives ONLY here, in the Dashboard Shell (useState), together with viewMode
   and the filters. The Table and the Map each receive `selectedResidentId` (to highlight) and ONE callback,
   `onSelect` (handleSelect), and call it with a resident ID. The shell stores the ID, finds that resident's
   row, and renders MedicationDrawer with it. The drawer calls `onClose` to clear it. Switching between Table
   and Map only changes viewMode, so the ID, and therefore the open drawer, is untouched. If the resident
   disappears from the data, the lookup returns null and the drawer simply closes.
2. Data flow. service snapshot -> buildResidentViews -> buildCommandRows (adds today's dose slots and the
   red/amber/green status from the clock and the dose logs) -> filterRows. Map, Table, Drawer and the summary
   metrics all read these same rows, so they cannot disagree. A dose action calls the service, the service
   notifies, useDatabase reloads, and the rows are rebuilt.
3. Performance. buildCommandRows, filtering and sorting are inside useMemo. The search text goes through
   useDeferredValue so typing stays responsive. ResidentRow and RoomBlock are React.memo, and handleSelect is
   a useCallback, so a keystroke re-renders only the rows or rooms whose visibility changed, not all 42.
4. Core explanation: "This pivot reduces nursing cognitive load by prioritizing spatial awareness and high data
   density, while reserving detailed medication graphics for focused, single-patient interactions." The table
   is for fast scanning, the map adds where-in-the-building awareness, and the drawer holds the detailed actions
   so the main screen stays uncluttered.
*/
