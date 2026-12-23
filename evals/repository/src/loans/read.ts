import { type Actor, assertOwnerOrStaff, assertStaff } from "../access.ts";
import type { Day } from "../dates.ts";
import { db } from "../db.ts";
import { AppError } from "../errors.ts";
import { loadMember } from "../members/members.ts";

export type LoanState = "booked" | "out" | "returned" | "cancelled";

export type Loan = {
  id: string;
  toolId: string;
  memberId: string;
  branchId: string;
  state: LoanState;
  startsOn: Day;
  dueOn: Day;
};

const COLUMNS = `id, tool_id as "toolId", member_id as "memberId", branch_id as "branchId", state,
  starts_on::text as "startsOn", due_on::text as "dueOn"`;

export async function loadLoan(actor: Actor, id: string): Promise<Loan> {
  const [loan] = await db.query<Loan>(`select ${COLUMNS} from loans where id = $1`, [id]);
  if (!loan) throw new AppError("not-found", "There is no such loan.");
  assertOwnerOrStaff(actor, loan);
  return loan;
}

/** Everything a member has borrowed or booked, newest first. */
export async function listMemberLoans(actor: Actor, memberId: string): Promise<Loan[]> {
  const member = await loadMember(actor, memberId);
  return db.query<Loan>(`select ${COLUMNS} from loans where member_id = $1 order by starts_on desc`, [
    member.id,
  ]);
}

/** What a branch has booked or out, in the order it is due back. */
export async function listBranchLoans(actor: Actor, branchId: string): Promise<Loan[]> {
  assertStaff(actor, branchId);
  return db.query<Loan>(
    `select ${COLUMNS} from loans where branch_id = $1 and state in ('booked', 'out') order by due_on`,
    [branchId],
  );
}
