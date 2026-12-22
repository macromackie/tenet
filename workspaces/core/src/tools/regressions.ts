import { affected, incompletePaths } from "./universal/workspace.ts";
import { Effect } from "effect";
import * as C from "../contracts/index.ts";
import { Inspection, type Check, type RegressionCheck } from "./inspection.ts";
import type { Diagnostic, Evidence, ComputationDisposition, Basis } from "./receipt.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import type { ReadError } from "./errors.ts";
import {
  movedOccurrence,
  occurrenceKeys,
  transferCandidates,
  verifiedMoves,
} from "./occurrences.ts";
import { coverage } from "./coverage.ts";

type Request = {
  project: C.Project;
  scope: C.ChecklistPlan["scope"];
  cell: C.Cell;
  subjects: readonly C.Subject[];
  rule: C.Rule;
  paired: boolean;
  local?: boolean | undefined;
  mode?: "authority" | "ceiling" | undefined;
};

function manifests({ view, paths }: { view: C.View; paths: Set<string> }) {
  const files = view.snapshot.manifest.members.filter(
    (m) =>
      paths.has(m.path) ||
      /(?:^|\/)(?:\.gitattributes|package\.json|Cargo\.toml|pyproject\.toml)$/u.test(m.path),
  );
  return fingerprint(files);
}

const analyze = Effect.fn("tenet.tools.comparisonFacts")(function* (request: Request) {
  const { project, scope, cell, subjects, rule, paired, local } = request;
  const policy = cell.startsWith("head/") ? project.head.policy : project.base.policy;
  const base = { ...project.base, policy };
  const head = cell.endsWith("/head");

  const gaps = [...project.comparisonGaps];
  const paths = new Set(subjects.map((s) => s.target));
  const moves = head ? yield* verifiedMoves({ project, paths }) : new Map<string, string>();
  const changes = paired ? project.revision.changes : [];
  if (paired && head && !project.revision.baseSha)
    gaps.push("Unavailable comparison for " + rule.clause);
  const identity = (view: C.View) => (local ? manifests({ view, paths }) : view.snapshot.id);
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
  return { base, key, cell, scope, changes, gaps, moves, paths };
});

type Facts = ReturnType<typeof analyze>;
const comparisons = new WeakMap<C.Project, Map<string, Facts>>();

export const comparison = Effect.fnUntraced(function* (request: Request) {
  const { project, cell, scope, rule, local, paired } = request;
  const baseline = cell.startsWith("head/") ? "head/base" : "base/base";
  const cache = comparisons.getOrInsertComputed(project, (): Map<string, Facts> => new Map());
  const targets = request.subjects.map((s) => s.target);
  const id = JSON.stringify([cell, scope, !!local, paired, paired && rule.clause, targets]);
  const task =
    cache.get(id) ??
    (yield* Effect.cached(
      analyze(request).pipe(Effect.onError(() => Effect.sync(() => cache.delete(id)))),
    ));
  const { paths, ...facts } = yield* cache.getOrInsert(id, task);
  const { gaps } = facts;
  const select = Effect.fnUntraced(function* () {
    if (!project.revision.baseSha) return { members: [], gaps };
    const result = yield* C.selectSubjects(project, baseline, rule, local ? paths : undefined);
    const problem = "gap" in result && result.gap;
    return { members: result.members, gaps: problem ? [...gaps, problem] : gaps };
  });
  return { ...facts, select, mode: request.mode };
});
export type Comparison = Effect.Success<ReturnType<typeof comparison>>;

type Evaluation = Pick<Request, "subjects" | "rule"> & {
  changes: readonly C.PolicyChange[];
  view: C.View;
  inspect: Check;
};
function combine(...results: (ComputationDisposition | undefined)[]): ComputationDisposition {
  if (results.includes("invalid")) return "invalid";
  if (results.includes("interrupted")) return "interrupted";
  if (results.includes("missing-prerequisite")) return "missing-prerequisite";
  return results.includes("deterministic-limitation") ? "deterministic-limitation" : "complete";
}
const evaluate = Effect.fnUntraced(function* (input: Evaluation) {
  const { view, subjects, rule, inspect, changes } = input;
  const observations = [];
  const sites = new Map<string, Digest>();
  const sizes = new Map<string, number>();
  const identities = new Map<Diagnostic, readonly string[]>();
  for (const item of subjects) {
    const check = new Inspection(view, item, rule, changes);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.reject(e.message))));
    for (const [diagnostic, triggers] of check.identities) identities.set(diagnostic, triggers);
    if (check.size !== undefined) sizes.set(item.id, check.size);
    observations.push(check.result());
    for (const [reason, id] of check.macroSites) sites.set(reason, id);
  }
  const ids = subjects.map((s) => s.id);
  const evidence = coverage(ids, observations);
  const incomplete = new Set(observations.filter((o) => o.gaps.length).map((o) => o.id));
  const disposition = combine(...new Set(observations.map((o) => o.disposition)));
  const status =
    evidence.gaps.length && disposition === "complete" ? ("invalid" as const) : disposition;
  const macroSites = Array.from(sites, ([reason, id]) => ({ reason, id }));
  const result = { ...evidence, macroSites, disposition: status };
  return { view, evidence: result, identities, sizes, incomplete, rule };
});

type Observations = Effect.Success<ReturnType<typeof evaluate>>;

function counts(occurrences: readonly string[]) {
  const tally = new Map<string, number>();
  for (const key of occurrences) tally.set(key, (tally.get(key) ?? 0) + 1);
  return tally;
}

export function allowances(baseline: readonly string[]) {
  const available = counts(baseline);
  return (wanted: readonly string[]): Basis => {
    const required = counts(wanted);
    const remaining = (key: string) => available.get(key) ?? 0;
    if (!required.size) return "inconclusive";
    if ([...required].some(([key, count]) => remaining(key) < count))
      return wanted.some(remaining) ? "worsened" : "absent";
    for (const [key, count] of required) available.set(key, remaining(key) - count);
    return "equivalent";
  };
}

type Match = {
  candidate: Observations;
  baseline: Observations;
  comparison: Comparison;
  gaps: readonly string[];
};
function previous(diagnostic: Diagnostic, comparison: Comparison) {
  const path = diagnostic.location?.path ?? "";
  const from = comparison.moves.get(path);
  const subject = from ? from + diagnostic.subject.slice(path.length) : diagnostic.subject;
  return { subject, from };
}
const classify = Effect.fnUntraced(function* (
  input: Match,
  consumeAllowance: ReturnType<typeof allowances>,
) {
  const { candidate, baseline, comparison, gaps } = input;
  const { rule, evidence, view } = baseline;
  const paths = evidence.gaps.length
    ? yield* incompletePaths({ view, gaps: evidence.gaps, rule: rule.clause })
    : new Set<string>();
  const global = gaps.length || evidence.disposition === "invalid";
  function unknown(subject: string, diagnostic: Diagnostic) {
    if (global) return true;
    if (!paths) return rule.domain === "repository" || baseline.incomplete.has(subject);
    return paths.size && affected(diagnostic, candidate.identities.get(diagnostic), paths);
  }
  return (diagnostic: Diagnostic): Basis => {
    const { subject, from } = previous(diagnostic, comparison);
    if (unknown(subject, diagnostic)) return "inconclusive";
    if (comparison.mode === "ceiling") {
      const previousSize = baseline.sizes.get(subject);
      const actualSize = candidate.sizes.get(diagnostic.subject);
      if (previousSize === undefined) return "absent";
      if ((actualSize ?? Infinity) > previousSize) return "worsened";
    }
    if (from) {
      const original = movedOccurrence({ baseline, subject, diagnostic });
      if (!original) return "absent";
      return consumeAllowance(occurrenceKeys({ diagnostic: original, observations: baseline }));
    }
    return consumeAllowance(occurrenceKeys({ diagnostic, observations: candidate }));
  };
});

const matches = Effect.fnUntraced(function* (input: Match) {
  const { candidate, baseline, comparison } = input;
  const occurrences = baseline.evidence.diagnostics.flatMap((diagnostic) =>
    occurrenceKeys({ diagnostic, observations: baseline }),
  );
  const consumeAllowance = allowances(occurrences);
  const classifyDirect = yield* classify(input, consumeAllowance);
  const results = candidate.evidence.diagnostics.map((diagnostic) => ({
    diagnostic,
    basis: classifyDirect(diagnostic),
  }));

  // Direct matches have first claim on each baseline occurrence.
  if (!candidate.evidence.gaps.length && results.some((result) => result.basis === "absent")) {
    const findTransfer = yield* transferCandidates({
      candidate,
      baseline,
      moves: comparison.moves,
    });
    for (const result of results) {
      if (result.basis !== "absent") continue;
      const original = yield* findTransfer(result.diagnostic);
      if (original)
        result.basis = consumeAllowance(
          occurrenceKeys({ diagnostic: original, observations: baseline }),
        );
    }
  }
  return { occurrences, results };
});

const compare = Effect.fnUntraced(function* (input: Match): Effect.fn.Return<Evidence, ReadError> {
  const { candidate, baseline, gaps, comparison } = input;
  const { occurrences, results } = yield* matches(input);
  const diagnostics: Diagnostic[] = [];
  const inheritedDiagnostics: Diagnostic[] = [];
  const comparisons: Basis[] = [];
  for (const { diagnostic, basis } of results) {
    if (basis === "equivalent" && comparison.scope === "changed")
      inheritedDiagnostics.push(diagnostic);
    else {
      comparisons.push(basis);
      diagnostics.push(diagnostic);
    }
  }
  const baseGaps = baseline.evidence.gaps.map((gap) => "Base: " + gap);
  return {
    ...candidate.evidence,
    baseline: { key: comparison.key, occurrences: occurrences.map((key) => fingerprint(key)) },
    disposition: gaps.length
      ? "missing-prerequisite"
      : combine(candidate.evidence.disposition, baseline.evidence.disposition),
    diagnostics,
    comparisons,
    inheritedDiagnostics,
    macroSites: [
      ...candidate.evidence.macroSites,
      ...baseline.evidence.macroSites.map((site) => ({ ...site, reason: "Base: " + site.reason })),
    ],
    gaps: [...new Set([...candidate.evidence.gaps, ...gaps, ...baseGaps])],
  };
});

type RegressionRequest = Evaluation & {
  comparison: Comparison;
  paired?: RegressionCheck["paired"];
};
export const regressions = Effect.fnUntraced(function* (input: RegressionRequest) {
  const { comparison, paired } = input;
  const candidate = yield* evaluate(input);
  const { evidence } = candidate;
  if (!comparison.cell.endsWith("/head"))
    return { ...evidence, diagnostics: [], inheritedDiagnostics: evidence.diagnostics };
  if (comparison.mode === "authority")
    return { ...evidence, comparisons: evidence.diagnostics.map(() => "worsened" as const) };
  const observed = evidence.diagnostics.length + evidence.gaps.length;
  if (!paired && !observed && !comparison.gaps.length) return evidence;
  const { members, gaps: problems } = yield* comparison.select();
  const gaps = [...new Set([...comparison.gaps, ...problems])];
  const baseline = yield* evaluate({
    ...input,
    view: comparison.base,
    subjects: observed ? members : [],
  });
  const result = yield* compare({ candidate, baseline, gaps, comparison });
  if (!paired) return result;
  if (gaps.length) return { ...result, covered: [] };
  // A deleted check may have no head diagnostic. A paired finding is already a delta.
  const inspect: Check = (check) => paired(check, { ...comparison, members });
  const pair = yield* evaluate({ ...input, inspect });
  const worsened = pair.evidence.diagnostics.map(() => "worsened" as const);
  return {
    ...result,
    disposition: combine(result.disposition, pair.evidence.disposition),
    covered: result.covered.filter((id) => !pair.incomplete.has(id)),
    diagnostics: [...result.diagnostics, ...pair.evidence.diagnostics],
    comparisons: [...(result.comparisons ?? []), ...worsened],
    gaps: [...new Set([...result.gaps, ...pair.evidence.gaps])],
  };
});
