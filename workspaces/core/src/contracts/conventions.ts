import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { PackageNode, TypeScriptFacts } from "../graph/index.ts";
import { ordinaryName } from "./naming.ts";
import type { View } from "./project.ts";
import { compare, Text } from "./validate.ts";

export const Convention = Schema.Struct({
  topic: Schema.Literals(["filename", "function", "inputs"]),
  samples: Schema.Natural,
  dominant: Schema.NullOr(Text),
  styles: Schema.Array(Schema.Struct({ style: Text, count: Schema.Natural })),
});
type Convention = typeof Convention.Type;

function summarize(topic: Convention["topic"], values: string[]): Convention[] {
  const samples = values.length;
  if (samples < 3) return [];
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const styles = [...counts]
    .map(([style, count]) => ({ style, count }))
    .sort((a, b) => b.count - a.count || compare(a.style, b.style));
  const [first] = styles;
  const dominant = first && first.count * 5 >= samples * 4 ? first.style : null;
  return [{ topic, samples, dominant, styles }];
}

const formsByKind = new Map([
  ["declaration", "function declarations"],
  ["arrow", "arrow functions"],
  ["function", "function expressions"],
  ["Effect.fn", "Effect wrappers"],
  ["Effect.fnUntraced", "Effect wrappers"],
]);

function observe(facts: TypeScriptFacts, forms: string[], inputs: string[]) {
  for (const fn of facts.functions) {
    if (!fn.topLevel || !fn.owned || fn.callback) continue;
    const form = formsByKind.get(fn.form);
    if (form) forms.push(form);
    if (fn.parameterCount > 1) inputs.push("positional inputs");
    else if (fn.parameters[0]?.destructured) inputs.push("object inputs");
  }
}

function eligible(view: View, sibling: string) {
  const entry = view.snapshot.file(sibling);
  return entry && entry.mode !== "symlink" && /\.(?:[cm]?ts|tsx)$/u.test(sibling);
}

export const conventions = Effect.fn("tenet.contracts.conventions")(function* ({
  view,
  path,
  owner,
}: {
  view: View;
  path: string;
  owner: PackageNode | null;
}) {
  const names: string[] = [],
    forms: string[] = [],
    inputs: string[] = [];
  for (const sibling of view.snapshot.list(posix.dirname(path))) {
    if (sibling === path || !eligible(view, sibling)) continue;
    const role = yield* view.graph.role(sibling);
    if (role.gaps.length || role.value.role !== "production") continue;
    const name = ordinaryName({ path: sibling, owner, role: role.value.role });
    if (!name) continue;
    const facts = yield* view.graph.typescriptFacts(sibling);
    if (facts.gaps.length || !facts.value) continue;
    names.push(name);
    observe(facts.value, forms, inputs);
  }
  if (names.length < 3) return [];
  return [
    ...summarize("filename", names),
    ...summarize("function", forms),
    ...summarize("inputs", inputs),
  ];
});
