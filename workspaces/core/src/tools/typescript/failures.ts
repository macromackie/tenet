import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";

export const typedFailures = Effect.fnUntraced(function* (check: Inspection) {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const test of facts?.failureTests ?? [])
    check.fail(
      test,
      "Control flow tests failure text with " + test.predicate + ".",
      "Changing diagnostic wording can change behavior.",
      test.identity,
    );
});
