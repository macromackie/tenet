import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { FileRole, PackageNode, TypeScriptFacts } from "../../graph/index.ts";
import { assessArguments, assessForm } from "./function-conventions.ts";
import { applies } from "../policy/source-kinds.ts";
import { evaluateName, ordinaryName } from "./filename-grammar.ts";
import type { View } from "../policy/project-view.ts";
import { compare, Text } from "../policy/policy-values.ts";

export const Convention = Schema.Struct({
  topic: Schema.Literals(["filename", "function", "inputs"]),
  samples: Schema.Natural,
  dominant: Schema.NullOr(Text),
  styles: Schema.Array(Schema.Struct({ style: Text, count: Schema.Natural })),
});
export type Convention = typeof Convention.Type;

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

export const Recommendation = Schema.Struct({
  topic: Schema.Literals(["filename", "function", "inputs", "options"]),
  rule: Text,
  guidance: Text,
  eligible: Schema.Natural,
  conflicting: Schema.Natural,
});
export type Recommendation = typeof Recommendation.Type;

const topics = new Map<string, Recommendation["topic"]>([
  ["typescript@2#filename-grammar", "filename"],
  ["typescript@2#function-form", "function"],
  ["typescript@2#named-arguments", "inputs"],
  ["typescript@2#named-options", "options"],
]);

type Target = { view: View; path: string; owner: PackageNode | null; role: FileRole };

function recommendations({ view, path, role, samples }: Target & { samples: Samples }) {
  if (role !== "production") return [];
  const result: Recommendation[] = [];
  for (const { clause, text } of view.policy.packs.flatMap((pack) => pack.rules)) {
    const topic = topics.get(clause);
    if (topic && applies(clause, path))
      result.push({ topic, rule: clause, guidance: text, ...samples.counts[topic] });
  }
  return result;
}

class Samples {
  readonly names: string[] = [];
  readonly forms: string[] = [];
  readonly inputs: string[] = [];
  readonly counts = {
    filename: { eligible: 0, conflicting: 0 },
    function: { eligible: 0, conflicting: 0 },
    inputs: { eligible: 0, conflicting: 0 },
    options: { eligible: 0, conflicting: 0 },
  };

  count({ topic, conflict }: { topic: Recommendation["topic"]; conflict: boolean | null }) {
    if (conflict === null) return;
    this.counts[topic].eligible++;
    if (conflict) this.counts[topic].conflicting++;
  }

  observe(facts: TypeScriptFacts) {
    for (const fn of facts.functions) {
      if (!fn.topLevel || !fn.owned) continue;
      const form = formsByKind.get(fn.form);
      if (form) this.forms.push(form);
      if (fn.parameterCount > 1) this.inputs.push("positional inputs");
      else if (fn.parameters[0]?.destructured) this.inputs.push("object inputs");
      const guidance = assessForm(fn);
      if (guidance !== undefined) this.count({ topic: "function", conflict: guidance !== null });
      const args = assessArguments(fn);
      if (!args) continue;
      this.count({ topic: "inputs", conflict: args.inputs });
      this.count({ topic: "options", conflict: args.options });
    }
  }

  describe() {
    return [
      ...summarize("filename", this.names),
      ...summarize("function", this.forms),
      ...summarize("inputs", this.inputs),
    ];
  }
}

function eligible(view: View, sibling: string) {
  const entry = view.snapshot.file(sibling);
  return entry && entry.mode !== "symlink" && /\.(?:[cm]?ts|tsx)$/u.test(sibling);
}

function naming({ view, path, role, owner }: Target) {
  const filenameRoles = view.policy.config?.policy.filenameRoles;
  const name = evaluateName({ path, owner, role, snapshot: view.snapshot, filenameRoles });
  return {
    ...(filenameRoles ? { filenameRoles } : {}),
    nameConforms: name.conforms,
    nameReason: name.reason,
    suggestedName: name.suggestion,
  };
}

export const conventions = Effect.fn("tenet.contracts.conventions")(function* (target: Target) {
  const { view, path, owner } = target;
  const samples = new Samples();
  const filenameRoles = view.policy.config?.policy.filenameRoles;
  for (const sibling of view.snapshot.list(posix.dirname(path))) {
    if (sibling === path || !eligible(view, sibling)) continue;
    const role = yield* view.graph.role(sibling);
    if (role.gaps.length || role.value.role !== "production") continue;
    const input = {
      path: sibling,
      owner,
      role: role.value.role,
      filenameRoles,
    };
    const style = ordinaryName(input);
    if (!style) continue;
    const facts = yield* view.graph.typescriptFacts(sibling);
    if (facts.gaps.length || !facts.value) continue;
    samples.names.push(style);
    samples.count({ topic: "filename", conflict: evaluateName(input).conforms === false });
    samples.observe(facts.value);
  }
  return {
    ...naming(target),
    conventions: samples.describe(),
    recommendations: recommendations({ ...target, samples }),
  };
});
