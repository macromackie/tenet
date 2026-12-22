import { issue } from "../syntax/errors.ts";
import type { GraphIssue, ImportEdge, PackageNode } from "../syntax/file-schema.ts";
import { same, type RustIndex, type Module } from "./rust-module-index.ts";
import { sameRoot } from "../syntax/rust-tokens.ts";
import { supported } from "../syntax/rust-macros.ts";

type Target = { to: string | null; external: boolean; issue?: GraphIssue; origin?: Module };
const missing = { to: null, external: false };
const external = { to: null, external: true };

function ancestry(owner: Module, parts: string[]) {
  const route = [...owner.route];
  if (parts[0] === "crate") {
    parts.shift();
    return [];
  }
  if (parts[0] === "self") parts.shift();
  while (parts[0] === "super") {
    if (!route.pop()) return;
    parts.shift();
  }
  return route;
}

type Query = { owner: Module; parts: string[]; depth: number; glob?: boolean };
class Resolve {
  budget = 4096;
  constructor(readonly edge: ImportEdge) {}
  error(message: string): Target {
    return {
      ...missing,
      issue: issue({ at: this.edge, kind: "ownership", detail: message }),
    };
  }
  unique(results: Target[]): Target {
    const failed = results.find((r) => r.issue);
    if (failed) return failed;
    if (new Set(results.map((r) => r.to)).size > 1) return this.error("Ambiguous Rust target");
    return results[0] ?? missing;
  }
  follow({ owner, parts, depth, glob }: Query): Target {
    if (Math.min(--this.budget, 32 - depth) < 0)
      return this.error("Cyclic or excessive Rust re-export expansion");
    const route = ancestry(owner, parts);
    if (!route) return missing;
    const { modules } = owner.target;
    let current = modules.get(route.join("::"))?.[0];
    if (!current) return missing;
    for (const [i, part] of parts.entries()) {
      if (part === "*") break;
      route.push(part);
      const sub = modules.get(route.join("::")) ?? [];
      if (sub.length > 1) return this.error("Ambiguous Rust module " + part);
      if (!sub[0])
        return this.suffix({ owner: current, parts: parts.slice(i), depth, glob: !!glob });
      current = sub[0];
    }
    return { to: current.path, external: false, origin: current };
  }
  suffix({ owner, parts, depth, glob }: Query): Target {
    const [part = "", ...rest] = parts;
    if (this.edge.declaration) return missing;
    if (owner.symbols.has(part) && (!glob || owner.symbols.get(part)))
      return { to: owner.path, external: false, origin: owner };
    const alias = owner.aliases.get(part);
    if (alias && !sameRoot(part, alias)) {
      return this.alias({ owner, parts: [...alias.split("::"), ...rest], depth });
    }
    if (owner.expansion) return { ...missing, issue: owner.expansion };
    return this.wildcard({ owner, parts, depth, glob: true });
  }
  alias({ owner, parts, depth }: Query): Target {
    const local = ["crate", "self", "super"].includes(parts[0] ?? "");
    const found = this.follow({ owner, parts, depth: depth + 1 });
    if (found !== missing || local) return found;
    return this.edge.reference ? external : { to: owner.path, external: false };
  }
  wildcard({ owner, parts, depth, glob }: Query): Target {
    const stars = glob ? owner.stars : (this.edge.wildcards ?? []);
    const matches: Target[] = [];
    for (const star of stars) {
      const found = this.follow({
        owner,
        parts: [...star.split("::"), ...parts],
        depth: depth + 1,
        glob: !!glob,
      });
      if (found.issue) return found;
      if (found.to) matches.push(found);
    }
    if (new Set(matches.map((t) => t.origin ?? t.to)).size > 1)
      return this.error("Ambiguous Rust wildcard " + parts[0]);
    return matches[0] ?? (glob ? missing : external);
  }
}

type Request = {
  index: RustIndex;
  edge: ImportEdge;
  packages: readonly PackageNode[];
  missing: Set<string>;
};
export function rustTarget(input: Request) {
  const { to, external, issue } = lookup(input);
  return issue ? { to, external, issue } : { to, external };
}
function lookup({ index, edge, packages, missing: absent }: Request): Target {
  const parts = edge.specifier.replace(/^::/u, "").split("::");
  const first = parts[0] ?? "";
  const owners = index.filter(
    (m) => m.path === edge.path && same({ a: m.inline, b: edge.module ?? [] }),
  );
  const resolve = new Resolve(edge);
  if (edge.declaration)
    for (const mod of owners) for (const p of mod.candidates.get(first) ?? []) absent.add(p);
  const found = resolve.unique(
    owners.map((owner) =>
      edge.wildcards
        ? resolve.wildcard({ owner, parts, depth: 0 })
        : resolve.follow({ owner, parts: [...parts], depth: 0 }),
    ),
  );
  if (found !== missing || edge.declaration || ["crate", "self", "super"].includes(first))
    return found;
  return crate({ index, resolve, packages, parts, absent });
}
type Crate = Pick<Request, "index" | "packages"> & {
  resolve: Resolve;
  parts: string[];
  absent: Set<string>;
};
function crate({ index, resolve, packages, parts, absent }: Crate): Target {
  const first = parts[0];
  const crates = packages.filter(
    (p) => p.ecosystem === "cargo" && (p.crateName ?? p.id).replaceAll("-", "_") === first,
  );
  if (!crates.length) return external;
  const [pkg] = crates;
  if (!pkg || crates.length !== 1) return resolve.error("Ambiguous Rust crate " + first);
  const lib = index.find((m) => m.target.pkg === pkg && m.path === pkg.library && !m.route.length);
  if (!lib) {
    if (pkg.library) absent.add(pkg.library);
    return missing;
  }
  return resolve.follow({ owner: lib, parts: parts.slice(1), depth: 0 });
}

export function resolvedMacro(index: RustIndex, item: GraphIssue) {
  const binding = item.macro?.binding;
  if (!binding) return false;
  const owners = index.filter(
    (m) => m.path === item.path && same({ a: m.inline, b: item.macro?.module ?? [] }),
  );
  return (
    owners.length > 0 &&
    owners.every((owner) => {
      const parts = binding.split("::");
      const route = ancestry(owner, parts);
      const name = parts.pop();
      if (!name || !route) return false;
      const targets = owner.target.modules.get([...route, ...parts].join("::")) ?? [];
      return targets.length === 1 && !!supported(targets[0]?.aliases.get(name) ?? "");
    })
  );
}
