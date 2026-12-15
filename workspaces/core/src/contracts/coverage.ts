import { governed as matcher, included } from "./scope.ts";
import { Effect } from "effect";
import { posix } from "node:path";
import type { Comparison, Contract, Project } from "./index.ts";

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
