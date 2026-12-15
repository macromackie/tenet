import { Effect, Exit, Schema } from "effect";
import type { ClassifierContext, ClassifierResult, Models } from "@earendil-works/pi-ai";
import type * as C from "../contracts/index.ts";
import type { Config } from "./models.ts";
import { MeterUsage, type Budget } from "./budget.ts";
import { estimate } from "./meter.ts";
import { attributes, response } from "./tracing.ts";
import { modelError } from "./errors.ts";

function question({ subject, clause, scope }: C.Obligation): ClassifierContext {
  return {
    state: { subject, clause, scope },
    questions: {
      depth: {
        type: "choice",
        instructions: "Choose investigation depth.",
        criteria: { fast: "Local check", standard: "Trace callers", deep: "Cross-module behavior" },
      },
    },
  };
}

const fallback = { depth: "standard" } as const;
export const classify = Effect.fn("tenet.review.classify")(
  function* (item: C.Obligation, models: Models, options: Config, budget: Budget) {
    yield* attributes({ role: "classifier", id: item.id }, "openrouter/typesafe/jev-1.14", "off");
    if (!options.classify) return fallback;
    const model = models.getModelOfType("classifier", "openrouter", "typesafe/jev-1.14");
    if (!model) return fallback;
    const call = yield* options.provider.routing(models);
    if (!call) return fallback;
    const context = question(item);
    const result = yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const ticket = yield* budget.reserve(estimate(context, model.cost, 1));
        return yield* restore(
          Effect.tryPromise({
            try: (signal) => call(model, context, { maxRetries: 0, signal }),
            catch: modelError,
          }),
        ).pipe(
          Effect.onExit((exit) =>
            ticket.settle(Exit.isSuccess(exit) ? exit.value.usage : undefined),
          ),
        );
      }),
    );
    if (result.usage) yield* Schema.decodeUnknownEffect(MeterUsage)(result.usage);
    yield* response(result);
    return routing(result);
  },
  Effect.catch(() => Effect.succeed(fallback)),
);
function routing(result: ClassifierResult) {
  const answer = result.answers.depth;
  const choice = result.stopReason === "stop" && answer?.type === "choice" ? answer.choice : "";
  const depth = choice === "fast" || choice === "deep" ? choice : "standard";
  return { depth, usage: result.usage };
}
