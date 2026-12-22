import { Deferred, Effect, Fiber } from "effect";
import type { EntryRecord, Harness, Tx, UsageState } from "@earendil-works/pi-durable";
import type { AssistantMessage, Usage } from "@earendil-works/pi-ai";
import { emptySpend, problem, host, type ReviewJob, type CheckError } from "../../check/index.ts";
import type { ReviewOptions } from "./review-options.ts";
import { durable } from "../journal/review-errors.ts";
import { draftState } from "../journal/checklist-state.ts";
import { apply, document } from "../journal/pi-document.ts";
import { ctx } from "../journal/harness.ts";
import {
  timings,
  ledger,
  validLedger,
  reservation,
  committed,
  type Ledger,
  type Attempt,
} from "./ledger.ts";
import { charges, allowance, semanticSpawns, rootTurns } from "./charges.ts";
import type { Estimate } from "./estimate.ts";
import type { Digest } from "../../snapshot/index.ts";
import { Accounting, ordinary } from "./accounting.ts";
import { Finalization, delegated } from "./finalization.ts";
import { BudgetDiagnostics } from "./budget-diagnostics.ts";

export { rootTurns };

export function ordinaryLimit(limit: number) {
  if (limit <= 2) return limit;
  const reserve = Math.max(8, Math.ceil(limit * 0.15));
  const ceiling = Math.max(1, Math.floor(limit / 4));
  return limit - Math.min(reserve, ceiling);
}

type Settlement = {
  id: string;
  usage: Usage | undefined;
  output: Digest | undefined;
  turn: boolean;
  content: AssistantMessage["content"];
};

export class Budget {
  timings: ReturnType<typeof timings> = [];
  counts?: { cacheReadTokens: number; cacheWriteTokens: number; compactions: number };
  readonly pending = new Set<Fiber.Fiber<void, CheckError>>();
  stopped = false;
  reviewing = false;
  private firstTurn = Deferred.makeUnsafe<void>();
  private finished = Deferred.makeUnsafe<void>();

  coordinate(work: Effect.Effect<void, CheckError>) {
    return Effect.suspend(() => {
      this.reviewing = true;
      return work;
    }).pipe(
      Effect.ensuring(
        Effect.gen({ self: this }, function* () {
          this.reviewing = false;
          yield* Deferred.succeed(this.firstTurn, undefined);
          yield* Deferred.succeed(this.finished, undefined);
          yield* this.wake();
        }),
      ),
    );
  }

  whenReady(tasks: number, concurrent = false) {
    if (!concurrent) return Effect.void;
    const { maxConcurrency, maxSpawns } = this.limits;
    // The first coordinator response establishes provider access and the root estimate.
    const serial = maxConcurrency < 2 || maxSpawns < tasks + semanticSpawns(maxSpawns);
    return Deferred.await(serial ? this.finished : this.firstTurn);
  }
  private changed = Deferred.makeUnsafe<void>();
  readonly diagnostics = new BudgetDiagnostics();
  readonly finalization = new Finalization();
  private cache?: Accounting;
  private accounting(book: Ledger) {
    if (!this.cache?.matches(book)) this.cache = new Accounting(book);
    return this.cache;
  }
  drain() {
    this.stopped = true;
    return Fiber.interruptAll([...this.pending]);
  }
  failure?: CheckError;
  constructor(
    readonly limits: ReviewOptions["limits"],
    readonly deadline: number,
    readonly h: Harness,
    readonly job?: ReviewJob,
  ) {}
  restore() {
    return durable(() =>
      this.h.commit(async (tx) => {
        const doc = await tx.doc(ledger);
        if (!doc.deadline && !Object.keys(doc.requests).length) doc.deadline = this.deadline;
        if (!validLedger(doc, this.deadline)) return false;
        for (const item of Object.values(doc.requests))
          if (item.status === "pending") item.status = "uncertain";
        this.cache = new Accounting(doc);
        this.diagnostics.observe(this.cache.pending, this.cache.spend(doc.compactions));
        return true;
      }, ctx),
    ).pipe(
      Effect.flatMap((ok) => (ok ? Effect.void : Effect.fail(problem("Invalid budget ledger")))),
    );
  }
  private wait(attempt: Attempt, pending: Accounting["pending"], limited: boolean) {
    const advisory = attempt.role === "rubric" && this.reviewing;
    const limit = this.limits.maxConcurrency;
    if (pending.count >= limit) return true;
    if (ordinary(attempt) && pending.ordinary >= ordinaryLimit(limit)) return true;
    if (advisory && pending.rubric >= Math.floor(limit / 2)) return true;
    return limited && (pending.count > 0 || advisory);
  }
  #admit(id: string, estimate: Estimate, attempt: Attempt) {
    return durable(() =>
      this.h.commit(async (tx) => {
        const doc = await tx.doc(ledger);
        const started = Date.now();
        if (this.stopped || this.failure) return null;
        if (started >= this.deadline) {
          this.diagnostics.deny(attempt, { dimension: "deadline" });
          return null;
        }
        const index = this.accounting(doc);
        if (attempt.role === "coordinator" && index.turns >= rootTurns) return "turn_limit";
        const adjusted = index.adjust(attempt.bucket, estimate);
        const reserve = this.finalization.reserve(attempt, adjusted, index, this.reviewing);
        const spend = index.spend(doc.compactions);
        const offer = allowance(this.limits, spend, adjusted, reserve);
        const limited = "dimension" in offer || offer.maxTokens < estimate.output;
        if (this.wait(attempt, index.pending, limited)) return "wait";
        if ("dimension" in offer) {
          this.diagnostics.deny(attempt, offer);
          return null;
        }
        const ticket = reservation(id, attempt, started, estimate, offer, index.last(attempt));
        doc.requests[id] = ticket;
        index.admit(ticket);
        this.diagnostics.observe(index.pending, index.spend(doc.compactions));
        return offer.maxTokens;
      }, ctx),
    );
  }
  reserve(estimate: Estimate, attempt: Attempt) {
    return Effect.gen({ self: this }, function* () {
      const id = crypto.randomUUID();
      if (attempt.role === "coordinator") this.finalization.coordinator = estimate;
      for (;;) {
        const changed = this.changed;
        const maxTokens = yield* this.#admit(id, estimate, attempt);
        if (maxTokens === "wait") {
          const remaining = Math.max(0, this.deadline - Date.now());
          yield* Deferred.await(changed).pipe(
            Effect.timeoutOption(remaining),
            Effect.interruptible,
          );
          continue;
        }
        if (maxTokens === "turn_limit") {
          this.failure = problem("Coordinator turn limit reached", "turn_limit");
          return yield* this.failure;
        }
        if (maxTokens === null) {
          const reason =
            this.failure ??
            (Date.now() >= this.deadline
              ? problem("Review deadline reached", "deadline")
              : problem("Review budget exhausted", "budget"));
          if (attempt.role === "coordinator" || attempt.role === "ask") this.failure = reason;
          return yield* reason;
        }
        return {
          id,
          maxTokens,
          settle: (
            usage?: Usage,
            output?: Digest,
            turn = false,
            content: AssistantMessage["content"] = [],
          ) => this.#settle({ id, usage, output, turn, content }),
        };
      }
    });
  }
  private wake() {
    return Effect.suspend(() => {
      const changed = this.changed;
      this.changed = Deferred.makeUnsafe<void>();
      return Deferred.succeed(changed, undefined);
    });
  }
  private async record(tx: Tx, { id, usage, output, turn, content }: Settlement) {
    const book = await tx.doc(ledger);
    const ticket = book.requests[id];
    if (!ticket || ticket.status !== "pending") return;
    const index = this.accounting(book);
    ticket.ended = Date.now();
    ticket.response = output ?? null;
    ticket.turn = turn;
    ticket.status = usage ? "settled" : "uncertain";
    if (usage) {
      const { input, output, cacheRead, cacheWrite, totalTokens, cost } = usage;
      ticket.actual = { input, output, cacheRead, cacheWrite, totalTokens, usd: cost.total };
    }
    const ready = ticket.role === "coordinator" && turn;
    if (this.job && ready) {
      const draft = await tx.doc(document);
      ticket.completion = delegated(content, draftState(this.job, draft.state), this.job);
    }
    index.settle(ticket);
    const spend = index.spend(book.compactions);
    this.diagnostics.observe(index.pending, spend);
    if (this.job) {
      const command = host(this.job.lease.run, { kind: "meter", spend }, ticket.ended, [
        "ticket",
        id,
      ]);
      await apply(tx, this.job, command);
    }
    return ready;
  }
  #settle(result: Settlement) {
    return durable(() => this.h.commit((tx) => this.record(tx, result), ctx)).pipe(
      Effect.flatMap((ready) =>
        ready ? Deferred.succeed(this.firstTurn, undefined).pipe(Effect.asVoid) : Effect.void,
      ),
      Effect.catch((e) =>
        Effect.sync(() => {
          this.failure = e;
        }),
      ),
      Effect.ensuring(this.wake()),
    );
  }
  reconcile(rows: readonly EntryRecord[]) {
    const { refs, compactions } = committed(rows);
    return durable(() =>
      this.h.commit(async (tx) => {
        const book = await tx.doc(ledger);
        book.compactions = compactions;
        if (this.job) this.diagnostics.spawns((await tx.doc(document)).failures);
        let cacheReadTokens = 0,
          cacheWriteTokens = 0;
        for (const ticket of Object.values(book.requests)) {
          const ref = refs.get(ticket.id);
          if (ref) ticket.entry = ref;
          cacheReadTokens += ticket.actual?.cacheRead ?? 0;
          cacheWriteTokens += ticket.actual?.cacheWrite ?? 0;
        }
        this.timings = timings(book);
        return { cacheReadTokens, cacheWriteTokens, compactions };
      }, ctx),
    );
  }
  spend(usage?: UsageState) {
    return durable(() => this.h.snapshot(ledger, ctx)).pipe(
      Effect.map((book) => {
        if (!book) return emptySpend;
        const spend = charges(book, usage);
        this.diagnostics.observe(this.accounting(book).pending, spend);
        return spend;
      }),
    );
  }
}
