import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";
import { assessForm } from "../../contracts/index.ts";

export const functionForm = Effect.fnUntraced(function* (check: Inspection) {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const fn of facts?.functions ?? []) {
    const guidance = assessForm(fn);
    if (guidance)
      check.fail(
        fn,
        fn.name + " uses " + fn.form + " form.",
        "The declaration obscures the distinction between a function and an Effect operation.",
        JSON.stringify([fn.owner, fn.name, fn.returnsEffect]),
        guidance,
      );
  }
});
