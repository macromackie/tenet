import { governed as matcher, included } from "../policy/scope.ts";
import { Effect } from "effect";
import { posix } from "node:path";
import type { Comparison } from "./policy-changes.ts";
import type { Project } from "../policy/project-view.ts";

function patterns({ contract, clause }: Comparison["base"]) {
  const globs = clause.scope ?? contract.governs;
  return globs.filter(included).map((pattern) => posix.join(contract.root, pattern));
}

const wildcard = /[*?{[]/u;

// A finite list of files or narrower subtrees cannot cover an open subtree.
function narrowed(match: Comparison) {
  const next = match.successors.flatMap(patterns);
  if (!next.length) return [];
  const literals = next.every((path) => !wildcard.test(path));
  return [...new Set(patterns(match.base))].filter((pattern) => {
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

function scopeKey({ contract, clause }: Comparison["base"]) {
  return [contract.id, clause.scope];
}

export const coverage = Effect.fn("tenet.contracts.coverage")(function* (project: Project) {
  yield* Effect.annotateCurrentSpan({ base: project.revision.base.id });
  const moves = new Map<string, string>();
  for (const change of project.revision.changes)
    if (change.kind === "rename" && change.before && change.after)
      moves.set(change.before.path, change.after.path);
  const paths = new Set<string>();
  for (const { snapshot } of [project.base, project.head]) {
    const files = snapshot.glob("**/*");
    for (const file of files) paths.add(file);
  }
  const candidates = [...paths].sort();
  const governed = new Map<string, string[]>();
  const losses = new Map<string, string[]>();
  const lostSubjects = (match: Comparison) =>
    losses.getOrInsertComputed(
      JSON.stringify([scopeKey(match.base), match.successors.map(scopeKey)]),
      () => {
        const { base, successors } = match;
        const prior = governed.getOrInsertComputed(JSON.stringify(scopeKey(base)), () =>
          candidates.filter(base.applies),
        );
        const lost = prior.filter(
          (path) => !successors.some((s) => s.applies(moves.get(path) ?? path)),
        );
        return lost.length ? lost : narrowed(match);
      },
    );
  return { candidates, lostSubjects };
});
