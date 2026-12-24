import { type Actor, assertManager, type StaffRole } from "./access.ts";
import { recordAudit } from "./audit.ts";
import { db, transaction, type Tx } from "./db.ts";
import { AppError } from "./errors.ts";

export type Branch = {
  id: string;
  name: string;
  address: string;
};

export async function loadBranch(id: string): Promise<Branch> {
  const [branch] = await db.query<Branch>("select id, name, address from branches where id = $1", [id]);
  if (!branch) throw new AppError("not-found", "There is no such branch.");
  return branch;
}

export async function listBranches(): Promise<Branch[]> {
  return db.query<Branch>("select id, name, address from branches order by name");
}

/** The branches where a member is on the staff. Signing in asks this to find out who the actor is. */
export async function loadRoles(memberId: string): Promise<Actor["roles"]> {
  return db.query(`select branch_id as "branchId", role from staff_roles where member_id = $1`, [memberId]);
}

/** Gives a member a role at a branch, in place of any they had there. */
export async function appointStaff(
  actor: Actor,
  branchId: string,
  memberId: string,
  role: StaffRole,
): Promise<void> {
  assertManager(actor, branchId);
  await transaction(async (tx) => {
    await tx.query(
      `insert into staff_roles (member_id, branch_id, role) values ($1, $2, $3)
       on conflict (member_id, branch_id) do update set role = excluded.role`,
      [memberId, branchId, role],
    );
    await recordAudit(tx, actor, "staff.appointed", memberId, { branchId, role });
  });
}

/** Ends a member's role at every branch. */
export async function endRoles(tx: Tx, actor: Actor, memberId: string): Promise<void> {
  const ended = await tx.query<{ branchId: string }>(
    `delete from staff_roles where member_id = $1 returning branch_id as "branchId"`,
    [memberId],
  );
  for (const { branchId } of ended) await recordAudit(tx, actor, "staff.ended", memberId, { branchId });
}
