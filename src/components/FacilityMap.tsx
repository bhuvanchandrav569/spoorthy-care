import { memo, useMemo } from "react";
import type { CSSProperties } from "react";
import type { CommandRow } from "../lib/commandCenter";
import { outcomeNote } from "../lib/commandCenter";
import { FLOOR_PLANS, PLAN_NOTE, floorLabel } from "../data/facilityLayout";
import type { Floor } from "../types";
import { FLOORS } from "../types";
import { ResidentAvatar } from "./ResidentAvatar";
import { ROW_STATUS_META, StatusBadge, StatusTag } from "./StatusBadge";

/** All floor-plan colours and sizes in one place. */
const STYLE = {
  building: "min-w-[58rem] rounded-md border-[3px] border-slate-500 bg-stone-100 shadow-inner",
  corridor: "relative flex items-center justify-center border-y border-stone-300 bg-stone-200/80",
  corridorLine: "pointer-events-none absolute inset-x-3 top-1/2 border-t border-dashed border-stone-400",
  corridorLabel: "relative bg-stone-200 px-2 text-[10px] font-semibold uppercase tracking-[0.3em] text-stone-500",
  room: "relative flex min-h-[6.75rem] flex-col border-2 transition-colors",
  vacant: "relative flex min-h-[6.75rem] flex-col items-center justify-center border-2 border-dashed border-slate-300 bg-stone-50 text-slate-400",
  door: "pointer-events-none absolute left-1/2 h-1.5 w-7 -translate-x-1/2 bg-stone-200",
  core: "flex flex-col items-center justify-center gap-1 border-slate-400 bg-stone-200/60 p-2 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-600",
  hatched:
    "bg-[repeating-linear-gradient(135deg,rgba(100,116,139,0.18)_0px,rgba(100,116,139,0.18)_2px,transparent_2px,transparent_7px)]"
} as const;

interface RoomBlockProps {
  roomNumber: string;
  occupants: readonly CommandRow[];
  /** true when none of the occupants match the current search and filters */
  dimmed: boolean;
  selectedId: string | null;
  /** north rooms have their door on the corridor side at the bottom, south rooms at the top */
  side: "north" | "south";
  onSelect: (residentId: string) => void;
}

function worstOf(occupants: readonly CommandRow[]): CommandRow {
  return occupants.reduce((worst, row) => (row.urgency < worst.urgency ? row : worst), occupants[0]);
}

/** Memoised: only re-renders when its own room data, dimming or selection changes. */
const RoomBlock = memo(function RoomBlock({ roomNumber, occupants, dimmed, selectedId, side, onSelect }: RoomBlockProps) {
  const doorClass = `${STYLE.door} ${side === "north" ? "-bottom-1" : "-top-1"}`;

  if (occupants.length === 0) {
    return (
      <div className={STYLE.vacant} role="group" aria-label={`Room ${roomNumber}, vacant`}>
        <span className="text-sm font-bold tabular-nums">{roomNumber}</span>
        <span className="text-[10px] uppercase tracking-wide">Vacant</span>
        <span className={doorClass} />
      </div>
    );
  }

  const status = worstOf(occupants).status;
  const meta = ROW_STATUS_META[status];

  return (
    <div
      role="group"
      aria-label={`Room ${roomNumber}, ${meta.label}`}
      className={`${STYLE.room} ${meta.room} ${dimmed ? "opacity-40" : ""}`}
    >
      <div className="flex items-center justify-between gap-1 px-2 pt-1.5">
        <span className="text-sm font-bold tabular-nums text-navy">{roomNumber}</span>
        <StatusTag status={status} />
      </div>

      <div className="flex flex-1 flex-col pb-1">
        {occupants.map((row) => {
          const { resident } = row.view;
          const selected = row.id === selectedId;
          const note = outcomeNote(row);
          const rowMeta = ROW_STATUS_META[row.status];
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelect(row.id)}
              aria-pressed={selected}
              aria-label={`${resident.name}, room ${roomNumber}, ${rowMeta.label}${note ? `, ${note}` : ""}`}
              className={`flex min-h-11 w-full flex-1 items-center gap-2 px-2 py-1 text-left hover:bg-white/70 ${
                selected ? "bg-white ring-2 ring-inset ring-navy" : ""
              }`}
            >
              <ResidentAvatar name={resident.name} avatarUrl={resident.avatarUrl} size="sm" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold leading-tight text-navy line-clamp-2">{resident.name}</span>
                {note && <span className="block text-[10px] font-semibold uppercase text-orange-800">{note}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <span className={doorClass} />
    </div>
  );
});

function Core({ title, children, className = "" }: { title: string; children?: string; className?: string }) {
  return (
    <div className={`${STYLE.core} ${className}`}>
      <span>{title}</span>
      {children && <span className="text-[10px] font-normal normal-case text-slate-500">{children}</span>}
    </div>
  );
}

interface FacilityMapProps {
  rows: readonly CommandRow[];
  matchingIds: ReadonlySet<string>;
  floor: Floor;
  onFloorChange: (floor: Floor) => void;
  selectedResidentId: string | null;
  onSelect: (residentId: string) => void;
}

const LEGEND_ORDER = ["overdue", "due", "recorded", "none"] as const;

/** One shared empty array, so vacant rooms keep a stable prop and memo can skip them. */
const NO_OCCUPANTS: readonly CommandRow[] = [];

export function FacilityMap({ rows, matchingIds, floor, onFloorChange, selectedResidentId, onSelect }: FacilityMapProps) {
  const plan = FLOOR_PLANS[floor];

  const byRoom = useMemo(() => {
    const map = new Map<string, CommandRow[]>();
    for (const row of rows) {
      if (row.view.resident.floor !== floor) continue;
      const key = row.view.resident.roomNumber;
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return map;
  }, [rows, floor]);

  const unplaced = useMemo(() => {
    const known = new Set([...plan.northRooms, ...plan.southRooms]);
    return rows.filter((row) => row.view.resident.floor === floor && !known.has(row.view.resident.roomNumber));
  }, [rows, floor, plan]);

  const overdueByFloor = useMemo(() => {
    const totals: Record<Floor, number> = { Ground: 0, "1": 0, "2": 0 };
    for (const row of rows) totals[row.view.resident.floor] += row.overdueCount;
    return totals;
  }, [rows]);

  const roomCount = plan.northRooms.length;
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `6rem repeat(${roomCount}, minmax(5.5rem, 1fr)) 7.5rem`,
    gridTemplateRows: "auto 3rem auto"
  };

  const renderRoom = (roomNumber: string, side: "north" | "south") => {
    const occupants = byRoom.get(roomNumber) ?? NO_OCCUPANTS;
    const dimmed = occupants.length > 0 && occupants.every((row) => !matchingIds.has(row.id));
    const selectedHere = occupants.find((row) => row.id === selectedResidentId)?.id ?? null;
    return (
      <RoomBlock
        key={roomNumber}
        roomNumber={roomNumber}
        occupants={occupants}
        dimmed={dimmed}
        selectedId={selectedHere}
        side={side}
        onSelect={onSelect}
      />
    );
  };

  return (
    <section aria-label="Facility map" className="rounded-xl border border-stone-300 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Choose floor" className="flex flex-wrap gap-2">
          {FLOORS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === floor}
              onClick={() => onFloorChange(item)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold ${
                item === floor ? "border-navy bg-navy text-white" : "border-stone-300 bg-white text-navy hover:bg-stone-50"
              }`}
            >
              {floorLabel(item)}
              {overdueByFloor[item] > 0 && (
                <span
                  className={`rounded-full px-2 text-xs font-bold ${item === floor ? "bg-white text-rose-700" : "bg-rose-100 text-rose-800"}`}
                  aria-label={`${overdueByFloor[item]} overdue doses`}
                >
                  {overdueByFloor[item]}
                </span>
              )}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{PLAN_NOTE}</p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600" aria-label="Legend">
        <span className="font-semibold text-navy">Legend</span>
        {LEGEND_ORDER.map((status) => (
          <StatusBadge key={status} status={status} label={status === "recorded" ? "All recorded" : undefined} />
        ))}
        <span>Refused and skipped doses show their own label and are never counted as given.</span>
      </div>

      <div className="mt-4 overflow-x-auto pb-2">
        <div className={STYLE.building} style={gridStyle}>
          <div className={`${STYLE.core} border-r-2 ${STYLE.hatched}`} style={{ gridColumn: 1, gridRow: "1 / 4" }}>
            <span>Stairs</span>
            <span className="mt-2 rounded border border-slate-400 bg-white px-2 py-1 text-[10px]">Lift</span>
          </div>

          {plan.northRooms.map((room, index) => (
            <div key={room} style={{ gridColumn: index + 2, gridRow: 1 }} className="border-b-2 border-slate-500">
              {renderRoom(room, "north")}
            </div>
          ))}

          <div className={STYLE.corridor} style={{ gridColumn: `2 / ${roomCount + 2}`, gridRow: 2 }}>
            <span className={STYLE.corridorLine} />
            <span className={STYLE.corridorLabel}>Corridor</span>
          </div>

          {plan.southRooms.map((room, index) => (
            <div key={room} style={{ gridColumn: index + 2, gridRow: 3 }} className="border-t-2 border-slate-500">
              {renderRoom(room, "south")}
            </div>
          ))}

          <div className="flex flex-col border-l-2 border-slate-500" style={{ gridColumn: roomCount + 2, gridRow: "1 / 4" }}>
            <Core title="Nurse station" className="flex-1 bg-teal-50 text-teal-900">
              Medication rounds start here
            </Core>
            <Core title="Medicine room" className="flex-1 border-t-2" />
          </div>
        </div>
      </div>

      {unplaced.length > 0 && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <p className="font-semibold">Residents in rooms that are not on this floor plan</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {unplaced.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => onSelect(row.id)}
                className="min-h-11 rounded-lg border border-amber-300 bg-white px-3 text-left text-navy"
              >
                {row.view.resident.name} · Room {row.view.resident.roomNumber}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: a top-down floor plan. It receives the status rows and the selected resident ID; it holds no
   data of its own. Clicking a room calls onSelect(residentId), which the Dashboard Shell turns into the drawer.
2. Layout strategy: ONE CSS Grid. Columns = stairs/lift core, N room columns, nurse-station core. Rows = north
   rooms, a 3rem corridor, south rooms. The two cores span all three rows (gridRow "1 / 4") and the corridor
   spans the room columns, so the corridor visibly runs between two rows of rooms, like a real building. Thick
   outer walls, door gaps on the corridor side and a hatched stair block make it read as a plan, not tiles.
   Rooms come from data/facilityLayout.ts and residents are matched by room number, so vacant rooms and
   unplaced residents are handled instead of hidden. On narrow screens the plan scrolls horizontally.
3. Performance: RoomBlock is wrapped in React.memo and receives only primitives and stable arrays (occupants
   come from a useMemo keyed on rows and floor). Typing in the search box changes only the boolean `dimmed` of
   rooms whose match changes, so the other rooms do not re-render.
*/
