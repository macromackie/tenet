import { Clock, Deferred, Effect, Schema } from "effect";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { ReviewBudgetError, durable } from "./errors.ts";
import { defineDoc, type Harness, type Tx } from "@earendil-works/pi-durable";
import type { Usage } from "@earendil-works/pi-ai";

const amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const Limits = Schema.Struct({
  maxTokens: Schema.Natural,
  maxUsd: amount,
  maxWallMs: amount,
  maxSpawns: Schema.Natural,
  maxConcurrency: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type ReviewLimits = typeof Limits.Type;
const Charge = Schema.Struct({ tokens: Schema.Natural, usd: amount });
type Charge = typeof Charge.Type;
const requests = Schema.Record(
  Schema.String,
  Schema.Struct({ ...Charge.fields, bucket: Schema.NonEmptyString }),
);
const Ledger = Schema.Struct({
  deadline: amount,
  spawns: Schema.Natural,
  active: Schema.Natural,
  spent: Charge,
  pending: requests,
  settled: requests,
  uncertain: requests,
});
const Estimate = Schema.Struct({
  input: Schema.Natural,
  output: Schema.Natural,
  inputRate: amount,
  outputRate: amount,
});
type Estimate = typeof Estimate.Type;
export const MeterUsage = Schema.Struct({
  totalTokens: Schema.Natural,
  cost: Schema.Struct({ total: amount }),
});
function budgetError(cause: unknown) {
  return new ReviewBudgetError({ message: String(cause), cause });
}
function validate<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema)(raw).pipe(Effect.mapError(budgetError));
}

const ledger = defineDoc<typeof Ledger.Type>({
  kind: "tenet.budget",
  scope: "session",
  version: 1,
  initial: () => ({
    deadline: 0,
    spawns: 0,
    active: 0,
    spent: { tokens: 0, usd: 0 },
    pending: {},
    settled: {},
    uncertain: {},
  }),
  checkpointWhen: (...args) => args[2].deltasSinceBase >= 32,
});

function add(total: { tokens: number; usd: number }, amount: Charge) {
  total.tokens += amount.tokens;
  total.usd += amount.usd;
}

function allowance(estimate: Estimate, tokens: number, usd: number) {
  const { input, output, inputRate, outputRate } = estimate;
  const remaining = usd * 1e6 - input * inputRate;
  if (remaining <= 0 || tokens <= input) return null;
  const affordable = outputRate ? Math.floor(remaining / outputRate) : output;
  const maxTokens = Math.floor(Math.min(output, tokens - input, affordable));
  if (maxTokens < 1) return null;
  const cost = (input * inputRate + maxTokens * outputRate) / 1e6;
  return { maxTokens, charge: { tokens: input + maxTokens, usd: cost } };
}

const document = Effect.fnUntraced(function* (tx: Tx) {
  const doc = yield* durable(() => tx.doc(ledger));
  doc.settled ??= {};
  doc.uncertain ??= {};
  yield* validate(Ledger, doc);
  return doc;
});

export class Budget {
  private harness?: Harness;
  private changed = Deferred.makeUnsafe<void>();
  deadline: number;
  reason = "";
  costUsd = 0;
  failure?: ReviewBudgetError;
  private constructor(
    private readonly limits: ReviewLimits,
    start: number,
  ) {
    this.deadline = start + limits.maxWallMs;
  }
  static make(limits: ReviewLimits) {
    return Effect.gen(function* () {
      const valid = yield* validate(Limits, limits);
      return new Budget(valid, yield* Clock.currentTimeMillis);
    });
  }

  open(harness: Harness) {
    return Effect.gen({ self: this }, function* () {
      this.harness = harness;
      this.deadline = yield* durable(() =>
        harness.commit((tx) => Effect.runPromise(this.recover(tx)), context),
      );
    });
  }

  private recover(tx: Tx) {
    return Effect.map(document(tx), (doc) => {
      doc.deadline ||= this.deadline;
      for (const [id, reservation] of Object.entries(doc.pending)) {
        doc.uncertain[id] = { ...reservation };
        add(doc.spent, reservation);
      }
      doc.pending = {};
      return doc.deadline;
    });
  }

  charges() {
    return Effect.gen({ self: this }, function* () {
      const harness = this.harness;
      if (!harness) return yield* budgetError("Budget is not open");
      const doc = yield* durable(() => harness.snapshot(ledger, context));
      return (yield* validate(Ledger, doc)).settled;
    });
  }

  private exhausted() {
    this.reason = "Semantic review budget exhausted";
    return new ReviewBudgetError({ message: this.reason });
  }

  spawn(tx: Tx) {
    return Effect.gen({ self: this }, function* () {
      const doc = yield* document(tx);
      if (doc.spawns >= this.limits.maxSpawns || (yield* Clock.currentTimeMillis) >= doc.deadline)
        return yield* this.exhausted();
      if (doc.active >= this.limits.maxConcurrency) return false;
      doc.spawns++;
      doc.active++;
      return true;
    });
  }

  releaseChild(tx: Tx) {
    return Effect.gen(function* () {
      const doc = yield* document(tx);
      if (!doc.active) return yield* budgetError("No active review");
      doc.active--;
    });
  }

  private admit(tx: Tx, estimate: Estimate, key: string, bucket: string) {
    return Effect.gen({ self: this }, function* () {
      const doc = yield* document(tx);
      if ((yield* Clock.currentTimeMillis) >= doc.deadline) return yield* this.exhausted();
      const pending = Object.values(doc.pending);
      if (pending.length >= this.limits.maxConcurrency) return null;
      const total = { ...doc.spent };
      for (const charge of pending) add(total, charge);
      const offer = allowance(
        estimate,
        this.limits.maxTokens - total.tokens,
        this.limits.maxUsd - total.usd,
      );
      if (!offer && !pending.length) return yield* this.exhausted();
      if (!offer) return null;
      doc.pending[key] = { ...offer.charge, bucket };
      return offer.maxTokens;
    });
  }

  reserve(estimate: Estimate, bucket = "tools/classify") {
    return Effect.gen({ self: this }, function* () {
      const harness = this.harness;
      if (!harness) return yield* budgetError("Budget is not open");
      if (Object.values(this.limits).includes(0)) return yield* this.exhausted();
      yield* validate(Estimate, estimate);
      const key = crypto.randomUUID();
      for (;;) {
        const changed = this.changed;
        const maxTokens = yield* durable(() =>
          harness.commit((tx) => Effect.runPromise(this.admit(tx, estimate, key, bucket)), context),
        );
        if (maxTokens !== null)
          return {
            id: key,
            maxTokens,
            settle: (usage?: Usage, source = bucket) => this.settle(harness, key, source, usage),
          };
        yield* Effect.interruptible(Deferred.await(changed));
      }
    }).pipe(Effect.mapError(budgetError));
  }

  private settle(harness: Harness, key: string, bucket: string, usage?: Usage) {
    const update = Effect.fnUntraced(function* (tx: Tx) {
      const doc = yield* document(tx);
      const reserved = doc.pending[key];
      if (!reserved) return yield* budgetError("Unknown reservation");
      if (usage) {
        const valid = yield* validate(MeterUsage, usage);
        const charge = { tokens: valid.totalTokens, usd: valid.cost.total, bucket };
        doc.settled[key] = charge;
        add(doc.spent, charge);
      } else {
        doc.uncertain[key] = { ...reserved };
        add(doc.spent, reserved);
      }
      delete doc.pending[key];
    });
    return durable(() => harness.commit((tx) => Effect.runPromise(update(tx)), context)).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => {
          this.failure = budgetError(cause);
        }),
      ),
      Effect.ensuring(
        Effect.suspend(() => {
          const changed = this.changed;
          this.changed = Deferred.makeUnsafe<void>();
          return Deferred.succeed(changed, undefined);
        }),
      ),
    );
  }
}
