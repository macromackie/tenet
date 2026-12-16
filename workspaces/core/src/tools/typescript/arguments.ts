import { assessArguments } from "../../contracts/index.ts";
import { Effect } from "effect";
import { fingerprint } from "../../snapshot/index.ts";
import type { TypeScriptFacts } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";

type Signature = TypeScriptFacts["functions"][number];

function signature(fn: Signature, options: boolean) {
  const key = (p: Signature["parameters"][number]) =>
    fingerprint([
      fn.owner,
      fn.name,
      p.name,
      p.destructured,
      p.rest,
      p.optional,
      p.hasDefault,
      p.optionLike,
    ]);
  const params = fn.parameters.map(key);
  const keys = options ? fn.parameters.filter((p) => p.optionLike).map(key) : params;
  return { id: fingerprint(params), keys };
}

const argumentsCheck = Effect.fnUntraced(function* (check: Inspection, mode: "options" | "inputs") {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const fn of facts?.functions ?? []) {
    const assessment = assessArguments(fn);
    if (!assessment?.[mode]) continue;
    const { flags } = assessment;
    const observed = flags.length
      ? fn.name + " takes positional options " + flags.map((p) => p.name).join(", ") + "."
      : fn.name + " takes " + fn.parameterCount + " positional inputs.";
    check.fail(
      flags[0] ?? fn,
      observed,
      "Callers can swap values or misread the meaning of a positional argument.",
      signature(fn, mode === "options"),
      "Use one object parameter with named fields.",
    );
  }
});

export function namedArguments(check: Inspection) {
  return argumentsCheck(check, "inputs");
}
export function namedOptions(check: Inspection) {
  return argumentsCheck(check, "options");
}
