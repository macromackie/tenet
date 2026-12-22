import type { TypeScriptFacts } from "../../graph/index.ts";

type Signature = TypeScriptFacts["functions"][number];

function independentInputs(fn: Signature) {
  return fn.parameterCount >= 2 && !fn.contextFirst && !fn.binaryPrimitive;
}

export function assessArguments(fn: Signature) {
  if (!fn.owned || fn.override || fn.comparator) return;
  const flags = fn.parameters.filter((p) => p.optionLike && !p.destructured && !p.rest);
  const independent = independentInputs(fn);
  const object = fn.parameterCount === 1 && fn.parameters[0]?.destructured;
  return {
    flags,
    inputs: independent || object ? independent : null,
    options: flags.length || object ? flags.length > 0 : null,
  };
}

export function assessForm(fn: Signature) {
  if (!fn.topLevel || !fn.owned || fn.form.startsWith("Effect.")) return;
  if (fn.generator || fn.factory || fn.typed) return;
  if (fn.returnsEffect) return "Wrap the operation with Effect.fn or Effect.fnUntraced.";
  if (fn.form !== "declaration" || fn.name === "default")
    return "Use a named function declaration.";
  return null;
}
