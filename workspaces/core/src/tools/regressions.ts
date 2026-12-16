import { Effect } from "effect";
import {
  selectSubjects,
  type ChecklistPlan,
  type Project,
  type Rule,
  type Subject,
  type View,
  type PolicyChange,
  type Cell,
} from "../contracts/index.ts";
import { Inspection, type Check } from "./inspection.ts";
import type { Diagnostic, Evidence } from "./receipt.ts";
import { coverage } from "./coverage.ts";

export type Comparison = {
  base: View;
  scope: ChecklistPlan["scope"];
  cell: Cell;
  members: readonly Subject[];
  gaps: readonly string[];
};

export const comparison = Effect.fnUntraced(function* (input: {
  project: Project;
  scope: ChecklistPlan["scope"];
  cell: Cell;
  subjects: readonly Subject[];
  rule: Rule;
}) {
  const { project, scope, cell, subjects, rule } = input;
  const { base, comparisonGaps } = project;
  const gaps = [...comparisonGaps];
  const common = { base, scope, cell, gaps };
  if (scope === "all" || !cell.endsWith("/head") || !project.revision.baseSha)
    return { ...common, members: [] };
  const paths = new Set(subjects.map((s) => s.target));
  const selected = yield* selectSubjects(project, "base/base", rule, paths);
  if ("gap" in selected && selected.gap) gaps.push(selected.gap);
  return { ...common, members: selected.members };
});

type Evaluation = {
  changes: readonly PolicyChange[];
  view: View;
  subjects: readonly Subject[];
  rule: Rule;
  inspect: Check;
};
const evaluate = Effect.fnUntraced(function* ({
  view,
  subjects,
  rule,
  inspect,
  changes,
}: Evaluation) {
  const observations = [];
  const keys = new Map<Diagnostic, readonly string[]>();
  for (const item of subjects) {
    const check = new Inspection(view, item, rule, changes);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.gaps.add(e.message))));
    for (const [d, ids] of check.identities) keys.set(d, ids);
    observations.push(check.result());
  }
  const evidence = coverage(
    subjects.map((s) => s.id),
    observations,
  );
  function identities(d: Diagnostic) {
    return (keys.get(d) ?? [d.anchor]).map((key) => JSON.stringify([d.subject, key]));
  }
  const incomplete = new Set(observations.filter((o) => o.gaps.length).map((o) => o.id));
  return { evidence, identities, incomplete };
});

type Observations = Effect.Success<ReturnType<typeof evaluate>>;
function allowances({ evidence, identities }: Observations) {
  const counts = new Map<string, number>();
  for (const d of evidence.diagnostics)
    for (const key of identities(d)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return (key: string) => {
    const remaining = counts.get(key) ?? 0;
    if (!remaining) return false;
    counts.set(key, remaining - 1);
    return true;
  };
}

function compare(head: Observations, base: Observations, gaps: readonly string[]): Evidence {
  const take = allowances(base);
  const diagnostics: Diagnostic[] = [],
    inheritedDiagnostics: Diagnostic[] = [];
  for (const d of head.evidence.diagnostics) {
    const inherited = head.identities(d).map(take).every(Boolean);
    if (inherited) inheritedDiagnostics.push(d);
    else if (!gaps.length && !base.incomplete.has(d.subject)) diagnostics.push(d);
  }
  return {
    ...head.evidence,
    diagnostics,
    inheritedDiagnostics,
    gaps: [
      ...new Set([...head.evidence.gaps, ...gaps, ...base.evidence.gaps.map((g) => "Base: " + g)]),
    ],
  };
}

export const regressions = Effect.fnUntraced(function* (
  input: Evaluation,
  prior: Comparison | null,
) {
  const head = yield* evaluate(input);
  const { evidence } = head;
  if (!prior) return evidence;
  if (!prior.cell.endsWith("/head"))
    return { ...evidence, diagnostics: [], inheritedDiagnostics: evidence.diagnostics };
  if (prior.scope === "all") return evidence;
  if (
    !prior.gaps.length &&
    !evidence.diagnostics.length &&
    !evidence.gaps.length &&
    evidence.covered.length === input.subjects.length
  )
    return evidence;
  const base = yield* evaluate({ ...input, view: prior.base, subjects: prior.members });
  return compare(head, base, prior.gaps);
});
