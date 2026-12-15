import { Effect, Exit, Metric } from "effect";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import { unverified } from "./assess.ts";

const checks = Metric.counter("tenet.mechanical.checks.total");

export const check = Effect.fn("tenet.mechanical.check")(function* <R>(
  item: C.Obligation,
  work: Effect.Effect<E.ObligationAssessment, Error, R>,
) {
  const { binding, id, clause } = item;
  const tool = binding.kind === "native" ? binding.tool : binding.kind;
  const fields = { check: clause, tool, target: item.target, obligation: id };
  yield* Effect.annotateCurrentSpan(fields);
  const result = yield* work.pipe(
    Effect.catch((error) => Effect.succeed(unverified(id, error.message))),
    Effect.onExit((exit) => {
      if (Exit.isSuccess(exit)) return Effect.void;
      const status = Exit.hasInterrupts(exit) ? "interrupted" : "failed";
      return Effect.annotateCurrentSpan({ reused: false, status });
    }),
  );
  const reused = "proof" in result && result.proof.trace.reused;
  const status = result.outcome;
  yield* Effect.annotateCurrentSpan({ reused, status });
  yield* Metric.update(Metric.withAttributes(checks, { tool, status }), 1);
  yield* Effect.logDebug("Mechanical check completed", { ...fields, reused, status });
  return result;
});
