import { memo, useMemo, useState } from "react";
import type { CommandRow, SortDirection, SortKey } from "../lib/commandCenter";
import { outcomeNote, slotTiming, sortRows } from "../lib/commandCenter";
import { floorLabel } from "../data/facilityLayout";
import type { Gender } from "../types";
import { ResidentAvatar } from "./ResidentAvatar";
import { ROW_STATUS_META, StatusBadge } from "./StatusBadge";

const GENDER_SHORT: Record<Gender, string> = { male: "M", female: "F" };

const STYLE = {
  wrapper: "max-h-[calc(100vh-19rem)] min-h-[16rem] overflow-auto rounded-xl border border-stone-300 bg-white",
  table: "w-full min-w-[58rem] border-collapse text-left text-sm",
  head: "sticky top-0 z-10 bg-stone-100 text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[0_1px_0_rgb(214,211,209)]",
  th: "px-3 py-2.5",
  cell: "px-3 py-2 align-middle",
  action:
    "min-h-11 rounded-lg border border-teal-700 bg-white px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50"
} as const;

const ACCENT: Record<CommandRow["status"], string> = {
  overdue: "border-l-rose-500",
  due: "border-l-amber-500",
  recorded: "border-l-emerald-600",
  none: "border-l-transparent"
};

interface RowProps {
  row: CommandRow;
  selected: boolean;
  onSelect: (residentId: string) => void;
}

/** Memoised: a row re-renders only if its own data or selected state changes. */
const ResidentRow = memo(function ResidentRow({ row, selected, onSelect }: RowProps) {
  const { resident } = row.view;
  const note = outcomeNote(row);
  const next = row.next;
  const medicationCount = row.view.records.length;

  return (
    <tr
      onClick={() => onSelect(row.id)}
      className={`cursor-pointer border-b border-stone-200 border-l-4 ${ACCENT[row.status]} ${
        selected ? "bg-teal-50" : "hover:bg-stone-50"
      }`}
    >
      <td className={STYLE.cell}>
        <div className="flex items-center gap-3">
          <ResidentAvatar name={resident.name} avatarUrl={resident.avatarUrl} size="md" />
          <div className="min-w-0">
            <p className="font-semibold text-navy">{resident.name}</p>
            <p className="text-xs text-slate-500">
              {resident.age} yrs · {GENDER_SHORT[resident.gender]}
            </p>
          </div>
        </div>
      </td>
      <td className={`${STYLE.cell} whitespace-nowrap`}>
        <p className="font-semibold tabular-nums text-navy">{resident.roomNumber}</p>
        <p className="text-xs text-slate-500">{floorLabel(resident.floor)}</p>
      </td>
      <td className={`${STYLE.cell} max-w-[13rem] text-slate-700`}>{resident.medicalCondition}</td>
      <td className={`${STYLE.cell} min-w-[13rem]`}>
        {next ? (
          <>
            <p className="font-semibold text-navy">
              {next.medicationName} {next.strength}
              <span className="ml-2 font-normal tabular-nums text-slate-600">{next.time}</span>
            </p>
            <p className="text-xs text-slate-500">{slotTiming(next)}</p>
          </>
        ) : (
          <p className="text-slate-500">{medicationCount === 0 ? "No active medication" : "No more doses today"}</p>
        )}
      </td>
      <td className={`${STYLE.cell} whitespace-nowrap`}>
        <div className="flex flex-col gap-0.5 text-xs">
          <span className={row.dueCount > 0 ? "font-semibold text-amber-900" : "text-slate-400"}>Due {row.dueCount}</span>
          <span className={row.overdueCount > 0 ? "font-semibold text-rose-800" : "text-slate-400"}>
            Overdue {row.overdueCount}
          </span>
        </div>
      </td>
      <td className={STYLE.cell}>
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={row.status} label={medicationCount === 0 ? "No medication" : undefined} />
          {note && <span className="text-[11px] font-semibold uppercase text-orange-800">{note}</span>}
        </div>
      </td>
      <td className={`${STYLE.cell} text-right`}>
        <button
          type="button"
          onClick={() => onSelect(row.id)}
          aria-pressed={selected}
          aria-label={`Open medication details for ${resident.name}, room ${resident.roomNumber}, ${ROW_STATUS_META[row.status].label}`}
          className={STYLE.action}
        >
          Open
        </button>
      </td>
    </tr>
  );
});

function SortHeader({
  label,
  sortKey,
  active,
  direction,
  onSort
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  direction: SortDirection;
  onSort: (key: SortKey) => void;
}) {
  const isActive = active === sortKey;
  return (
    <th
      scope="col"
      className={STYLE.th}
      aria-sort={isActive ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex min-h-9 items-center gap-1 uppercase tracking-wide hover:text-navy"
      >
        {label}
        <span aria-hidden="true" className={isActive ? "text-navy" : "text-slate-300"}>
          {isActive && direction === "desc" ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
}

interface ResidentTableProps {
  rows: readonly CommandRow[];
  selectedResidentId: string | null;
  onSelect: (residentId: string) => void;
}

export function ResidentTable({ rows, selectedResidentId, onSelect }: ResidentTableProps) {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "room", direction: "asc" });

  const sorted = useMemo(() => sortRows(rows, sort.key, sort.direction), [rows, sort]);

  const handleSort = (key: SortKey): void => {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" }
    );
  };

  return (
    <section aria-label="Resident table">
      <div className={STYLE.wrapper} tabIndex={0}>
        <table className={STYLE.table}>
          <caption className="sr-only">
            Residents with their room, condition, next medication, due and overdue doses and status. Scroll
            horizontally on small screens.
          </caption>
          <thead className={STYLE.head}>
            <tr>
              <SortHeader label="Resident" sortKey="name" active={sort.key} direction={sort.direction} onSort={handleSort} />
              <SortHeader label="Room" sortKey="room" active={sort.key} direction={sort.direction} onSort={handleSort} />
              <th scope="col" className={STYLE.th}>Condition</th>
              <th scope="col" className={STYLE.th}>Next medication</th>
              <th scope="col" className={STYLE.th}>Due / overdue</th>
              <SortHeader label="Status" sortKey="urgency" active={sort.key} direction={sort.direction} onSort={handleSort} />
              <th scope="col" className={`${STYLE.th} text-right`}>Action</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <ResidentRow key={row.id} row={row} selected={row.id === selectedResidentId} onSelect={onSelect} />
            ))}
          </tbody>
        </table>

        {sorted.length === 0 && (
          <p className="px-6 py-12 text-center text-slate-600">No residents match the current search and filters.</p>
        )}
      </div>
    </section>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: a compact, scannable table of residents. It receives already-filtered rows and the selected
   ID; clicking a row or its Open button calls onSelect(residentId). It owns only its sort state.
2. Why this layout: one line per resident with the facts a nurse scans (who, where, what is next, how many are
   due or overdue, status) so 40+ residents fit on screen. Status is a text badge with an icon, plus a coloured
   left edge as reinforcement. The sticky header and horizontal scroll keep columns usable on small screens.
3. Performance: ResidentRow is wrapped in React.memo and rows are stable objects from the shell's useMemo, so
   typing in the search box only mounts or unmounts the rows whose match changed; sorting uses useMemo too.
*/
