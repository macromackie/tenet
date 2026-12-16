import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { FileFacts, FileOperations, GraphError, PackageNode } from "../graph/index.ts";
import type { Contract } from "./policy.ts";
import type { View } from "./project.ts";

export const ArchitecturalRole = Schema.Literals([
  "handler",
  "store",
  "component",
  "command",
  "machine",
  "boundary",
  "function",
  "package",
]);
export type ArchitecturalRole = typeof ArchitecturalRole.Type;
export const RoleMatch = Schema.Struct({
  role: Schema.NullOr(ArchitecturalRole),
  basis: Schema.Literals(["declared", "export", "path", "unknown"]),
});
export type RoleMatch = typeof RoleMatch.Type;

type Target = {
  view: View;
  path: string;
  owner: PackageNode | null;
  hypothetical?: boolean;
  nomination?: Contract;
};

function declared(contract: Contract) {
  const spec = contract.exampleSpec;
  return spec && "role" in spec ? spec.role : undefined;
}

function nominationRole({ view, path, nomination }: Target) {
  if (nomination) return declared(nomination);
  const roles = new Set<ArchitecturalRole>();
  for (const contract of view.policy.contracts) {
    const role = declared(contract);
    if (role && contract.example && posix.join(contract.root, contract.example) === path)
      roles.add(role);
  }
  return roles.size === 1 ? roles.values().next().value : undefined;
}

function suffix(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/gu, "$1-$2").toLowerCase();
  const last = words.split(/[._-]/u).at(-1);
  return ArchitecturalRole.literals.find(
    (role) =>
      last === role || last === role + "s" || (role === "boundary" && last === "boundaries"),
  );
}

function pathRole(path: string) {
  const parts = path.split("/");
  const stem = posix.parse(parts.pop() ?? "").name;
  const role = suffix(stem);
  if (role) return role;
  for (const part of parts.reverse()) {
    const enclosing = suffix(part);
    if (enclosing && part !== "packages") return enclosing;
  }
  return;
}

const registrations = new Map<string, ArchitecturalRole>([
  ["registerHandler", "handler"],
  ["registerCommand", "command"],
  ["defineCommand", "command"],
  ["createStore", "store"],
  ["defineStore", "store"],
  ["createMachine", "machine"],
]);

function registrationRoles(file: FileOperations | null) {
  const roles = new Set<ArchitecturalRole>();
  for (const op of file?.operations ?? []) {
    const key = op.target.split(/[.#]/u).at(-1);
    const role = key && registrations.get(key);
    if (role) roles.add(role);
  }
  return roles;
}

type Exports = { file: FileOperations | null; name: string | null };
function exportName({ file, name }: Exports) {
  return file?.exports.find((e) => e.exportedName === name)?.localName ?? name;
}

function inferExport({ facts, file, name }: Exports & { facts: FileFacts }) {
  const local = exportName({ file, name });
  const symbols = facts.symbols.filter(
    (s) => s.exported && !s.erased && (!local || s.name === local),
  );
  const roles = registrationRoles(file);
  for (const symbol of symbols) {
    const role = suffix(symbol.name);
    if (role) roles.add(role);
    if (/^handle[A-Z_]/u.test(symbol.name)) roles.add("handler");
    if (facts.complexity.some((fn) => fn.name === symbol.name && fn.markupLines))
      roles.add("component");
  }
  if (roles.size === 1) return roles.values().next().value;
  if (roles.size > 1) return;
  if (symbols.some((s) => ["function", "def", "fn"].includes(s.shape))) return "function";
  return;
}

const exportedRole = Effect.fnUntraced(function* ({
  view,
  path,
  owner,
  nomination,
}: Target): Effect.fn.Return<ArchitecturalRole | undefined, GraphError> {
  if (owner?.bin.includes(path)) return "command";
  if (owner?.entries.includes(path)) return "package";
  const facts = yield* view.graph.facts(path);
  if (!facts.value || facts.gaps.length) return;
  const file = yield* view.graph.operations(path);
  return inferExport({
    facts: facts.value,
    file: file.value,
    name: nomination?.exampleSpec?.export ?? null,
  });
});

export const matchRole = Effect.fnUntraced(function* (
  target: Target,
): Effect.fn.Return<RoleMatch, GraphError> {
  const declared = nominationRole(target);
  if (declared) return { role: declared, basis: "declared" };
  const hint = pathRole(target.path);
  const role = target.hypothetical ? undefined : yield* exportedRole(target);
  if (role) return { role, basis: "export" };
  if (hint) return { role: hint, basis: "path" };
  return { role: null, basis: "unknown" };
});
