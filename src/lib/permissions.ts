export type Role = "nurse" | "admin";

export type Permission =
  | "dose:record"
  | "prescription:edit"
  | "stock:adjust"
  | "resident:admit"
  | "resident:edit"
  | "resident:discharge"
  | "audit:view";

export interface StaffUser {
  id: string;
  name: string;
  role: Role;
}

export const ROLE_LABEL: Record<Role, string> = { nurse: "Nurse", admin: "Admin / Doctor" };

/**
 * The permission table. Least privilege: a nurse administers; an admin or doctor manages prescriptions, stock
 * and residents. Admins do not record doses (separation of duties); add "dose:record" to admin to change that.
 */
const GRANTS: Record<Role, readonly Permission[]> = {
  nurse: ["dose:record"],
  admin: ["prescription:edit", "stock:adjust", "resident:admit", "resident:edit", "resident:discharge", "audit:view"]
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return role !== null && role !== undefined && GRANTS[role].includes(permission);
}

export class PermissionDeniedError extends Error {
  constructor(permission: Permission) {
    super(`Your role is not allowed to do this (${permission}).`);
    this.name = "PermissionDeniedError";
  }
}

/*
Mentor Defense Sheet
1. Responsibility: the single permission table. Components ask can(role, "prescription:edit"); the secured
   service asks the same question before it runs any change.
2. Explain it as: "Permissions are named actions, not role checks scattered around the code. Adding a role
   means adding one row here."
*/
