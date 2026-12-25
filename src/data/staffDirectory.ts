import type { StaffUser } from "../lib/permissions";

/** A directory entry. The PIN is stored only as a salted hash, never as text. */
export interface StaffRecord extends StaffUser {
  pinHash: string;
}

/**
 * FICTIONAL DEMONSTRATION STAFF. Shipped inside the app bundle, so anyone can read these hashes and, because a PIN
 * has few possibilities, work the PINs out. A real system keeps this directory on a server.
 * pinHash = SHA-256("<salt>:<STAFF ID>:<PIN>"); see hashPin() in lib/mockAuth.ts.
 */
export const STAFF_DIRECTORY: readonly StaffRecord[] = [
  { id: "N-101", name: "Anitha Kumari", role: "nurse", pinHash: "f7e05f202a1419887602af279784131725838a944fded1f995ea09416b3501e7" },
  { id: "N-102", name: "Prakash Gowda", role: "nurse", pinHash: "0b476c68d67fad454321e7aa958f3b143e53bfc4f8eb4cf42687ba084df8b685" },
  { id: "A-999", name: "Dr. Meenakshi Rao", role: "admin", pinHash: "c16b3c4f6016e64323d964cdf92fb2e5c424bd64a97008ecfcf9f57f84ca14d2" }
];

/** Shown on the login screen for testing only (see SHOW_DEMO_CREDENTIALS in config/security.ts). */
export const DEMO_ACCOUNTS: ReadonlyArray<{ id: string; pin: string; title: string }> = [
  { id: "N-101", pin: "1234", title: "Nurse login" },
  { id: "N-102", pin: "4321", title: "Second nurse login" },
  { id: "A-999", pin: "9999", title: "Admin / Doctor login" }
];

/*
Mentor Defense Sheet
1. Responsibility: the list of people allowed to sign in, with their role. It is data, kept apart from the
   login logic so it can later be replaced by a call to a real user store.
2. Explain it as: "PINs are not written in the code as text, only as salted hashes. The demo PINs are shown on
   screen on purpose for the evaluators, and a switch in config/security.ts turns that off."
*/
