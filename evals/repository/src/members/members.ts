import { type Actor, assertOwnerOrStaff, assertStaff } from "../access.ts";
import { recordAudit } from "../audit.ts";
import { endRoles } from "../branches.ts";
import { type Day, today } from "../dates.ts";
import { db, transaction } from "../db.ts";
import { AppError } from "../errors.ts";
import { endSessions } from "./sessions.ts";

export type Member = {
  id: string;
  branchId: string;
  name: string;
  email: string;
  joinedOn: Day;
  closed: boolean;
};

export type NewMember = Pick<Member, "branchId" | "name" | "email"> & {
  password: string;
  /** What the card company calls them. Their form saves the card and hands this back. */
  cardCustomer: string;
};

const COLUMNS = `id, branch_id as "branchId", name, email, joined_on::text as "joinedOn",
  closed_at is not null as closed`;

export async function loadMember(actor: Actor, id: string): Promise<Member> {
  const [member] = await db.query<Member>(`select ${COLUMNS} from members where id = $1`, [id]);
  if (!member) throw new AppError("not-found", "There is no such member.");
  assertOwnerOrStaff(actor, { memberId: member.id, branchId: member.branchId });
  return member;
}

export async function listMembers(actor: Actor, branchId: string): Promise<Member[]> {
  assertStaff(actor, branchId);
  return db.query<Member>(
    `select ${COLUMNS} from members where branch_id = $1 and closed_at is null order by name`,
    [branchId],
  );
}

/** Anyone may join, so there is no actor yet. The new member is on record as having added themselves. */
export async function joinLibrary(member: NewMember): Promise<string> {
  const id = crypto.randomUUID();
  const passwordHash = await Bun.password.hash(member.password);
  await transaction(async (tx) => {
    const added = await tx.query(
      `insert into members (id, branch_id, name, email, password_hash, card_customer, joined_on)
       values ($1, $2, $3, $4, $5, $6, $7) on conflict (email) do nothing returning id`,
      [id, member.branchId, member.name, member.email, passwordHash, member.cardCustomer, today()],
    );
    if (!added.length) throw new AppError("conflict", "Someone has already joined with this email address.");
    await recordAudit(tx, { id, roles: [] }, "member.joined", id, { branchId: member.branchId });
  });
  return id;
}

/** Ends a membership, once everything is back. The row stays, because old loans and charges point to it. */
export async function closeMembership(actor: Actor, memberId: string): Promise<void> {
  const member = await loadMember(actor, memberId);
  await transaction(async (tx) => {
    const open = await tx.query(
      "select id from loans where member_id = $1 and state in ('booked', 'out') limit 1",
      [member.id],
    );
    if (open.length) throw new AppError("conflict", "Return or cancel every loan first.");
    await tx.query("update members set closed_at = now() where id = $1", [member.id]);
    await endSessions(tx, member.id);
    await endRoles(tx, actor, member.id);
    await recordAudit(tx, actor, "member.closed", member.id);
  });
}
