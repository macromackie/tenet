import { Effect } from "effect";
import type { Topology } from "../../contracts/index.ts";
import type { ImportEdge } from "../../graph/index.ts";
import { type Inspection, source, under } from "../inspection.ts";

type Dependencies = Map<string, Map<string, ImportEdge>>;
const boundary = "The dependency bypasses the declared module boundary.";

function cycles(check: Inspection, imports: Dependencies) {
  const visited = new Set<string>();
  const stack = new Set<string>();
  function visit(owner: string) {
    if (visited.has(owner)) return;
    visited.add(owner);
    stack.add(owner);
    for (const [dependency, edge] of imports.get(owner) ?? []) {
      if (stack.has(dependency)) {
        const path = [...stack];
        const loop = [...path.slice(path.indexOf(dependency)), dependency];
        check.fail(
          edge,
          "Module cycle " + loop.join(" → "),
          "These modules cannot be ordered independently.",
        );
      } else visit(dependency);
    }
    stack.delete(owner);
  }
  for (const owner of imports.keys()) visit(owner);
}

function bootstrap(check: Inspection, root: string, edge: ImportEdge) {
  const parent = root.split("/").slice(0, -1).join("/");
  if (edge.specifier === "../package.json" && edge.to === under(parent, "package.json")) return;
  if (edge.to === under(root, "cli/index.ts")) return;
  check.fail(
    edge,
    "main.ts cannot import " + edge.specifier,
    "Startup would load dependencies outside the CLI.",
  );
}

function dependency(
  check: Inspection,
  policy: Topology,
  edges: Map<string, ImportEdge>,
  owner: string,
  edge: ImportEdge,
) {
  if (edge.kind === "require")
    check.fail(
      edge,
      "Unsupported require of " + edge.specifier,
      "Only ES module loading is permitted.",
    );
  if (owner === "main.ts") return bootstrap(check, policy.root, edge);
  if (!edge.to) {
    if (!edge.external || edge.specifier.startsWith("file:"))
      check.fail(edge, "Unresolved internal import " + edge.specifier, boundary);
    return;
  }
  const prefix = under(policy.root, "");
  const path = edge.to.startsWith(prefix) ? edge.to.slice(prefix.length) : "";
  const [target] = path.split("/");
  if (target === owner) return;
  if (!target) return check.fail(edge, "Import outside module root " + edge.to, boundary);
  edges.set(target, edge);
  boundaryChecks(check, edge, owner, target, path, policy);
}

function boundaryChecks(
  check: Inspection,
  edge: ImportEdge,
  owner: string,
  target: string,
  path: string,
  policy: Topology,
) {
  if (!policy.edges[owner]?.includes(target))
    check.fail(edge, "Undeclared dependency " + owner + " → " + target, boundary);
  if (path !== target + "/index.ts")
    check.fail(edge, "Private import " + edge.specifier + " resolves to " + edge.to, boundary);
}

const examine = Effect.fn("tenet.packs.examine")(function* (
  check: Inspection,
  policy: Topology,
  path: string,
  edges: Map<string, ImportEdge>,
  owner: string,
) {
  const { read, graph } = check.ctx;
  const facts = yield* read.get(graph.facts, path);
  const imports = yield* read.get(graph.imports, path);
  for (const gap of new Set([...facts.gaps, ...imports.gaps])) {
    const location =
      /:(\d+):(\d+) (?:non-literal (?:import|require)|invalid import specifier|Oxc:)/u.exec(gap);
    if (location) {
      check.fail(
        { path, line: Number(location[1]), column: Number(location[2]) },
        gap,
        "The module loader cannot be checked statically.",
      );
    } else if (!gap.includes(" unresolved import ")) check.gaps.add(gap);
  }
  if (!facts.value) check.gaps.add("Unavailable source facts for " + path);
  for (const edge of imports.value) dependency(check, policy, edges, owner, edge);
});

function entries(check: Inspection, policy: Topology, files: Set<string>, modules: Dependencies) {
  const pending: string[] = [];
  for (const name of Object.keys(policy.edges)) {
    const entry = under(policy.root, name + "/index.ts");
    if (!modules.has(name)) pending.push(name);
    else if (!files.has(entry))
      check.fail(entry, "Missing public entry point for " + name, boundary);
  }
  check.support.modules = [...modules.keys()].filter((name) => name !== "main.ts");
  check.support.pending = pending;
  if (pending.length)
    check.gaps.add("Declared modules pending implementation: " + pending.join(", "));
}

function requiredTopology(check: Inspection) {
  const { topology, contracts } = check.ctx.policy;
  if (
    !topology &&
    contracts.some((c) => c.clauses.some((clause) => clause.id.endsWith("#module-dag")))
  )
    check.gaps.add("Missing module-dag dependency table");
  return topology;
}

export const topology = Effect.fn("tenet.packs.topology")(function* (check: Inspection) {
  const { read, snapshot } = check.ctx;
  const policy = requiredTopology(check);
  if (!policy) return;
  const prefix = under(policy.root, "");
  const files = new Set(
    (yield* read.get(snapshot.glob, "**/*")).filter((path) => path.startsWith(prefix)),
  );
  const modules: Dependencies = new Map();
  const unknown = new Set<string>();
  for (const path of files) {
    const relative = path.slice(prefix.length);
    const owner = relative.split("/")[0] ?? "";
    if (
      relative !== "main.ts" &&
      (!relative.includes("/") || !Object.hasOwn(policy.edges, owner))
    ) {
      if (!unknown.has(owner)) check.fail(path, "Unknown module " + owner, boundary);
      unknown.add(owner);
      continue;
    }
    const edges = modules.get(owner) ?? new Map<string, ImportEdge>();
    modules.set(owner, edges);
    if (source.test(path)) yield* examine(check, policy, path, edges, owner);
  }
  entries(check, policy, files, modules);
  cycles(check, modules);
});
