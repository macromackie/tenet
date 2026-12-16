import { Deferred, Effect, Fiber } from "effect";
import { type Harness, type UsageState } from "@earendil-works/pi-durable";
import type { Usage } from "@earendil-works/pi-ai";
import { emptySpend, problem, host, type ReviewJob, type CheckError } from "../check/index.ts";
import type { ReviewOptions } from "./provider.ts";
import { durable } from "./errors.ts";
import { apply } from "./document.ts";
import { ctx } from "./harness.ts";
import { ledger, validLedger, reservation, committed, type Attempt } from "./ledger.ts";
import { charges, allowance, headroom, adjust } from "./charges.ts";
import type { Estimate } from "./estimate.ts";
import type { Digest } from "../snapshot/index.ts";
import { entries } from "./archive.ts";
import { rootTurns } from "./continuation.ts";
export class Budget {
  counts?: { cacheReadTokens: number; cacheWriteTokens: number; compactions: number };
  readonly pending = new Set<Fiber.Fiber<void, CheckError>>();
  stopped = false;
  private changed = Deferred.makeUnsafe<void>();
  private root?: Estimate;
  challenge?: Estimate;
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
        return true;
      }, ctx),
    ).pipe(
      Effect.flatMap((ok) => (ok ? Effect.void : Effect.fail(problem("Invalid budget ledger")))),
    );
  }
  private headroom(role: string, estimate: Estimate) {
    // Scale projected output for small runs without reducing the per-request ceiling.
    const cap = Math.floor(this.limits.maxTokens / 40);
    const turn = (e: Estimate) => ({ ...e, output: Math.min(e.output, cap) });
    return headroom(role, turn(this.root ?? estimate), turn(this.challenge ?? estimate));
  }
  private admit(id: string, estimate: Estimate, attempt: Attempt) {
    return durable(() =>
      this.h.commit(async (tx) => {
        const doc = await tx.doc(ledger);
        const started = Date.now();
        if (this.stopped || started >= this.deadline || this.failure) return null;
        const reserve = this.headroom(attempt.role, estimate);
        const offer = allowance(
          this.limits,
          charges(doc),
          adjust(doc, attempt.bucket, estimate),
          reserve,
        );
        const requests = Object.values(doc.requests);
        if (
          attempt.role === "coordinator" &&
          requests.filter((r) => r.role === "coordinator" && r.turn).length >= rootTurns
        )
          return "turn_limit";
        if (
          (!offer || offer.maxTokens < estimate.output) &&
          requests.some((r) => r.status === "pending")
        )
          return "wait";
        if (!offer) return null;
        doc.requests[id] = reservation(id, attempt, started, estimate, offer, doc);
        return offer.maxTokens;
      }, ctx),
    );
  }
  reserve(estimate: Estimate, attempt: Attempt) {
    return Effect.gen({ self: this }, function* () {
      const id = crypto.randomUUID();
      if (attempt.role === "coordinator") this.root = estimate;
      for (;;) {
        const changed = this.changed;
        const maxTokens = yield* this.admit(id, estimate, attempt);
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
          settle: (usage?: Usage, output?: Digest, turn = false) =>
            this.settle(id, usage, output, turn),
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
  private settle(id: string, usage?: Usage, output?: Digest, turn = false) {
    return durable(() =>
      this.h.commit(async (tx) => {
        const book = await tx.doc(ledger);
        const ticket = book.requests[id];
        if (!ticket || ticket.status !== "pending") return;
        ticket.ended = Date.now();
        ticket.response = output ?? null;
        ticket.turn = turn;
        ticket.status = usage ? "settled" : "uncertain";
        if (usage) {
          const { input, output, cacheRead, cacheWrite, totalTokens, cost } = usage;
          ticket.actual = { input, output, cacheRead, cacheWrite, totalTokens, usd: cost.total };
        }
        if (this.job) {
          const command = host(
            this.job.lease.run,
            { kind: "meter", spend: charges(book) },
            ticket.ended,
            ["ticket", id],
          );
          await apply(tx, this.job, command);
        }
      }, ctx),
    ).pipe(
      Effect.catch((e) =>
        Effect.sync(() => {
          this.failure = e;
        }),
      ),
      Effect.ensuring(this.wake()),
    );
  }
  reconcile() {
    return Effect.gen({ self: this }, function* () {
      const { refs, compactions } = committed(yield* entries(this.h));
      return yield* durable(() =>
        this.h.commit(async (tx) => {
          const book = await tx.doc(ledger);
          book.compactions = compactions;
          let cacheReadTokens = 0,
            cacheWriteTokens = 0;
          for (const ticket of Object.values(book.requests)) {
            const ref = refs.get(ticket.id);
            if (ref) ticket.entry = ref;
            cacheReadTokens += ticket.actual?.cacheRead ?? 0;
            cacheWriteTokens += ticket.actual?.cacheWrite ?? 0;
          }
          return { cacheReadTokens, cacheWriteTokens, compactions };
        }, ctx),
      );
    });
  }
  spend(usage?: UsageState) {
    return durable(() => this.h.snapshot(ledger, ctx)).pipe(
      Effect.map((book) => (book ? charges(book, usage) : emptySpend)),
    );
  }
}
