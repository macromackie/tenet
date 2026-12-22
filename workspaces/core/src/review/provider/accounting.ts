import type { UsageState } from "@earendil-works/pi-durable";
import { emptySpend, type CheckReport } from "../../check/index.ts";
import { tokens, type Ledger, type Ticket } from "./ledger.ts";
import { framing, type Estimate } from "./estimate.ts";

type Amount = { tokens: number; usd: number };
const empty = () => ({ tokens: 0, usd: 0 });
const dollars = (value: number) => Number(value.toPrecision(15));

export function ordinary({ role, verification }: Pick<Ticket, "role" | "verification">) {
  return role === "rubric" || (role === "worker" && !verification);
}

function add(total: Amount, value: Amount) {
  total.usd += value.usd;
  total.tokens += value.tokens;
}

function reconcile(buckets: Map<string, Amount>, usage: UsageState) {
  for (const kind of ["models", "tools"] as const) {
    for (const [key, value] of Object.entries(usage[kind])) {
      const b = buckets.getOrInsertComputed(kind + "/" + key, empty);
      b.tokens = Math.max(b.tokens, tokens(value));
      b.usd = Math.max(b.usd, value.cost.total);
    }
  }
}

function sessionKey({ session, bucket }: Pick<Ticket, "session" | "bucket">) {
  return JSON.stringify([session, bucket]);
}

export class Accounting {
  private readonly buckets = new Map<string, Amount>();
  private readonly factors = new Map<string, number>();
  private readonly latest = new Map<string, Pick<Ticket, "id" | "request">>();
  private readonly settled = empty();
  private readonly reserved = empty();
  private readonly unresolved = empty();
  private change?: Pick<Ticket, "id" | "status">;
  private requests = 0;
  private retries = 0;
  turns = 0;
  root?: Pick<Ticket, "reservation" | "completion" | "actual">;
  readonly pending = { ...empty(), count: 0, ordinary: 0, rubric: 0 };

  constructor(book: Ledger) {
    for (const ticket of Object.values(book.requests)) {
      this.admit(ticket);
      if (ticket.status !== "pending") this.settle(ticket);
    }
  }

  // Pi can roll back a draft after the callback returns. Discard its index on the next transaction.
  matches(book: Ledger) {
    return !this.change || book.requests[this.change.id]?.status === this.change.status;
  }

  last(attempt: Pick<Ticket, "session" | "bucket">) {
    return this.latest.get(sessionKey(attempt));
  }

  admit(ticket: Ticket) {
    const { id, request, reservation } = ticket;
    this.change = { id, status: "pending" };
    this.latest.set(sessionKey(ticket), { id, request });
    this.requests++;
    if (ticket.retryOf) this.retries++;
    add(this.reserved, { tokens: reservation.input + reservation.output, usd: reservation.usd });
    this.active(ticket, 1);
  }

  private active(ticket: Ticket, sign: number) {
    const { input, output, usd } = ticket.reservation;
    this.pending.count += sign;
    if (ordinary(ticket)) this.pending.ordinary += sign;
    if (ticket.role === "rubric") this.pending.rubric += sign;
    this.pending.tokens += sign * (input + output);
    this.pending.usd = this.pending.count ? Math.max(0, this.pending.usd + sign * usd) : 0;
  }

  settle(ticket: Ticket) {
    const { id, status, actual, reservation, bucket } = ticket;
    this.change = { id, status };
    this.active(ticket, -1);
    if (ticket.role === "coordinator" && ticket.turn) {
      this.turns++;
      this.root = { reservation: { ...reservation }, actual: actual && { ...actual } };
      if (ticket.completion) this.root = { ...this.root, completion: { ...ticket.completion } };
    }
    const { input, output, usd, measured, trailing } = reservation;
    if (!actual) return add(this.unresolved, { tokens: input + output, usd });
    const charge = { tokens: tokens(actual), usd: actual.usd };
    add(this.settled, charge);
    add(this.buckets.getOrInsertComputed(bucket, empty), charge);
    const used = actual.input + actual.cacheRead + actual.cacheWrite;
    if (used > input && trailing) {
      const factor = ((used - measured) / trailing) * 1.15;
      this.factors.set(bucket, Math.max(factor, this.factors.get(bucket) ?? 1.15));
    }
  }

  adjust(bucket: string, estimate: Estimate) {
    const factor = this.factors.get(bucket);
    if (!factor) return estimate;
    const input = estimate.measured + Math.ceil(estimate.trailing * factor) + framing;
    return { ...estimate, input: Math.max(estimate.input, Math.min(estimate.conservative, input)) };
  }

  private reconciled(usage: UsageState) {
    const settled = empty();
    const buckets = new Map([...this.buckets].map(([k, v]) => [k, { ...v }]));
    reconcile(buckets, usage);
    for (const amount of buckets.values()) add(settled, amount);
    return settled;
  }

  spend(compactions: number, usage?: UsageState): Required<CheckReport["spend"]> {
    const settled = usage ? this.reconciled(usage) : this.settled;
    const uncertainTokens = this.pending.tokens + this.unresolved.tokens;
    const uncertainUsd = this.pending.usd + this.unresolved.usd;
    return {
      ...emptySpend,
      requests: this.requests,
      retries: this.retries,
      compactions,
      actualTokens: settled.tokens,
      actualUsd: dollars(settled.usd),
      reservedTokens: this.reserved.tokens,
      reservedUsd: dollars(this.reserved.usd),
      uncertainTokens,
      uncertainUsd: dollars(uncertainUsd),
      tokens: settled.tokens + uncertainTokens,
      usd: dollars(settled.usd + uncertainUsd),
    };
  }
}
