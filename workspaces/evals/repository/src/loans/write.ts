import { type Actor, assertStaff } from "../access.ts";
import { recordAudit } from "../audit.ts";
import { addDays, type Day, today } from "../dates.ts";
import { transaction, type Tx } from "../db.ts";
import { AppError } from "../errors.ts";
import { loanBooked, loanReturned } from "../mail/messages.ts";
import { loadMember } from "../members/members.ts";
import { endPasses } from "../passes.ts";
import { addCharge, releaseDeposit } from "../payments/charges.ts";
import { enqueue } from "../queue/jobs.ts";
import { loadTool } from "../tools/read.ts";
import { lateFeeCents } from "./late-fees.ts";
import { type Loan, loadLoan, type LoanState } from "./read.ts";

export type NewLoan = Pick<Loan, "toolId" | "memberId" | "startsOn" | "dueOn">;

const LONGEST_LOAN_DAYS = 14;

/** Books a tool for a member, and holds its deposit. */
export async function bookLoan(actor: Actor, booking: NewLoan): Promise<string> {
  const { toolId, memberId, startsOn, dueOn } = booking;
  const member = await loadMember(actor, memberId);
  const tool = await loadTool(toolId);
  if (member.closed) throw new AppError("conflict", "This membership is closed.");
  if (tool.state !== "shelf") throw new AppError("conflict", "This tool cannot be borrowed at the moment.");
  if (startsOn < today()) throw new AppError("invalid", "A loan cannot start in the past.");
  assertPeriod(startsOn, dueOn);
  const id = crypto.randomUUID();
  await transaction(async (tx) => {
    await assertFree(tx, { id, toolId, startsOn, dueOn });
    await tx.query(
      "insert into loans (id, tool_id, member_id, branch_id, starts_on, due_on) values ($1, $2, $3, $4, $5, $6)",
      [id, toolId, memberId, tool.branchId, startsOn, dueOn],
    );
    await recordAudit(tx, actor, "loan.booked", id, booking);
    if (tool.depositCents > 0) {
      await addCharge(tx, actor, { loanId: id, memberId, kind: "deposit", amountCents: tool.depositCents });
    }
    await enqueue(tx, "mail.send", loanBooked(member, tool, booking));
  });
  return id;
}

/** The desk hands the tool over, or finds that it has left its locker. */
export async function collectLoan(actor: Actor, loanId: string): Promise<void> {
  const loan = await loadLoan(actor, loanId);
  assertStaff(actor, loan.branchId);
  if (loan.state !== "booked") throw new AppError("conflict", "This loan is not waiting to be collected.");
  await transaction((tx) => moveLoan(tx, actor, loan, "out"));
}

/** Gives a member longer, if nobody else has booked the tool. */
export async function extendLoan(actor: Actor, loanId: string, dueOn: Day): Promise<void> {
  const loan = await loadLoan(actor, loanId);
  if (loan.state !== "booked" && loan.state !== "out") throw new AppError("conflict", "This loan has ended.");
  if (dueOn <= loan.dueOn) throw new AppError("invalid", "The new date is not later than the old one.");
  assertPeriod(loan.startsOn, dueOn);
  await transaction(async (tx) => {
    await assertFree(tx, { ...loan, dueOn });
    await tx.query("update loans set due_on = $2 where id = $1", [loan.id, dueOn]);
    await recordAudit(tx, actor, "loan.extended", loan.id, { from: loan.dueOn, to: dueOn });
  });
}

/** Takes a tool back, charges for any days it was late, and gives back the deposit. */
export async function returnLoan(actor: Actor, loanId: string): Promise<void> {
  const loan = await loadLoan(actor, loanId);
  assertStaff(actor, loan.branchId);
  if (loan.state !== "out") throw new AppError("conflict", "This tool is not out.");
  const member = await loadMember(actor, loan.memberId);
  const tool = await loadTool(loan.toolId);
  const feeCents = lateFeeCents(tool, loan.dueOn, today());
  await transaction(async (tx) => {
    await moveLoan(tx, actor, loan, "returned");
    await endPasses(tx, actor, loan.id);
    if (feeCents > 0) {
      await addCharge(tx, actor, {
        loanId: loan.id,
        memberId: member.id,
        kind: "late",
        amountCents: feeCents,
      });
    }
    await releaseDeposit(tx, actor, loan.id);
    await enqueue(tx, "mail.send", loanReturned(member, tool, feeCents));
  });
}

/** Drops a booking that has not been collected. */
export async function cancelLoan(actor: Actor, loanId: string): Promise<void> {
  const loan = await loadLoan(actor, loanId);
  if (loan.state !== "booked")
    throw new AppError("conflict", "Only a loan that is still booked can be cancelled.");
  await transaction(async (tx) => {
    await moveLoan(tx, actor, loan, "cancelled");
    await endPasses(tx, actor, loan.id);
    await releaseDeposit(tx, actor, loan.id);
  });
}

/** Changes the state of a loan, unless someone else has changed it since it was read. */
async function moveLoan(tx: Tx, actor: Actor, loan: Loan, to: LoanState): Promise<void> {
  const moved = await tx.query("update loans set state = $3 where id = $1 and state = $2 returning id", [
    loan.id,
    loan.state,
    to,
  ]);
  if (!moved.length) throw new AppError("conflict", "Someone else has just changed this loan.");
  await recordAudit(tx, actor, "loan.moved", loan.id, { from: loan.state, to });
}

function assertPeriod(startsOn: Day, dueOn: Day): void {
  if (dueOn < startsOn) throw new AppError("invalid", "A loan cannot end before it starts.");
  if (dueOn > addDays(startsOn, LONGEST_LOAN_DAYS)) {
    throw new AppError("invalid", `A loan can last ${LONGEST_LOAN_DAYS} days at most.`);
  }
}

/** Locks the tool first, so that two people booking it at once are checked one after the other. */
async function assertFree(tx: Tx, loan: Pick<Loan, "id" | "toolId" | "startsOn" | "dueOn">): Promise<void> {
  await tx.query("select id from tools where id = $1 for update", [loan.toolId]);
  const clashes = await tx.query(
    `select id from loans
     where tool_id = $1 and id <> $2 and state in ('booked', 'out') and starts_on <= $4::date and due_on >= $3::date`,
    [loan.toolId, loan.id, loan.startsOn, loan.dueOn],
  );
  if (clashes.length) throw new AppError("conflict", "Someone else has the tool for some of those days.");
}
