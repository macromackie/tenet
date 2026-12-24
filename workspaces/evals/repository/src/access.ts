import { createHash } from "node:crypto";
import { AppError } from "./errors.ts";

export type StaffRole = "desk" | "manager";

/** Whoever is asking: a member, with the branches where they are on the staff, or the library itself. */
export type Actor = {
  id: string;
  roles: { branchId: string; role: StaffRole }[];
};

/** The library acting on its own, in jobs that nobody asked for. */
export const library: Actor = { id: "library", roles: [] };

const FORBIDDEN = "You are not allowed to do that.";

/** Members see to their own records, and staff to those of their branch. */
export function assertOwnerOrStaff(actor: Actor, record: { memberId: string; branchId: string }): void {
  if (actor.id !== record.memberId) assertStaff(actor, record.branchId);
}

export function assertStaff(actor: Actor, branchId: string): void {
  if (!actor.roles.some((held) => held.branchId === branchId)) throw new AppError("forbidden", FORBIDDEN);
}

export function assertManager(actor: Actor, branchId: string): void {
  if (!actor.roles.some((held) => held.branchId === branchId && held.role === "manager")) {
    throw new AppError("forbidden", FORBIDDEN);
  }
}

/** How sign-in tokens and pass codes are stored, so that a stolen database opens nothing. */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
