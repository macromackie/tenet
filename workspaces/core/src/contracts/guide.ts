import { posix } from "node:path";
import { Schema } from "effect";
import { Config } from "./config.ts";
import { RoleMatch } from "./example-role.ts";
import { GovernedFile } from "./pressure.ts";
import { Convention, Recommendation } from "./conventions.ts";
import { Text, Relative } from "./validate.ts";
import { applies, source } from "./targets.ts";
import { Rule, type Policy, type Topology } from "./policy.ts";
import type { PackageNode, FileRole } from "../graph/index.ts";
export const Guide = Schema.Struct({
  path: Relative,
  hypothetical: Schema.Boolean,
  owner: Schema.NullOr(Text),
  policyWeight: Schema.optionalKey(GovernedFile),
  module: Schema.NullOr(Text),
  role: Text,
  filenameRoles: Config.fields.policy.fields.filenameRoles,
  nameConforms: Schema.NullOr(Schema.Boolean),
  nameReason: Schema.NullOr(Text),
  suggestedName: Schema.NullOr(Relative),
  localContracts: Schema.Array(Text).check(Schema.isMaxLength(5)),
  defaultContracts: Schema.Array(Text),
  architecturalRole: RoleMatch,
  exampleRole: Schema.NullOr(RoleMatch),
  exampleMatch: Schema.NullOr(Schema.Literals(["role", "structural"])),
  adopted: Schema.Array(Rule),
  recommendations: Schema.Array(Recommendation),
  conventions: Schema.Array(Convention),
  example: Schema.NullOr(Relative),
  exampleWithheld: Schema.Array(
    Schema.Struct({
      contract: Text,
      path: Relative,
      reasons: Schema.Array(Text).check(Schema.isMinLength(1)),
    }),
  ),
  allowed: Schema.Array(Text),
  hazards: Schema.Array(Text),
  clauses: Schema.Array(Text),
  effects: Schema.Array(Text),
  footprint: Schema.Array(Relative),
  gaps: Schema.Array(Text),
});
export type Guide = typeof Guide.Type;
export function missingExample(path: string) {
  return "No verified current canonical example for " + path;
}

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

function permitted(policy: Topology, owner: PackageNode, role: FileRole, path: string) {
  const node = policy.nodes.find((n) => n.boundary?.manifest === owner.manifest);
  if (!node?.boundary) return;
  const { testOnly, testSources, builtins } = node.boundary;
  const test =
    role === "test" &&
    testSources.some((p) => new Bun.Glob(p).match(posix.relative(owner.root, path)));
  const allowed = new Set(node.allowed);
  if (test) for (const id of testOnly) allowed.add(id);
  const names = policy.nodes
    .filter((t) => t.boundary && allowed.has(t.boundary.id))
    .map((t) => t.name);
  return [...names, ...builtins];
}
function allowed(owner: PackageNode, role: FileRole, policy: Topology | null, path: string) {
  const permissions = policy && permitted(policy, owner, role, path);
  if (permissions) return permissions;
  if (role === "test" || role === "tooling")
    return [...owner.runtimeDependencies, ...owner.devDependencies];
  return owner.runtimeDependencies;
}
export function ownership(
  module: ReturnType<typeof moduleAt>,
  owner: PackageNode | null,
  role: FileRole,
  policy: Topology | null,
  path: string,
) {
  const dependencies = [...(module?.targets ?? [])];
  if (owner) dependencies.push(...allowed(owner, role, policy, path));
  return {
    owner: owner?.id ?? (module?.declared ? module.name : null),
    allowed_dependencies: sorted(dependencies),
  };
}

export function adopted(policy: Policy, path: string, role: FileRole) {
  const production = role === "production";
  return policy.packs
    .flatMap((pack) => pack.rules)
    .filter(({ clause, tool, domain }) => {
      if (!applies(clause, path)) return false;
      if (clause.startsWith("typescript@2#") || clause.endsWith("-ceiling")) return production;
      if (clause === "universal@3#stable-failure-dispatch")
        return production && /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path);
      if (!language(clause, tool, path)) return false;
      return domain !== "component" || source.test(path);
    });
}

function language(clause: string, tool: Rule["tool"], path: string) {
  if (clause.startsWith("python@")) return /\.pyi?$/u.test(path);
  if (clause.startsWith("rust@")) return path.endsWith(".rs");
  if (clause.startsWith("typescript@")) {
    if (tool === "oxlint" || tool === "oxfmt") return /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path);
    return /\.(?:[cm]?ts|tsx)$/u.test(path);
  }
  return true;
}
