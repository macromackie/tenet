import { randomInt } from "node:crypto";
import { type Actor, hashSecret } from "./access.ts";
import { recordAudit } from "./audit.ts";
import { db, transaction, type Tx } from "./db.ts";
import { AppError } from "./errors.ts";
import { loadLoan } from "./loans/read.ts";
import { passIssued } from "./mail/messages.ts";
import { enqueue } from "./queue/jobs.ts";
import { loadTool } from "./tools/read.ts";

export type Pass = {
  id: string;
  holderEmail: string;
  ended: boolean;
};

/** Lets someone other than the member open the locker of one loan. The code goes to them by mail. */
export async function issuePass(actor: Actor, loanId: string, holderEmail: string): Promise<void> {
  const loan = await loadLoan(actor, loanId);
  if (loan.state !== "booked" && loan.state !== "out") throw new AppError("conflict", "This loan has ended.");
  const tool = await loadTool(loan.toolId);
  const id = crypto.randomUUID();
  const code = String(randomInt(10_000_000, 100_000_000));
  await transaction(async (tx) => {
    await tx.query(
      `insert into passes (id, loan_id, branch_id, locker, holder_email, code_hash)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, loanId, loan.branchId, tool.locker, holderEmail, hashSecret(code)],
    );
    await recordAudit(tx, actor, "pass.issued", id, { loanId, holderEmail });
    await enqueue(tx, "mail.send", passIssued(holderEmail, code, tool, loan));
  });
}

export async function listPasses(actor: Actor, loanId: string): Promise<Pass[]> {
  const loan = await loadLoan(actor, loanId);
  return db.query<Pass>(
    `select id, holder_email as "holderEmail", ended_at is not null as ended
     from passes where loan_id = $1 order by issued_at`,
    [loan.id],
  );
}

/** Ends every pass for a loan. Whatever ends the loan calls this. */
export async function endPasses(tx: Tx, actor: Actor, loanId: string): Promise<void> {
  const ended = await tx.query<{ id: string }>(
    "update passes set ended_at = now() where loan_id = $1 and ended_at is null returning id",
    [loanId],
  );
  for (const { id } of ended) await recordAudit(tx, actor, "pass.ended", id, { loanId });
}

/** Which locker a code opens. The keypad at the branch asks this, and locks itself after five wrong codes. */
export async function openLocker(branchId: string, code: string): Promise<{ locker: number }> {
  const [pass] = await db.query<{ locker: number }>(
    "select locker from passes where branch_id = $1 and code_hash = $2 and ended_at is null",
    [branchId, hashSecret(code)],
  );
  if (!pass) throw new AppError("not-found", "That code does not open a locker here.");
  return pass;
}
