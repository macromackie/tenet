import { Effect } from "effect";
import { posix } from "node:path";
import { pathsFor, type View, type Policy } from "../../contracts/index.ts";
import { packageOwner, type Graph, type ImportEdge, type PackageNode } from "../../graph/index.ts";
import { type Inspection, source } from "../inspection.ts";

type File = {
  owner: PackageNode | null;
  edges: readonly ImportEdge[];
  build: boolean;
  gaps: readonly string[];
};
type Crossing = { edge: ImportEdge; from: string; to: string; target: string };

function siblings(edge: ImportEdge, target: string) {
  const from = edge.path.split("/"),
    to = target.split("/");
  from.pop();
  to.pop();
  let i = 0;
  while (i < from.length && from[i] === to[i]) i++;
  if (i === from.length || i === to.length) return null;
  return { edge, from: from.slice(0, i + 1).join("/"), to: to.slice(0, i + 1).join("/"), target };
}

function crossings(files: Map<string, File>) {
  const result: Crossing[] = [];
  for (const [path, file] of files) {
    if (file.build) continue;
    for (const edge of file.edges) {
      if (!edge.to) continue;
      const dest = files.get(edge.to);
      if (!dest || dest.build || dest.owner !== file.owner) continue;
      const sibling = siblings(edge, edge.to);
      result.push(
        sibling ?? { edge, from: posix.dirname(path), to: posix.dirname(edge.to), target: edge.to },
      );
    }
  }
  return result;
}
const index = Effect.fnUntraced(function* (view: View) {
  const { graph, snapshot, policy } = view;
  const packages = yield* graph.packages(".");
  const gaps = new Set(packages.gaps);
  const builds = new Set(policy.contracts.flatMap((c) => c.entries?.build ?? []));
  const files = new Map<string, File>();
  const tests: string[] = [];
  const subjects = yield* pathsFor(
    view,
    policy,
    snapshot.glob("**/*").filter((p) => source.test(p)),
  );
  for (const { role, target: path, gap } of subjects) {
    if (gap) gaps.add(gap);
    if (role === "test") tests.push(path);
    const owner = packageOwner(packages.value, path);
    const build = builds.has(path) || path === posix.join(owner?.root ?? ".", "build.ts");
    if (role !== "production" && !build) continue;
    const result = yield* graph.imports(path);
    files.set(path, { owner, edges: result.value, build, gaps: result.gaps });
  }
  return { files, tests, packages: packages.value, gaps, crossings: crossings(files) };
});

const indexes = new WeakMap<Graph, WeakMap<Policy, ReturnType<typeof index>>>();
export const workspaceIndex = Effect.fnUntraced(function* (check: Inspection) {
  const { graph, policy } = check.ctx;
  const byPolicy = indexes.getOrInsertComputed(
    graph,
    () => new WeakMap<Policy, ReturnType<typeof index>>(),
  );
  const known = byPolicy.get(policy);
  const task = known ?? (yield* Effect.cached(index(check.ctx)));
  if (!known) byPolicy.set(policy, task);
  const result = yield* task;
  for (const gap of result.gaps) check.gaps.add(gap);
  return result;
});
export type Workspace = Effect.Success<ReturnType<typeof workspaceIndex>>;
