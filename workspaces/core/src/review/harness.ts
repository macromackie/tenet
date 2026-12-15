import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  Harness,
  MemoryStorage,
  UsageDoc,
  type HarnessOptions,
  type Conversation,
} from "@earendil-works/pi-durable";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { Clock, Effect, Option } from "effect";
import { durable, ReviewSessionError, type ReviewError } from "./errors.ts";
import type { Budget } from "./budget.ts";
import { costUsd, receipts } from "./meter.ts";

const open = Effect.fnUntraced(function* (options: HarnessOptions, directory?: string) {
  const storage =
    directory === undefined
      ? new MemoryStorage()
      : yield* durable(() => openNodeJsonlStorage(directory, context, { fsync: true }));
  return yield* durable(() => Harness.open(storage, options, context)).pipe(
    Effect.onError(() => durable(() => storage.close(context)).pipe(Effect.catch(Effect.logError))),
  );
});

const close = Effect.fnUntraced(function* (harness: Harness) {
  yield* durable(() => harness.close(context));
  const end = yield* durable(() => harness.closed);
  if (end.kind === "failed")
    return yield* new ReviewSessionError({ message: String(end.error), cause: end.error });
});

// Report cleanup errors through the same typed channel after all finalizers have run.
const scoped = Effect.fnUntraced(function* <T, A>(
  acquire: Effect.Effect<T, ReviewError>,
  release: (resource: T) => Effect.Effect<void, ReviewError>,
  use: (resource: T) => Effect.Effect<A, ReviewError>,
) {
  let failure: ReviewError | undefined;
  const value = yield* Effect.scoped(
    Effect.gen(function* () {
      const resource = yield* Effect.acquireRelease(acquire, (r) =>
        release(r).pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              failure = error;
              yield* Effect.logError(error);
            }),
          ),
        ),
      );
      return yield* use(resource);
    }),
  );
  if (failure) return yield* Effect.fail(failure);
  return value;
});

export function withHarness<A>(
  options: HarnessOptions,
  directory: string | undefined,
  use: (harness: Harness) => Effect.Effect<A, ReviewError>,
) {
  return scoped(open(options, directory), close, use);
}

const drain = Effect.fnUntraced(function* (
  harness: Harness,
  conversation: Conversation,
  budget: Budget,
  committed: ReturnType<typeof receipts>,
  fork: boolean,
) {
  const aborted = yield* Effect.exit(
    durable(() => conversation.abort(context, { background: true })),
  );
  const idle = yield* Effect.exit(durable(() => harness.waitForIdle(context)));
  const settled = yield* budget.charges();
  const usage = fork
    ? yield* durable(() => harness.snapshot(UsageDoc, conversation.id, context))
    : yield* durable(() => harness.usage(context));
  budget.costUsd = yield* costUsd(settled, committed, usage ?? { models: {}, tools: {} });
  yield* Effect.annotateCurrentSpan("cost_usd", budget.costUsd);
  if (budget.failure) return yield* budget.failure;
  yield* aborted;
  yield* idle;
});

export function dispatch<A>(
  harness: Harness,
  acquire: Effect.Effect<Conversation | null, ReviewError>,
  budget: Budget,
  fork: boolean,
  run: (conversation: Conversation) => Effect.Effect<A, ReviewError>,
) {
  const committed = receipts(harness);
  return scoped(
    acquire,
    (conversation) =>
      conversation ? drain(harness, conversation, budget, committed, fork) : Effect.void,
    (conversation) =>
      Effect.gen(function* () {
        if (!conversation) return null;
        const remaining = budget.deadline - (yield* Clock.currentTimeMillis);
        if (remaining > 0) {
          const value = yield* run(conversation).pipe(Effect.timeoutOption(remaining));
          if (Option.isSome(value)) return value.value;
        }
        budget.reason = "Semantic review deadline exceeded";
        return null;
      }),
  );
}
