import { Effect } from "effect";
import { type Inspection, unsafe } from "../inspection.ts";

export const assertionContainment = Effect.fnUntraced(function* (check: Inspection) {
  if (unsafe.test(check.path) && check.declared(check.path)) return;
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const assertion of facts?.assertions ?? []) {
    if (!assertion.validated)
      check.fail(
        assertion,
        "Unchecked " + assertion.kind + " assertion.",
        "The runtime value may violate the assumed type.",
        assertion.identity,
      );
  }
});
