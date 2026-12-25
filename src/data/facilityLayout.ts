import type { Floor } from "../types";
import { FLOORS } from "../types";

/**
 * FICTIONAL DEMONSTRATION FLOOR PLAN. Not an authorised building plan.
 * Each floor has a central corridor with rooms on both sides. Even room numbers are on the north side,
 * odd numbers on the south side. Residents are placed by matching their roomNumber to these rooms.
 */
export interface FloorPlan {
  floor: Floor;
  label: string;
  northRooms: string[];
  southRooms: string[];
}

export const PLAN_NOTE = "Fictional demonstration floor plan. Not an authorised building plan.";

const FLOOR_PREFIX: Record<Floor, string> = { Ground: "1", "1": "2", "2": "3" };
const FLOOR_LABEL: Record<Floor, string> = { Ground: "Ground floor", "1": "Floor 1", "2": "Floor 2" };
const ROOMS_PER_SIDE = 8;

export function floorLabel(floor: Floor): string {
  return FLOOR_LABEL[floor];
}

function buildPlan(floor: Floor): FloorPlan {
  const room = (n: number): string => `${FLOOR_PREFIX[floor]}${String(n).padStart(2, "0")}`;
  const northRooms: string[] = [];
  const southRooms: string[] = [];
  for (let k = 0; k < ROOMS_PER_SIDE; k += 1) {
    southRooms.push(room(k * 2 + 1));
    northRooms.push(room(k * 2 + 2));
  }
  return { floor, label: FLOOR_LABEL[floor], northRooms, southRooms };
}

export const FLOOR_PLANS: Record<Floor, FloorPlan> = {
  Ground: buildPlan("Ground"),
  "1": buildPlan("1"),
  "2": buildPlan("2")
};

/** All rooms on a floor in numeric order. */
export function roomsOnFloor(floor: Floor): string[] {
  const plan = FLOOR_PLANS[floor];
  return [...plan.northRooms, ...plan.southRooms].sort((a, b) => Number(a) - Number(b));
}

export const ALL_FLOORS: readonly Floor[] = FLOORS;

/*
Mentor Defense Sheet
1. Responsibility: the fictional building layout, kept apart from resident data. It lists which rooms exist
   on each floor and which side of the corridor they are on.
2. Why a separate file: the map is generated from this layout plus the residents' room numbers, so rooms are
   never hard-coded next to people. A vacant room is simply a room with no resident.
3. Explain it as: "Replacing this file with an authorised floor plan changes the map without touching the
   components."
*/
