import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  Harness,
  MemoryStorage,
  createRegistry,
  type HarnessOptions,
  type HarnessSettings,
} from "@earendil-works/pi-durable";
import { createModels } from "@earendil-works/pi-ai";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { Effect } from "effect";
import { problem, type CheckError } from "../check/index.ts";
import { durable } from "./errors.ts";
export { ctx };
export const settings = {
  toolExecution: "parallel",
  stream: { maxRetries: 0, cacheRetention: "long", deferred: false },
  retry: { enabled: true, maxRetries: 1 },
  compaction: { enabled: false, backgroundTokens: 0 },
  afterFailedRun: "withdraw",
} satisfies HarnessSettings;
export const open = Effect.fn("tenet.review.open")(function* (
  directory: string | null,
  options: HarnessOptions,
) {
  const storage =
    directory === null
      ? new MemoryStorage()
      : yield* durable(() =>
          openNodeJsonlStorage(
            directory,
            ctx,
            options.readOnly
              ? { readOnly: true }
              : {
                  fsync: !(
                    process.env.NODE_ENV === "test" && process.env.TENET_TEST_NO_FSYNC === "1"
                  ),
                },
          ),
        );
  return yield* durable(() => Harness.open(storage, options, ctx)).pipe(
    Effect.onError(() => durable(() => storage.close(ctx)).pipe(Effect.orDie)),
  );
});
export const close = Effect.fn("tenet.review.close")(function* (h: Harness) {
  yield* durable(() => h.close(ctx));
  const end = yield* durable(() => h.closed);
  if (end.kind === "failed") return yield* problem("Failed to flush Pi journal", "journal");
});
export function scopedHarness<A>(
  dir: string | null,
  options: HarnessOptions,
  use: (h: Harness) => Effect.Effect<A, CheckError>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const h = yield* Effect.acquireRelease(open(dir, options), (h) =>
        close(h).pipe(Effect.orDie),
      );
      return yield* use(h);
    }),
  );
}
export function inspect<A>(dir: string, use: (h: Harness) => Effect.Effect<A, CheckError>) {
  return scopedHarness(
    dir,
    { models: createModels(), registry: createRegistry(), readOnly: true },
    use,
  );
}
