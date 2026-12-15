import { governed as matcher, included } from "./scope.ts";
import { Effect } from "effect";
import { posix } from "node:path";
import { fingerprint } from "../kernel/index.ts";
import type { AuthorityPlan, PolicyChange } from "./authority.ts";
import type { Selection } from "./requirements.ts";
import type { Comparison, Contract, Obligation, Project } from "./index.ts";

function patterns(contract: Contract) {
  return contract.governs.filter(included).map((pattern) => posix.join(contract.root, pattern));
}

const wildcard = /[*?{[]/u;

// A finite list of files or narrower subtrees cannot cover an open subtree.
function narrowed(match: Comparison) {
  const next = match.successors.flatMap((entry) => patterns(entry.contract));
  if (!next.length) return [];
  const literals = next.every((path) => !wildcard.test(path));
  return [...new Set(patterns(match.base.contract))].filter((pattern) => {
    if (literals && pattern.includes("*")) {
      return next.some(matcher({ root: "", governs: [pattern] }));
    }
    if (!pattern.endsWith("**")) return false;
    const prefix = pattern.slice(0, -2);
    if (prefix && !prefix.endsWith("/")) return false;
    if (wildcard.test(prefix)) return false;
    const overlapping = next.filter((path) => !disjoint(path, prefix));
    return (
      overlapping.length > 0 &&
      overlapping.every((path) => path.startsWith(prefix) && narrower(path.slice(prefix.length)))
    );
  });
}

function disjoint(pattern: string, prefix: string) {
  const literal = pattern.split(wildcard, 1)[0] ?? "";
  return !literal.startsWith(prefix) && !prefix.startsWith(literal);
}

function narrower(relative: string) {
  return (
    !wildcard.test(relative) ||
    /^[^*?{[/]+\//u.test(relative) ||
    /^\*\*?\.[\w.-]+$/u.test(relative) ||
    relative === "*" ||
    /^\*\*\/\*\.[\w.-]+$/u.test(relative)
  );
}

function scopeKey({ base, successors }: Comparison) {
  return JSON.stringify([base.contract.id, ...new Set(successors.map((s) => s.contract.id))]);
}

export const coverage = Effect.fn("tenet.contracts.coverage")(function* (project: Project) {
  const moves = new Map<string, string>();
  for (const change of project.changes)
    if (change.kind === "rename") moves.set(change.from, change.path);
  const paths = new Set<string>();
  for (const { snapshot, runtime } of [project.base, project.head]) {
    const files = (yield* runtime.run(snapshot.glob, "**/*")).value;
    for (const file of files) paths.add(file);
  }
  const candidates = [...paths].sort();
  const governed = new Map<string, string[]>();
  const losses = new Map<string, string[]>();
  const lostSubjects = (match: Comparison) =>
    losses.getOrInsertComputed(scopeKey(match), () => {
      const { base, successors } = match;
      const prior = governed.getOrInsertComputed(base.contract.id, () =>
        candidates.filter(base.applies),
      );
      const lost = prior.filter(
        (path) => !successors.some((s) => s.applies(moves.get(path) ?? path)),
      );
      return lost.length ? lost : narrowed(match);
    });
  return { candidates, lostSubjects };
});

type Missing = NonNullable<Obligation["scopeLoss"]>["missing"];
type LossGroup = {
  unresolved: string[];
  clauses: [string, ...string[]];
  owners: Set<string>;
  candidates: Set<string>;
  missing: Map<string, Missing>;
};

function addLoss(
  groups: Map<string, LossGroup>,
  change: PolicyChange,
  additions: string[],
  missing: Missing,
) {
  for (const path of change.lostSubjects) {
    const group = groups.get(path);
    if (group) group.clauses.push(change.clause);
    const entry: LossGroup = group ?? {
      clauses: [change.clause],
      unresolved: [],
      owners: new Set<string>(),
      candidates: new Set<string>(),
      missing: new Map<string, Missing>(),
    };
    if (!change.decision) entry.unresolved.push(change.clause);
    for (const owner of change.affectedOwners) entry.owners.add(owner);
    for (const next of additions) entry.candidates.add(next);
    entry.missing.set(change.clause, missing);
    groups.set(path, entry);
  }
}

function scopeObligation(path: string, group: LossGroup, project: Project): Obligation {
  const clause = "universal@1#policy-authority";
  const identity = { cell: "head/head", clause, subject: path, scope: "scope-loss" } as const;
  const missing = [...group.missing.values()];
  const scopeLoss = {
    clauses: group.clauses,
    unresolved: group.unresolved,
    owners: [...group.owners].sort(),
    candidates: [...group.candidates].sort(),
    missing: {
      count: missing.reduce((total, m) => total + m.count, 0),
      sample: [...new Set(missing.flatMap((m) => m.sample))].slice(0, 4),
      id: fingerprint([...group.missing]),
    },
  };
  const base = project.base.policy.digest;
  const head = project.head.policy.digest;
  return {
    ...identity,
    id: fingerprint(identity),
    target: path,
    binding: { kind: "embedded", rule: clause },
    requirement: fingerprint({ base, head, scopeLoss }),
    scopeLoss,
  };
}

function changedPaths(project: Project) {
  const removed = new Set<string>();
  const additions: string[] = [];
  for (const change of project.changes) {
    if (change.kind === "delete") removed.add(change.path);
    if (change.kind === "rename") removed.add(change.from);
    if (change.kind === "add" || change.kind === "rename") additions.push(change.path);
  }
  return { removed, additions };
}

function missingProofs(batches: NonNullable<Selection["omitted"]>) {
  const missing = new Map<string, string[]>();
  for (const batch of batches) {
    if (batch.cell !== "base/head") continue;
    const paths = missing.getOrInsertComputed(batch.clause, () => []);
    for (const subject of batch.subjects) paths.push(subject);
  }
  return missing;
}

// Mechanical mode retains the excluded semantic claims in the inventory. A removed
// file needs one owner review across all the clauses that lost it.
export function groupScopeLosses(project: Project, plan: AuthorityPlan, selection: Selection) {
  if (!selection.omitted || !selection.items.some((o) => o.scope === "policy")) return;
  const { removed, additions } = changedPaths(project);
  if (!removed.size) return;
  const missing = missingProofs(selection.omitted);
  const groups = new Map<string, LossGroup>();
  const grouped = new Set<string>();
  for (const change of plan.changes) {
    const paths = missing.get(change.clause);
    const match = plan.matches.get(change.clause);
    if (!match || !paths || !groupable(change, removed)) continue;
    const candidates = additions.filter((path) =>
      match.successors.some((next) => next.applies(path)),
    );
    addLoss(groups, change, candidates, {
      count: paths.length,
      sample: paths.slice(0, 4),
      id: fingerprint(paths),
    });
    grouped.add(change.clause);
  }
  selection.items = selection.items.filter((o) => o.scope !== "policy" || !grouped.has(o.subject));
  for (const [path, group] of groups) selection.items.push(scopeObligation(path, group, project));
}

function groupable(change: PolicyChange, removed: Set<string>) {
  return (
    ["narrowed", "replaced", "split"].includes(change.kind) &&
    !change.obsoleteChecks.length &&
    !change.missingProjections.length &&
    change.lostSubjects.length > 0 &&
    change.lostSubjects.every((path) => removed.has(path))
  );
}
