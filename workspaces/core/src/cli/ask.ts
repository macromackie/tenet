import { Effect, Layer, Schema } from "effect";
import * as E from "../evidence/index.ts";
import * as review from "../review/index.ts";
import { openHistory, type History } from "../storage/index.ts";
import type { Action, Services } from "./definitions.ts";
import { CliIO, CliIoError, ioError } from "./io.ts";
import { observeReview } from "./observability.ts";
import { answerText, followUpCost } from "./render/text.ts";
import { reviewOptions } from "./review.ts";

type Ask = Extract<Action, { cmd: "ask" }>;

const resolve = Effect.fnUntraced(function* (history: History, raw: string) {
  const target = yield* E.parseAskTarget(raw);
  const run = target.kind === "clause" ? null : target.run;
  const sealed = yield* history.read(run).pipe(
    Effect.mapError(
      (cause) =>
        new CliIoError({
          message: `Cannot verify ${run ?? "the latest run"}. Restore saved history or run tenet check again.`,
          cause,
        }),
    ),
  );
  if (!sealed)
    return yield* new CliIoError({
      message: `No saved check for ${raw}. Verify the run ID or run tenet check first.`,
    });
  return yield* E.resolveAskTarget(sealed, target);
});

export const ask = Effect.fnUntraced(function* (action: Ask, services: Services) {
  const io = yield* CliIO;
  const history = yield* openHistory(yield* io.cwd);
  const context = yield* resolve(history, action.target);
  const needsFinding = action.format === "json" && !context.finding;
  const copy = needsFinding ? null : yield* history.copySession(context.run);
  const options = copy ? yield* reviewOptions() : undefined;
  const job = { context, question: action.question, sessionCopyDir: copy?.directory ?? null };
  const observer = observeReview();
  const result = yield* review.ask(options ? { ...job, options } : job).pipe(
    Effect.provide(Layer.merge(review.reviewProviderLayer(services.provider), observer.layer)),
    Effect.onInterrupt(() =>
      observer.cost() > 0 ? io.err(followUpCost(observer.cost())).pipe(Effect.ignore) : Effect.void,
    ),
  );
  yield* Effect.annotateCurrentSpan("cost_usd", result.costUsd);
  if (action.format === "text") {
    yield* io.out(answerText(result, action.question));
    return 0 as const;
  }
  if (result.costUsd > 0) yield* io.err(followUpCost(result.costUsd));
  if (!result.report)
    return yield* new CliIoError({
      message: "No recorded finding anchors tenet.ask/1 JSON for this target. Use --format text.",
    });
  const json = yield* Schema.encodeEffect(Schema.fromJsonString(E.AskReport))(result.report).pipe(
    Effect.mapError(ioError),
  );
  yield* io.out(json + "\n");
  return 0 as const;
});
