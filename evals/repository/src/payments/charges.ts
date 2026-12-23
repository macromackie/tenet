import { type Actor, library } from "../access.ts";
import { recordAudit } from "../audit.ts";
import { db, transaction, type Tx } from "../db.ts";
import { loadMember } from "../members/members.ts";
import { enqueue } from "../queue/jobs.ts";
import { chargeCard, refundCard } from "./cards.ts";

export type ChargeKind = "deposit" | "late";

export type Charge = {
  id: string;
  loanId: string;
  kind: ChargeKind;
  amountCents: number;
  state: "waiting" | "paid" | "refunding" | "refunded" | "cancelled";
};

export type NewCharge = {
  loanId: string;
  memberId: string;
  kind: ChargeKind;
  amountCents: number;
};

/** Records what a member owes, and has the queue take it from their card. */
export async function addCharge(tx: Tx, actor: Actor, charge: NewCharge): Promise<void> {
  const id = crypto.randomUUID();
  await tx.query(
    "insert into charges (id, loan_id, member_id, kind, amount_cents) values ($1, $2, $3, $4, $5)",
    [id, charge.loanId, charge.memberId, charge.kind, charge.amountCents],
  );
  await recordAudit(tx, actor, "charge.added", id, charge);
  await enqueue(tx, "cards.charge", { chargeId: id });
}

/** Gives back the deposit on a loan, or drops it if the card has not been charged yet. */
export async function releaseDeposit(tx: Tx, actor: Actor, loanId: string): Promise<void> {
  const [deposit] = await tx.query<Pick<Charge, "id" | "state">>(
    `update charges set state = case state when 'paid' then 'refunding' else 'cancelled' end
     where loan_id = $1 and kind = 'deposit' and state in ('waiting', 'paid')
     returning id, state`,
    [loanId],
  );
  if (!deposit) return;
  await recordAudit(tx, actor, `charge.${deposit.state}`, deposit.id);
  if (deposit.state === "refunding") await enqueue(tx, "cards.refund", { chargeId: deposit.id });
}

export async function listCharges(actor: Actor, memberId: string): Promise<Charge[]> {
  const member = await loadMember(actor, memberId);
  return db.query<Charge>(
    `select id, loan_id as "loanId", kind, amount_cents as "amountCents", state
     from charges where member_id = $1 order by created_at desc`,
    [member.id],
  );
}

/** Takes a waiting charge from the member's card. The row stays locked, so a cancellation waits for the answer. */
export async function takePayment({ chargeId }: { chargeId: string }): Promise<void> {
  await transaction(async (tx) => {
    const [charge] = await tx.query<{ amountCents: number; customer: string }>(
      `select amount_cents as "amountCents", members.card_customer as customer
       from charges join members on members.id = charges.member_id
       where charges.id = $1 and charges.state = 'waiting'
       for update of charges`,
      [chargeId],
    );
    if (!charge) return;
    const reference = await chargeCard(charge.customer, charge.amountCents, chargeId);
    await tx.query("update charges set state = 'paid', card_reference = $2 where id = $1", [
      chargeId,
      reference,
    ]);
    await recordAudit(tx, library, "charge.paid", chargeId, { reference });
  });
}

export async function giveRefund({ chargeId }: { chargeId: string }): Promise<void> {
  await transaction(async (tx) => {
    const [charge] = await tx.query<{ reference: string }>(
      `select card_reference as reference from charges where id = $1 and state = 'refunding' for update`,
      [chargeId],
    );
    if (!charge) return;
    await refundCard(charge.reference);
    await tx.query("update charges set state = 'refunded' where id = $1", [chargeId]);
    await recordAudit(tx, library, "charge.refunded", chargeId);
  });
}
