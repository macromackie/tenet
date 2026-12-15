import { Effect } from "effect";
import type { Binding, Project, Topology, View } from "../contracts/index.ts";
import { compile } from "../contracts/index.ts";
import type { FileRole, PackageNode } from "../graph/index.ts";

export function sorted(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))].sort();
}

export function moduleAt(topology: Topology | null, path: string) {
  if (topology?.kind !== "modules") return null;
  const root = topology.roots.find((dir) => dir === "." || path.startsWith(dir + "/"));
  if (!root) return null;
  const prefix = root === "." ? "" : root + "/";
  const relative = path.slice(prefix.length);
  if (relative === "main.ts") return null;
  const [name = ""] = relative.split("/", 1);
  const declared = relative.includes("/") && Object.hasOwn(topology.edges, name);
  const targets = declared ? topology.edges[name] : undefined;
  return { name, declared, targets };
}

export function ownership(
  module: ReturnType<typeof moduleAt>,
  owner: PackageNode | null,
  role: FileRole,
) {
  const dependencies = [...(module?.targets ?? [])];
  if (owner) {
    dependencies.push(...owner.runtimeDependencies);
    if (role === "test" || role === "tooling") dependencies.push(...owner.devDependencies);
  }
  return {
    owner: owner?.id ?? (module?.declared ? module.name : null),
    allowed_dependencies: sorted(dependencies),
  };
}

function verification(binding: Binding, clause: string): string {
  switch (binding.kind) {
    case "native":
      return binding.tool;
    case "declared":
      return binding.command.join(" ");
    case "embedded":
      return binding.rule;
    case "semantic":
      return clause;
  }
}

export function currentProject(project: Project, view: View): Project {
  return { ...project, head: view, base: view, changes: [] };
}

export const obligations = Effect.fn("tenet.guide.obligations")(function* (
  project: Project,
  path: string,
) {
  const { items } = yield* compile(project, [path], "full");
  const requirements = new Set(items.map((item) => item.clause));
  const contracts = project.head.policy.contracts.filter((contract) =>
    contract.clauses.some((clause) => requirements.has(clause.id)),
  );
  return {
    contracts,
    requirements: sorted([...requirements]),
    verification: sorted(items.map((item) => verification(item.binding, item.clause))),
  };
});
