import { buildOccurrenceId, buildScheduledAt, facilityDate, facilityTime } from "../lib/time";
import type {
  DoseLog,
  DoseOutcome,
  Floor,
  Gender,
  LocalDate,
  Medication,
  MedicationDatabase,
  Prescription,
  Resident
} from "../types";
import { FLOORS } from "../types";
import { roomsOnFloor } from "./facilityLayout";

/**
 * FICTIONAL DEMONSTRATION DATA. No real person, condition or prescription.
 * It is written to storage once, on first run, and never regenerated.
 */

const DEMO_STAFF = "demo-nurse";
const SEEDED_AT = "2026-10-01T02:30:00.000Z";
const ADMITTED_AT = "2026-09-01T03:30:00.000Z";
const START = "2026-09-01";

/* ---------- Medicines (shared catalogue) ---------- */

const medications: Medication[] = [
  { id: "med-001", name: "Amlodipine", strength: "5 mg", form: "tablet", pillLook: "round-white", instructions: "Follow the verified prescription." },
  { id: "med-002", name: "Telmisartan", strength: "40 mg", form: "tablet", pillLook: "capsule-blue", instructions: "Follow the verified prescription." },
  { id: "med-003", name: "Metformin", strength: "500 mg", form: "tablet", pillLook: "oval-peach", instructions: "Follow the verified prescription." },
  { id: "med-004", name: "Paracetamol", strength: "500 mg", form: "tablet", pillLook: "oval-white", instructions: "Follow the verified prescription." },
  { id: "med-005", name: "Atorvastatin", strength: "10 mg", form: "tablet", pillLook: "round-peach", instructions: "Follow the verified prescription." }
];

/* ---------- The first five residents (with the dose history that explains their stock) ---------- */

const residents: Resident[] = [
  { id: "res-001", name: "Ramachandra Iyer", age: 78, gender: "male", medicalCondition: "Hypertension", floor: "Ground", roomNumber: "101", status: "active", createdAt: ADMITTED_AT },
  { id: "res-002", name: "Lakshmi Devi", age: 74, gender: "female", medicalCondition: "Hypertension", floor: "Ground", roomNumber: "102", status: "active", createdAt: ADMITTED_AT },
  { id: "res-003", name: "Venkatesh Gowda", age: 81, gender: "male", medicalCondition: "Type 2 diabetes", floor: "1", roomNumber: "201", status: "active", createdAt: ADMITTED_AT },
  { id: "res-004", name: "Savitramma Hegde", age: 69, gender: "female", medicalCondition: "Osteoarthritis", floor: "1", roomNumber: "202", status: "active", createdAt: ADMITTED_AT },
  { id: "res-005", name: "Krishnamurthy Rao", age: 84, gender: "male", medicalCondition: "Hypertension and high cholesterol", floor: "2", roomNumber: "301", status: "active", createdAt: ADMITTED_AT }
];

const prescriptions: Prescription[] = [
  { id: "rx-001", residentId: "res-001", medicationId: "med-001", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["08:00"], startDate: START, active: true },
  { id: "rx-002", residentId: "res-002", medicationId: "med-002", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["08:00"], startDate: START, active: true },
  { id: "rx-003", residentId: "res-003", medicationId: "med-003", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["08:00", "20:00"], startDate: START, active: true },
  { id: "rx-004", residentId: "res-004", medicationId: "med-004", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["09:00"], startDate: START, active: true },
  { id: "rx-005", residentId: "res-005", medicationId: "med-001", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["08:00"], startDate: START, active: true },
  { id: "rx-006", residentId: "res-005", medicationId: "med-005", doseQuantity: 1, doseUnit: "tablet", scheduledTimes: ["21:00"], startDate: START, active: true }
];

/* ---------- 37 more residents, generated deterministically (the same people every first run) ---------- */

type Plan = "htn" | "dm" | "oa" | "htnChol" | "chol" | "htnDm" | "none";

const PLAN_CONDITION: Record<Plan, string> = {
  htn: "Hypertension",
  dm: "Type 2 diabetes",
  oa: "Osteoarthritis",
  htnChol: "Hypertension and high cholesterol",
  chol: "High cholesterol",
  htnDm: "Hypertension and type 2 diabetes",
  none: "Mild memory loss (supportive care only)"
};

const PLAN_ORDER: Plan[] = ["htn", "dm", "oa", "htnChol", "htn", "dm", "chol", "htnDm", "oa", "none"];

const MALE_ROSTER: Array<[string, number]> = [
  ["Gopalakrishna Shetty", 79], ["Narasimha Murthy", 83], ["Basavaraj Patil", 71], ["Mohan Kumar", 76],
  ["Subramanya Bhat", 85], ["Shivanna Gowda", 68], ["Raghunath Pai", 80], ["Dattatreya Kulkarni", 74],
  ["Chandrashekar Reddy", 77], ["Thimmaiah Naik", 82], ["Srinivasa Rao", 70], ["Abdul Rahim Khan", 73],
  ["Jayaram Menon", 81], ["Padmanabha Acharya", 69], ["Venugopal Nair", 78], ["Siddappa Hiremath", 84],
  ["Mahadevappa Angadi", 75], ["Kodandaram Setty", 72]
];

const FEMALE_ROSTER: Array<[string, number]> = [
  ["Gangamma Naik", 76], ["Sharada Bhat", 80], ["Rukmini Devi", 83], ["Padmavathi Rao", 72],
  ["Annapurna Shetty", 78], ["Kamalamma Gowda", 85], ["Vimala Kulkarni", 69], ["Janaki Iyengar", 81],
  ["Yashodhamma Patil", 74], ["Susheelamma Reddy", 77], ["Nagaratna Hegde", 70], ["Girija Menon", 79],
  ["Meenakshi Pillai", 73], ["Radhamma Naik", 84], ["Shantha Kumari", 71], ["Bhagirathi Rao", 76],
  ["Sarojamma Shetty", 82], ["Revathi Nair", 68], ["Fatima Begum", 75]
];

/** Rooms left empty on purpose, so the map shows vacant rooms. */
const VACANT_ROOMS = new Set(["108", "115", "210", "216", "309", "316"]);

function plannedPrescriptions(plan: Plan, index: number): Array<[string, string[]]> {
  const amlodipineTime = ["08:00", "09:00", "10:00"][index % 3];
  const paracetamolTime = index % 2 === 0 ? "09:00" : "14:00";
  switch (plan) {
    case "htn": return [["med-001", [amlodipineTime]]];
    case "dm": return [["med-003", ["08:00", "20:00"]]];
    case "oa": return [["med-004", [paracetamolTime]]];
    case "htnChol": return [["med-001", [amlodipineTime]], ["med-005", ["21:00"]]];
    case "chol": return [["med-005", ["21:00"]]];
    case "htnDm": return [["med-001", [amlodipineTime]], ["med-003", ["08:00", "20:00"]]];
    case "none": return [];
  }
}

function addGeneratedResidents(): void {
  const takenRooms = new Set(residents.map((r) => r.roomNumber));
  const freeRooms: Array<{ floor: Floor; room: string }> = [];
  for (const floor of FLOORS) {
    for (const room of roomsOnFloor(floor)) {
      if (!takenRooms.has(room) && !VACANT_ROOMS.has(room)) freeRooms.push({ floor, room });
    }
  }

  const people: Array<{ name: string; age: number; gender: Gender }> = [];
  for (let i = 0; i < Math.max(MALE_ROSTER.length, FEMALE_ROSTER.length); i += 1) {
    const male = MALE_ROSTER[i];
    const female = FEMALE_ROSTER[i];
    if (female) people.push({ name: female[0], age: female[1], gender: "female" });
    if (male) people.push({ name: male[0], age: male[1], gender: "male" });
  }

  let rxNumber = prescriptions.length + 1;
  people.slice(0, freeRooms.length).forEach((person, index) => {
    const place = freeRooms[index];
    const plan = PLAN_ORDER[index % PLAN_ORDER.length];
    const id = `res-${String(residents.length + 1).padStart(3, "0")}`;

    residents.push({
      id,
      name: person.name,
      age: person.age,
      gender: person.gender,
      medicalCondition: PLAN_CONDITION[plan],
      floor: place.floor,
      roomNumber: place.room,
      status: "active",
      createdAt: ADMITTED_AT
    });

    for (const [medicationId, times] of plannedPrescriptions(plan, index)) {
      prescriptions.push({
        id: `rx-${String(rxNumber).padStart(3, "0")}`,
        residentId: id,
        medicationId,
        doseQuantity: 1,
        doseUnit: "tablet",
        scheduledTimes: times,
        startDate: START,
        active: true
      });
      rxNumber += 1;
    }
  });
}

addGeneratedResidents();

/* ---------- Dose history for the first five residents ---------- */

function october(day: number): LocalDate {
  return `2026-10-${String(day).padStart(2, "0")}`;
}

function octoberRange(from: number, to: number): LocalDate[] {
  const days: LocalDate[] = [];
  for (let day = from; day <= to; day += 1) days.push(october(day));
  return days;
}

let logCounter = 0;

function seedDose(
  prescriptionId: string,
  localDate: LocalDate,
  scheduledTime: string,
  outcome: DoseOutcome = "administered",
  reason?: string
): DoseLog {
  const prescription = prescriptions.find((item) => item.id === prescriptionId);
  if (!prescription) throw new Error(`Seed prescription ${prescriptionId} is missing.`);

  logCounter += 1;
  const scheduledAt = buildScheduledAt(localDate, scheduledTime);

  return {
    id: `log-seed-${String(logCounter).padStart(3, "0")}`,
    scheduledDoseOccurrenceId: buildOccurrenceId(prescriptionId, localDate, scheduledTime),
    prescriptionId,
    residentId: prescription.residentId,
    medicationId: prescription.medicationId,
    outcome,
    localDate,
    scheduledTime,
    scheduledAt,
    actualTimestamp: new Date(Date.parse(scheduledAt) + 5 * 60_000).toISOString(),
    quantityRecorded: outcome === "administered" ? prescription.doseQuantity : 0,
    unit: prescription.doseUnit,
    staffId: DEMO_STAFF,
    ...(reason ? { reason } : {})
  };
}

const doseLogs: DoseLog[] = [
  ...octoberRange(10, 14).map((day) => seedDose("rx-001", day, "08:00")),
  ...octoberRange(12, 14).map((day) => seedDose("rx-005", day, "08:00")),
  ...octoberRange(9, 14).map((day) => seedDose("rx-002", day, "08:00")),
  seedDose("rx-003", october(10), "20:00", "refused", "Refused"),
  ...octoberRange(11, 14).flatMap((day) => [seedDose("rx-003", day, "08:00"), seedDose("rx-003", day, "20:00")]),
  ...octoberRange(10, 14).map((day) => seedDose("rx-006", day, "21:00"))
];

/* ---------- Today's rounds, recorded up to the moment the data is first created ---------- */

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * So the first screen looks like a real shift rather than a wall of red, doses whose time has already passed are
 * recorded in a fixed pattern: most given, a few refused or skipped, and a few left unrecorded (those become due
 * or overdue). Doses still in the future are not recorded. Nothing here is random: the same rule gives the same
 * pattern. It runs once, when storage is first created; after that the nurse's own records are what count.
 */
function addTodaysRounds(now: Date): void {
  const today = facilityDate(now);
  const nowMinutes = minutesOf(facilityTime(now));
  const taken = new Set(doseLogs.map((log) => log.scheduledDoseOccurrenceId));

  prescriptions.forEach((prescription, index) => {
    prescription.scheduledTimes.forEach((time, timeIndex) => {
      const slotMinutes = minutesOf(time);
      if (slotMinutes >= nowMinutes) return;
      if (taken.has(buildOccurrenceId(prescription.id, today, time))) return;

      const pattern = (index * 11 + timeIndex * 7 + 3) % 25;
      if (pattern >= 22) return; // left unrecorded
      const outcome: DoseOutcome = pattern < 20 ? "administered" : pattern === 20 ? "refused" : "skipped";
      const log = seedDose(prescription.id, today, time, outcome, outcome === "refused" ? "Refused by resident" : outcome === "skipped" ? "Sleeping" : undefined);
      const recordedAt = Math.min(Date.parse(log.scheduledAt) + (5 + (pattern % 12)) * 60_000, now.getTime());
      doseLogs.push({ ...log, actualTimestamp: new Date(recordedAt).toISOString() });
    });
  });
}

addTodaysRounds(new Date());

/**
 * Stock rule (enforced by the validator): initial quantity + adjustments - administered doses = remaining.
 * Remaining counts are chosen for the demo (Telmisartan is deliberately low); the initial quantity is then
 * computed from the dose logs above, so the arithmetic always holds.
 */
const STOCK: Record<string, { remaining: number; threshold: number }> = {
  "med-001": { remaining: 260, threshold: 40 },
  "med-002": { remaining: 4, threshold: 5 },
  "med-003": { remaining: 350, threshold: 60 },
  "med-004": { remaining: 190, threshold: 30 },
  "med-005": { remaining: 280, threshold: 40 }
};

function administeredCount(medicationId: string): number {
  return doseLogs
    .filter((log) => log.medicationId === medicationId && log.outcome === "administered")
    .reduce((sum, log) => sum + log.quantityRecorded, 0);
}

export const seedData: MedicationDatabase = {
  schemaVersion: 2,
  residents,
  medications,
  prescriptions,
  inventory: medications.map((medication, index) => {
    const stock = STOCK[medication.id];
    return {
      id: `inv-${String(index + 1).padStart(3, "0")}`,
      medicationId: medication.id,
      quantityAvailable: stock.remaining,
      lowStockThreshold: stock.threshold,
      unit: "tablet",
      packSize: 10,
      initialQuantity: stock.remaining + administeredCount(medication.id),
      updatedAt: SEEDED_AT
    };
  }),
  doseLogs,
  stockAdjustments: []
};

/*
Mentor Defense Sheet
1. Responsibility: first-run demo data: 42 fictional Indian elderly residents across three floors, 5 medicines,
   their prescriptions, stock, and a dose history that explains the stock. Written to storage once.
2. Design: the first five residents are written out by hand; the other 37 are generated from a name list and a
   repeating condition pattern, so the data is realistic but reproducible. Six rooms stay vacant for the map.
3. Explain it as: "Stock numbers are not typed in to look right: initial stock is computed as remaining plus the
   administered doses in the logs, and the validator rejects any data where that arithmetic fails. Today's
   rounds are pre-recorded up to the first-run moment with a fixed pattern (some refused or skipped, a few left
   unrecorded), so the first screen shows a realistic mix of green, amber and red."
*/
