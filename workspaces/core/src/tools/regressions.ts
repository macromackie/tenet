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
import { Inspection, type Check, type Pair, type RegressionCheck } from "./inspection.ts";
import type { Diagnostic, Evidence, ComputationDisposition } from "./receipt.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { coverage } from "./coverage.ts";

export type Comparison = Pair & {
  scope: ChecklistPlan["scope"];
  cell: Cell;
  gaps: readonly string[];
};

function baselineFor(project: Project, cell: Cell): { cell: Cell; view: View } {
  if (cell === "head/head")
    return { cell: "head/base", view: { ...project.base, policy: project.head.policy } };
  return { cell: "base/base", view: project.base };
}

export const comparison = Effect.fnUntraced(function* (input: {
  project: Project;
  scope: ChecklistPlan["scope"];
  cell: Cell;
  subjects: readonly Subject[];
  rule: Rule;
  paired: boolean;
}) {
  const { project, scope, cell, subjects, rule, paired } = input;
  const baseline = baselineFor(project, cell);
  const gaps = [...project.comparisonGaps];
  const changes = paired ? project.revision.changes : [];
  const common = { base: baseline.view, scope, cell, gaps, changes };
  if (!cell.endsWith("/head") || (scope === "all" && !paired)) return { ...common, members: [] };
  if (!project.revision.baseSha) {
    if (paired) gaps.push("Unavailable comparison for " + rule.clause);
    return { ...common, members: [] };
  }
  const paths = paired ? undefined : new Set(subjects.map((s) => s.target));
  const selected = yield* selectSubjects(project, baseline.cell, rule, paths);
  if ("gap" in selected && selected.gap) gaps.push(selected.gap);
  return { ...common, members: selected.members };
});

export function comparisonKey(project: Project, prior: Comparison) {
  return fingerprint([
    prior.cell,
    prior.scope,
    project.base.snapshot.id,
    project.head.snapshot.id,
    project.base.policy.digest,
    project.head.policy.digest,
    prior.members,
    prior.changes,
    prior.gaps,
  ]);
}

type Evaluation = {
  changes: readonly PolicyChange[];
  view: View;
  subjects: readonly Subject[];
  rule: Rule;
  inspect: Check;
};
function combine(
  ...results: readonly (ComputationDisposition | undefined)[]
): ComputationDisposition {
  if (results.includes("invalid")) return "invalid";
  if (results.includes("interrupted")) return "interrupted";
  if (results.includes("missing-prerequisite")) return "missing-prerequisite";
  return results.includes("deterministic-limitation") ? "deterministic-limitation" : "complete";
}
const evaluate = Effect.fnUntraced(function* ({
  view,
  subjects,
  rule,
  inspect,
  changes,
}: Evaluation) {
  const observations = [];
  const sites = new Map<string, Digest>();
  const keys = new Map<Diagnostic, readonly string[]>();
  for (const item of subjects) {
    const check = new Inspection(view, item, rule, changes);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.reject(e.message))));
    for (const [d, ids] of check.identities) keys.set(d, ids);
    observations.push(check.result());
    for (const [reason, id] of check.macroSites) sites.set(reason, id);
  }
  const evidence = coverage(
    subjects.map((s) => s.id),
    observations,
  );
  function identities(d: Diagnostic) {
    return (keys.get(d) ?? [d.anchor]).map((key) => JSON.stringify([d.subject, key]));
  }
  const incomplete = new Set(observations.filter((o) => o.gaps.length).map((o) => o.id));
  const disposition = combine(...new Set(observations.map((o) => o.disposition)));
  const status =
    evidence.gaps.length && disposition === "complete" ? ("invalid" as const) : disposition;
  const macroSites = Array.from(sites, ([reason, id]) => ({ reason, id }));
  return { evidence: { ...evidence, macroSites, disposition: status }, identities, incomplete };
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
    disposition: gaps.length
      ? "missing-prerequisite"
      : combine(head.evidence.disposition, base.evidence.disposition),
    diagnostics,
    inheritedDiagnostics,
    macroSites: [
      ...head.evidence.macroSites,
      ...base.evidence.macroSites.map((s) => ({ ...s, reason: "Base: " + s.reason })),
    ],
    gaps: [
      ...new Set([...head.evidence.gaps, ...gaps, ...base.evidence.gaps.map((g) => "Base: " + g)]),
    ],
  };
}

const absolute = Effect.fnUntraced(function* (
  input: Evaluation,
  head: Observations,
  prior: Comparison,
) {
  const { evidence } = head;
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

export const regressions = Effect.fnUntraced(function* (
  input: Evaluation,
  prior: Comparison | null,
  paired?: RegressionCheck["paired"],
) {
  const head = yield* evaluate(input);
  const { evidence } = head;
  if (!prior) return evidence;
  if (!prior.cell.endsWith("/head"))
    return { ...evidence, diagnostics: [], inheritedDiagnostics: evidence.diagnostics };
  if (!paired) return yield* absolute(input, head, prior);
  if (prior.gaps.length) {
    const result = yield* absolute(input, head, prior);
    return {
      ...result,
      disposition: "missing-prerequisite" as const,
      covered: [],
      gaps: [...new Set([...result.gaps, ...prior.gaps])],
    };
  }

  // A deleted check may have no head diagnostic. A paired finding is already a delta.
  const pair = yield* evaluate({ ...input, inspect: (check) => paired(check, prior) });
  const result = yield* absolute(input, head, prior);
  return {
    ...result,
    disposition: combine(result.disposition, pair.evidence.disposition),
    covered: result.covered.filter((id) => !pair.incomplete.has(id)),
    diagnostics: [...result.diagnostics, ...pair.evidence.diagnostics],
    gaps: [...new Set([...result.gaps, ...pair.evidence.gaps])],
  };
});
