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
import { Inspection, type Check, type RegressionCheck } from "./inspection.ts";
import type { Diagnostic, Evidence, ComputationDisposition, Basis } from "./receipt.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { toolsError } from "./errors.ts";
import { coverage } from "./coverage.ts";

type Request = {
  project: Project;
  scope: ChecklistPlan["scope"];
  cell: Cell;
  subjects: readonly Subject[];
  rule: Rule;
  paired: boolean;
  local?: boolean | undefined;
  mode?: "authority" | "ceiling" | undefined;
};

function manifests({ view, paths }: { view: View; paths: Set<string> }) {
  const files = view.snapshot.manifest.members.filter(
    (m) =>
      paths.has(m.path) ||
      /(?:^|\/)(?:\.gitattributes|package\.json|Cargo\.toml|pyproject\.toml)$/u.test(m.path),
  );
  return fingerprint(files);
}

const verifiedMoves = Effect.fnUntraced(function* ({
  project,
  paths,
}: {
  project: Project;
  paths: Set<string>;
}) {
  const moves = new Map<string, string>();
  for (const { before, after, match } of project.revision.changes) {
    if (match !== "exact" || !before || !after || !paths.has(after.path)) continue;
    const old = yield* project.base.graph.owner(before.path);
    const next = yield* project.head.graph.owner(after.path);
    if (old.gaps.length + next.gaps.length || old.value?.manifest !== next.value?.manifest)
      continue;
    moves.set(after.path, before.path);
    paths.add(before.path);
  }
  return moves;
}, Effect.mapError(toolsError));

export const comparison = Effect.fnUntraced(function* (request: Request) {
  const { project, scope, cell, subjects, rule, paired, local } = request;
  const policy = cell.startsWith("head/") ? project.head.policy : project.base.policy;
  const base = { ...project.base, policy };
  const head = cell.endsWith("/head");
  const baseline = cell.startsWith("head/") ? "head/base" : "base/base";
  const gaps = [...project.comparisonGaps];
  const paths = new Set(subjects.map((s) => s.target));
  const moves = head ? yield* verifiedMoves({ project, paths }) : new Map<string, string>();
  const changes = paired ? project.revision.changes : [];
  if (paired && head && !project.revision.baseSha)
    gaps.push("Unavailable comparison for " + rule.clause);
  const identity = (view: View) => (local ? manifests({ view, paths }) : view.snapshot.id);
  const key = fingerprint([
    scope,
    cell,
    gaps,
    head ? identity(project.head) : null,
    identity(base),
    project.base.policy.digest,
    !!project.revision.baseSha,
    [...moves],
    changes,
  ]);
  const select = Effect.fnUntraced(function* () {
    if (!project.revision.baseSha) return { members: [], gaps };
    const result = yield* selectSubjects(project, baseline, rule, local ? paths : undefined);
    const problem = "gap" in result && result.gap;
    return { members: result.members, gaps: problem ? [...gaps, problem] : gaps };
  });
  return { base, key, cell, scope, changes, gaps, moves, select, mode: request.mode };
});
export type Comparison = Effect.Success<ReturnType<typeof comparison>>;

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
  const sizes = new Map<string, number>();
  const keys = new Map<Diagnostic, readonly string[]>();
  for (const item of subjects) {
    const check = new Inspection(view, item, rule, changes);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.reject(e.message))));
    for (const [d, ids] of check.identities) keys.set(d, ids);
    if (check.size !== undefined) sizes.set(item.id, check.size);
    observations.push(check.result());
    for (const [reason, id] of check.macroSites) sites.set(reason, id);
  }
  const evidence = coverage(
    subjects.map((s) => s.id),
    observations,
  );
  const incomplete = new Set(observations.filter((o) => o.gaps.length).map((o) => o.id));
  const disposition = combine(...new Set(observations.map((o) => o.disposition)));
  const status =
    evidence.gaps.length && disposition === "complete" ? ("invalid" as const) : disposition;
  const macroSites = Array.from(sites, ([reason, id]) => ({ reason, id }));
  return { evidence: { ...evidence, macroSites, disposition: status }, keys, sizes, incomplete };
});

type Observations = Effect.Success<ReturnType<typeof evaluate>>;

function counts(keys: readonly string[]) {
  const tally = new Map<string, number>();
  for (const key of keys) tally.set(key, (tally.get(key) ?? 0) + 1);
  return tally;
}

export function allowances(keys: readonly string[]) {
  const available = counts(keys);
  return (wanted: readonly string[]): Basis => {
    const required = counts(wanted);
    const remaining = (key: string) => available.get(key) ?? 0;
    if (!required.size) return "inconclusive";
    if ([...required].some(([key, n]) => remaining(key) < n))
      return wanted.some(remaining) ? "worsened" : "absent";
    for (const [key, n] of required) available.set(key, remaining(key) - n);
    return "equivalent";
  };
}

type Match = { head: Observations; base: Observations; prior: Comparison; gaps: readonly string[] };
function identity({
  d,
  keys,
  path,
  subject,
}: {
  d: Diagnostic;
  keys: Observations["keys"];
  path: string | undefined;
  subject: string;
}) {
  const parts = keys.get(d);
  const location = d.code === "universal@2#folder-dag" ? null : path;
  const anchor = d.anchor.trim().replace(/\s+/gu, " ");
  return (parts ?? [anchor]).map((k) =>
    JSON.stringify([subject, location, d.code, d.consequence, k]),
  );
}

function moved({ base, subject, d }: { base: Observations; subject: string; d: Diagnostic }) {
  return base.evidence.diagnostics.find(
    (old) =>
      old.subject === subject &&
      old.code === d.code &&
      old.location?.line === d.location?.line &&
      old.location?.column === d.location?.column &&
      old.observed === d.observed,
  );
}
function classify({ head, base, prior, gaps, keys }: Match & { keys: readonly string[] }) {
  const take = allowances(keys);
  if (gaps.length + base.evidence.gaps.length) return (): Basis => "inconclusive";
  return (d: Diagnostic): Basis => {
    const path = d.location?.path ?? "";
    const from = prior.moves.get(path);
    const subject = from ? from + d.subject.slice(path.length) : d.subject;
    if (prior.mode === "ceiling") {
      const old = base.sizes.get(subject),
        actual = head.sizes.get(d.subject);
      if (old === undefined) return "absent";
      if ((actual ?? Infinity) > old) return "worsened";
    }
    if (from) {
      const peer = moved({ base, subject, d });
      if (!peer) return "absent";
      return take(identity({ d: peer, keys: base.keys, path: from, subject }));
    }
    return take(identity({ d, keys: head.keys, path, subject }));
  };
}

function compare(input: Match): Evidence {
  const { head, base, gaps, prior } = input;
  const keys = base.evidence.diagnostics.flatMap((d) =>
    identity({ d, keys: base.keys, path: d.location?.path ?? "", subject: d.subject }),
  );
  const match = classify({ ...input, keys });
  const diagnostics: Diagnostic[] = [],
    inheritedDiagnostics: Diagnostic[] = [];
  const comparisons: Basis[] = [];
  for (const d of head.evidence.diagnostics) {
    const basis = match(d);
    if (basis === "equivalent" && prior.scope === "changed") inheritedDiagnostics.push(d);
    else {
      comparisons.push(basis);
      diagnostics.push(d);
    }
  }
  return {
    ...head.evidence,
    baseline: { key: prior.key, occurrences: keys.map((key) => fingerprint(key)) },
    disposition: gaps.length
      ? "missing-prerequisite"
      : combine(head.evidence.disposition, base.evidence.disposition),
    diagnostics,
    comparisons,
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

export const regressions = Effect.fnUntraced(function* (
  input: Evaluation,
  prior: Comparison,
  paired?: RegressionCheck["paired"],
) {
  const head = yield* evaluate(input);
  const { evidence } = head;
  if (!prior.cell.endsWith("/head"))
    return { ...evidence, diagnostics: [], inheritedDiagnostics: evidence.diagnostics };
  if (prior.mode === "authority")
    return { ...evidence, comparisons: evidence.diagnostics.map(() => "worsened" as const) };
  const observed = evidence.diagnostics.length + evidence.gaps.length;
  if (!paired && !observed && !prior.gaps.length) return evidence;
  const { members, gaps: problems } = yield* prior.select();
  const gaps = [...new Set([...prior.gaps, ...problems])];
  const base = yield* evaluate({
    ...input,
    view: prior.base,
    subjects: observed ? members : [],
  });
  const result = compare({ head, base, gaps, prior });
  if (!paired) return result;
  if (gaps.length) return { ...result, covered: [] };
  // A deleted check may have no head diagnostic. A paired finding is already a delta.
  const pair = yield* evaluate({
    ...input,
    inspect: (check) => paired(check, { ...prior, members }),
  });
  return {
    ...result,
    disposition: combine(result.disposition, pair.evidence.disposition),
    covered: result.covered.filter((id) => !pair.incomplete.has(id)),
    diagnostics: [...result.diagnostics, ...pair.evidence.diagnostics],
    comparisons: [
      ...(result.comparisons ?? []),
      ...pair.evidence.diagnostics.map(() => "worsened" as const),
    ],
    gaps: [...new Set([...result.gaps, ...pair.evidence.gaps])],
  };
});
