import { Schema } from "effect";
import { RoleMatch } from "./example-role.ts";
import { Convention, Recommendation } from "./conventions.ts";
import { Text, Relative } from "./validate.ts";
import type { Topology } from "./policy.ts";
import type { PackageNode, FileRole } from "../graph/index.ts";
export const Guide = Schema.Struct({
  path: Relative,
  hypothetical: Schema.Boolean,
  owner: Schema.NullOr(Text),
  module: Schema.NullOr(Text),
  role: Text,
  nameConforms: Schema.NullOr(Schema.Boolean),
  nameReason: Schema.NullOr(Text),
  suggestedName: Schema.NullOr(Relative),
  localContracts: Schema.Array(Text).check(Schema.isMaxLength(5)),
  defaultContracts: Schema.Array(Text),
  architecturalRole: RoleMatch,
  exampleRole: Schema.NullOr(RoleMatch),
  exampleMatch: Schema.NullOr(Schema.Literals(["role", "structural"])),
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
