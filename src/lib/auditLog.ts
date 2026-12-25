import type { IsoTimestamp } from "../types";
import type { Role } from "./permissions";
import { sha256Hex } from "./sha256";

export type AuditAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.lockout"
  | "auth.logout"
  | "auth.session_timeout"
  | "access.denied"
  | "dose.administered"
  | "dose.refused"
  | "dose.skipped"
  | "stock.adjusted"
  | "prescription.updated"
  | "prescription.added"
  | "prescription.discontinued"
  | "resident.admitted"
  | "resident.updated"
  | "resident.discharged";

export interface AuditEntry {
  seq: number;
  timestamp: IsoTimestamp;
  actorId: string;
  actorName: string;
  actorRole: Role | "unknown";
  action: AuditAction;
  target: string;
  detail: string;
  /** Hash of the previous entry. Changing any old entry breaks every hash after it. */
  prevHash: string;
  hash: string;
}

export type AuditInput = Omit<AuditEntry, "seq" | "timestamp" | "prevHash" | "hash">;

export type AuditVerification =
  | { ok: true; count: number }
  | { ok: false; count: number; brokenAt: number; reason: string };

const AUDIT_KEY = "spoorthy-care-audit-v1";
const GENESIS_HASH = "0".repeat(64);

function hashOf(entry: Omit<AuditEntry, "hash">): string {
  return sha256Hex(
    JSON.stringify([
      entry.seq,
      entry.timestamp,
      entry.actorId,
      entry.actorName,
      entry.actorRole,
      entry.action,
      entry.target,
      entry.detail,
      entry.prevHash
    ])
  );
}

function isEntry(value: unknown): value is AuditEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.seq === "number" &&
    typeof v.timestamp === "string" &&
    typeof v.actorId === "string" &&
    typeof v.actorName === "string" &&
    typeof v.actorRole === "string" &&
    typeof v.action === "string" &&
    typeof v.target === "string" &&
    typeof v.detail === "string" &&
    typeof v.prevHash === "string" &&
    typeof v.hash === "string"
  );
}

/**
 * Append-only audit trail. The class offers no way to edit or delete an entry; each entry carries the hash of the one
 * before it, so any change to saved history is detectable by verify(). This is tamper-EVIDENT, not tamper-proof:
 * someone with browser access could rewrite the whole chain. Real immutability needs a server.
 */
export class AuditLog {
  private readonly storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  entries(): AuditEntry[] {
    const raw = this.storage.getItem(AUDIT_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("The audit trail is unreadable.");
    const items: unknown[] = parsed;
    if (!items.every(isEntry)) throw new Error("The audit trail is unreadable.");
    return items as AuditEntry[];
  }

  append(input: AuditInput, now: Date = new Date()): AuditEntry {
    const existing = this.entries();
    const last = existing[existing.length - 1];
    const draft: Omit<AuditEntry, "hash"> = {
      seq: last ? last.seq + 1 : 1,
      timestamp: now.toISOString(),
      ...input,
      prevHash: last ? last.hash : GENESIS_HASH
    };
    const entry: AuditEntry = { ...draft, hash: hashOf(draft) };
    this.storage.setItem(AUDIT_KEY, JSON.stringify([...existing, entry]));
    return entry;
  }

  verify(): AuditVerification {
    let entries: AuditEntry[];
    try {
      entries = this.entries();
    } catch {
      return { ok: false, count: 0, brokenAt: 0, reason: "The saved audit trail cannot be read." };
    }

    let previousHash = GENESIS_HASH;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const { hash, ...rest } = entry;
      if (entry.seq !== index + 1) return { ok: false, count: entries.length, brokenAt: entry.seq, reason: "An entry is missing or out of order." };
      if (entry.prevHash !== previousHash) return { ok: false, count: entries.length, brokenAt: entry.seq, reason: "The link to the previous entry does not match." };
      if (hashOf(rest) !== hash) return { ok: false, count: entries.length, brokenAt: entry.seq, reason: "The entry was changed after it was written." };
      previousHash = hash;
    }
    return { ok: true, count: entries.length };
  }
}

/*
Mentor Defense Sheet
1. Responsibility: an append-only record of who did what and when: sign-ins, failed sign-ins, doses, stock
   changes, prescription edits, discharges and blocked attempts. Every entry has the user's ID, name and role and
   an ISO timestamp.
2. How it resists tampering: each entry stores the SHA-256 of the previous entry (a hash chain, the idea behind a
   blockchain without the network). Edit, delete or reorder an old entry and verify() reports exactly where the
   chain breaks. The class has no update or delete method.
3. Honest limit: this proves history was changed only if the person did not also recompute the chain. Anyone with
   DevTools can. The production fix is to write entries on a server (an insert-only PostgreSQL table or a signed
   log) that the browser cannot edit; the entry format here is ready for that.
*/
