import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";
import type { TypeScriptFacts } from "../../graph/index.ts";

function expected(fn: TypeScriptFacts["functions"][number]) {
  if (!fn.topLevel || !fn.owned || fn.form.startsWith("Effect.")) return;
  if (fn.generator || fn.factory || fn.typed) return;
  if (fn.returnsEffect) return "Wrap the operation with Effect.fn or Effect.fnUntraced.";
  if (fn.form !== "declaration" || fn.name === "default")
    return "Use a named function declaration.";
  return;
}

export const functionForm = Effect.fnUntraced(function* (check: Inspection) {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const fn of facts?.functions ?? []) {
    const guidance = expected(fn);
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
