import { LOCKOUT_SECONDS, MAX_FAILED_ATTEMPTS, TOKEN_LIFETIME_HOURS } from "../config/security";
import { STAFF_DIRECTORY } from "../data/staffDirectory";
import type { Role, StaffUser } from "./permissions";
import { hmacSha256Hex, safeEqual, sha256Hex } from "./sha256";

/*
 * PROTOTYPE AUTHENTICATION. Everything here runs in the browser, so none of it can stop a determined person
 * who has the device. It demonstrates the shape of a secure flow so a real server can replace it.
 */

const PIN_SALT = "spoorthy-demo-salt-v1";
/** In a real system this secret lives only on the server. Here it is visible in the bundle. */
const SIGNING_SECRET = "demo-only-signing-secret-visible-in-the-bundle";
const LOCKOUT_KEY = "spoorthy-care-lockout";
export const SESSION_KEY = "spoorthy-care-session";

export const normalizeId = (staffId: string): string => staffId.trim().toUpperCase().slice(0, 32);

export function hashPin(staffId: string, pin: string): string {
  return sha256Hex(`${PIN_SALT}:${normalizeId(staffId)}:${pin}`);
}

/** Compared against when the staff ID does not exist, so a wrong ID and a wrong PIN take the same work. */
const UNKNOWN_USER_HASH = hashPin("UNKNOWN", "unknown");

/* ---------- Session token (shaped like a JWT) ---------- */

interface TokenPayload {
  sub: string;
  name: string;
  role: Role;
  iat: number;
  exp: number;
}

function toBase64Url(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const base = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base + "=".repeat((4 - (base.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}

export function issueToken(user: StaffUser, nowMs: number): string {
  const issuedAt = Math.floor(nowMs / 1000);
  const payload: TokenPayload = {
    sub: user.id,
    name: user.name,
    role: user.role,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME_HOURS * 3600
  };
  const signingInput = `${toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${toBase64Url(JSON.stringify(payload))}`;
  return `${signingInput}.${hmacSha256Hex(SIGNING_SECRET, signingInput)}`;
}

function isPayload(value: unknown): value is TokenPayload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.sub === "string" &&
    typeof v.name === "string" &&
    (v.role === "nurse" || v.role === "admin") &&
    typeof v.iat === "number" &&
    typeof v.exp === "number"
  );
}

/**
 * Accepts a token only if the signature matches, the algorithm is the expected one, it has not expired, and the
 * person still exists in the directory with the SAME role. The role in the token is never trusted by itself.
 */
export function verifyToken(token: string, nowMs: number): StaffUser | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signature] = parts;
  if (!safeEqual(hmacSha256Hex(SIGNING_SECRET, `${headerPart}.${payloadPart}`), signature)) return null;

  try {
    const header: unknown = JSON.parse(fromBase64Url(headerPart));
    const payload: unknown = JSON.parse(fromBase64Url(payloadPart));
    if (typeof header !== "object" || header === null || (header as Record<string, unknown>).alg !== "HS256") return null;
    if (!isPayload(payload) || payload.exp * 1000 <= nowMs) return null;

    const record = STAFF_DIRECTORY.find((staff) => staff.id === payload.sub);
    if (!record || record.role !== payload.role) return null;
    return { id: record.id, name: record.name, role: record.role };
  } catch {
    return null;
  }
}

/* ---------- Sign-in with lockout ---------- */

interface LockState {
  fails: number;
  lockedUntil: number;
}

function readLocks(storage: Storage): Record<string, LockState> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(LOCKOUT_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null) return {};
    const locks: Record<string, LockState> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const v = value as Partial<LockState> | null;
      if (v && typeof v.fails === "number" && typeof v.lockedUntil === "number") {
        locks[key] = { fails: v.fails, lockedUntil: v.lockedUntil };
      }
    }
    return locks;
  } catch {
    return {};
  }
}

function writeLocks(storage: Storage, locks: Record<string, LockState>): void {
  try {
    storage.setItem(LOCKOUT_KEY, JSON.stringify(locks));
  } catch {
    /* If storage is blocked the lockout simply is not remembered across reloads. */
  }
}

export type AuthResult =
  | { ok: true; user: StaffUser; token: string }
  | { ok: false; reason: "invalid" | "locked"; message: string; retryAfterSeconds?: number; newlyLocked?: boolean };

export function authenticate(storage: Storage, staffId: string, pin: string, nowMs: number): AuthResult {
  const key = normalizeId(staffId);
  const locks = readLocks(storage);
  const lock = locks[key] ?? { fails: 0, lockedUntil: 0 };

  if (lock.lockedUntil > nowMs) {
    const seconds = Math.ceil((lock.lockedUntil - nowMs) / 1000);
    return { ok: false, reason: "locked", retryAfterSeconds: seconds, message: `Too many attempts. Try again in ${seconds} seconds.` };
  }

  const record = STAFF_DIRECTORY.find((staff) => staff.id === key);
  const matches = safeEqual(hashPin(key, pin), record ? record.pinHash : UNKNOWN_USER_HASH) && record !== undefined;

  if (matches && record) {
    delete locks[key];
    writeLocks(storage, locks);
    const user: StaffUser = { id: record.id, name: record.name, role: record.role };
    return { ok: true, user, token: issueToken(user, nowMs) };
  }

  const fails = lock.fails + 1;
  if (fails >= MAX_FAILED_ATTEMPTS) {
    locks[key] = { fails: 0, lockedUntil: nowMs + LOCKOUT_SECONDS * 1000 };
    writeLocks(storage, locks);
    return {
      ok: false,
      reason: "locked",
      newlyLocked: true,
      retryAfterSeconds: LOCKOUT_SECONDS,
      message: `Too many attempts. Try again in ${LOCKOUT_SECONDS} seconds.`
    };
  }

  locks[key] = { fails, lockedUntil: 0 };
  writeLocks(storage, locks);
  // The same message for an unknown ID and a wrong PIN, so the form cannot be used to discover valid IDs.
  return { ok: false, reason: "invalid", message: "Staff ID or PIN is incorrect." };
}

/*
Mentor Defense Sheet: how the session simulates a JWT
1. issueToken builds header.payload.signature, the same three-part shape as a JSON Web Token: a header naming
   the algorithm (HS256), a payload (who: sub, name, role; when: iat, exp) and a signature made with HMAC-SHA-256
   over the first two parts. verifyToken recomputes the signature, checks the algorithm, checks expiry, and
   looks the person up again so a changed role in the token is ignored.
2. Honest limit: the signing secret is in this file, so anyone can read it and forge a token. A real JWT is
   signed by a server that keeps the secret private. This simulation exists so the app already behaves like a
   token-based system (sign in, carry a token, expire, sign out) and a server can replace issueToken/verifyToken.
3. Other protections shown: PINs are salted hashes; a wrong ID and a wrong PIN give one message and take the same
   work; five failures lock that ID for 60 seconds; the token lives in sessionStorage so closing the tab ends it.
*/
