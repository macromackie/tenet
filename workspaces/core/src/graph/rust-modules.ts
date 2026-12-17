import { sameRoot } from "./rust-tokens.ts";
import { supported } from "./rust-macro-arguments.ts";
import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { GraphIssue, Path, Text } from "./decode.ts";
import type { FileFacts, Graph, ImportEdge, Lookup, PackageNode, Resolution } from "./model.ts";
import { issue } from "./issues.ts";
import { lookup } from "./cache.ts";

const Names = Schema.Array(Text);
const Module = Schema.Struct({
  target: Path,
  path: Path,
  route: Names,
  inline: Names,
  test: Schema.Boolean,
  symbols: Names,
  aliases: Schema.Record(Text, Text),
  expansion: Schema.optionalKey(GraphIssue),
});
type Module = typeof Module.Type;
export type RustIndex = readonly Module[];
type Location = Pick<Module, "target" | "path" | "route" | "test">;

function same(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((part, i) => part === b[i]);
}

function directory(path: string, target: string) {
  if (target === path || posix.basename(path) === "mod.rs") return posix.dirname(path);
  return path.slice(0, -3);
}

function children(files: Set<string>, dir: string, name: string) {
  const path = posix.join(dir, name);
  return [path + ".rs", posix.join(path, "mod.rs")].filter((file) => files.has(file));
}

function aliasesIn(file: FileFacts, inline: string[]) {
  const aliases = new Map<string, string>();
  for (const edge of file.imports) {
    if (edge.declaration || edge.reference || !same(edge.module ?? [], inline)) continue;
    const local = edge.alias ?? edge.specifier.split("::").at(-1);
    if (local && local !== "*") aliases.set(local, edge.specifier);
  }
  return Object.fromEntries(aliases);
}

function moduleRow(location: Location, file: FileFacts, inline: string[], test: boolean): Module {
  const symbols = file.symbols
    .filter((s) => s.shape !== "mod" && same(s.module ?? [], inline))
    .map((s) => s.name);
  const row = {
    ...location,
    inline,
    test,
    route: [...location.route, ...inline],
    symbols,
    aliases: aliasesIn(file, inline),
  };
  const expansion = file.includes?.find((item) => same(item.module, inline))?.issue;
  return expansion ? { ...row, expansion } : row;
}

function moduleFiles(
  files: Set<string>,
  dir: string,
  path: string,
  scope: readonly string[],
  symbol: FileFacts["symbols"][number],
) {
  if (!symbol.modulePath) return children(files, dir, symbol.name);
  const base = scope.length ? dir : posix.dirname(path);
  return [posix.join(base, symbol.modulePath)].filter((p) => files.has(p));
}

function append(
  rows: Module[],
  queue: Location[],
  files: Set<string>,
  next: Location,
  parsed: Resolution<FileFacts | null>,
) {
  const file = parsed.value;
  if (!file) return;
  const test = next.test || file.role?.role === "test";
  rows.push(moduleRow(next, file, [], test));
  for (const symbol of file.symbols) {
    if (symbol.shape !== "mod") continue;
    const scope = symbol.module ?? [];
    const inline = [...scope, symbol.name];
    const childTest = test || symbol.role === "test";
    if (symbol.inline) rows.push(moduleRow(next, file, inline, childTest));
    else {
      const dir = posix.join(directory(next.path, next.target), ...scope);
      const paths = moduleFiles(files, dir, next.path, scope, symbol);
      for (const path of paths) {
        queue.push({
          path,
          target: next.target,
          route: [...next.route, ...inline],
          test: childTest,
        });
      }
    }
  }
}

function targets(pkg: PackageNode | undefined, files: Set<string>) {
  const dir = pkg?.root ?? ".";
  const paths = pkg?.entries ?? ["src/lib.rs", "src/main.rs", "lib.rs", "main.rs"];
  const extra = /^(?:src\/bin|tests|examples|benches)\/[^/]+(?:\/main)?\.rs$|^build\.rs$/u;
  const found = paths.filter((path) => files.has(path));
  for (const path of files) if (extra.test(posix.relative(dir, path))) found.push(path);
  return [...new Set(found)];
}

export function rustModules(view: Snapshot, syntax: Graph["facts"], packages: Graph["packages"]) {
  return lookup("rustModules", Schema.Array(Module), function* (manifest) {
    const pkg = (yield* packages(".")).value.find((p) => p.manifest === manifest);
    const files = new Set(view.glob("**/*.rs"));
    const rows: Module[] = [];
    const queue: Location[] = targets(pkg, files).map((path) => ({
      path,
      target: path,
      route: [],
      test: false,
    }));
    const seen = new Set<string>();
    for (const next of queue) {
      const key = JSON.stringify([next.target, next.path]);
      if (seen.has(key)) continue;
      seen.add(key);
      append(rows, queue, files, next, yield* syntax(next.path));
    }
    return { value: rows, gaps: [] };
  });
}

export const crateIndex = Effect.fnUntraced(function* (
  path: string,
  owner: Graph["owner"],
  modules: Lookup<RustIndex>,
) {
  const manifest = (yield* owner(path)).value?.manifest ?? ".";
  return (yield* modules(manifest)).value;
});

type Target = { to: string | null; external: boolean; issue?: typeof GraphIssue.Type };
const missing = { to: null, external: false };
function uncertain(cause: typeof GraphIssue.Type): Target {
  return { ...missing, issue: cause };
}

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

function follow(
  index: RustIndex,
  owner: Module,
  parts: string[],
  edge: ImportEdge,
  depth = 0,
): Target {
  if (depth > 32) return uncertain(issue(edge, "resolution", "Cyclic Rust alias"));
  const route = ancestry(owner, parts);
  if (!route) return missing;
  let current = index.find((m) => m.target === owner.target && same(m.route, route));
  if (!current) return missing;
  while (parts.length) {
    const part = parts.shift();
    if (!part || part === "*") break;
    const sub = index.filter((m) => m.target === owner.target && same(m.route, [...route, part]));
    if (sub.length > 1) return uncertain(issue(edge, "ownership", "Ambiguous Rust module " + part));
    if (sub[0]) {
      current = sub[0];
      route.push(part);
      continue;
    }
    return suffix(index, current, part, parts, edge, depth);
  }
  return { to: current.path, external: false };
}

function wildcard(
  index: RustIndex,
  owners: Module[],
  edge: ImportEdge,
  parts: string[],
  first: string,
  stars: readonly string[],
): Target {
  const matches = new Set<string>();
  for (const owner of owners) {
    if (owner.symbols.includes(first)) continue;
    for (const star of stars) {
      const found = follow(index, owner, [...star.split("::"), ...parts], edge);
      if (found.issue) return found;
      if (found.to) matches.add(found.to);
    }
  }
  if (matches.size > 1)
    return uncertain(issue(edge, "resolution", "Ambiguous Rust wildcard " + first));
  const [to] = matches;
  return { to: to ?? null, external: !to };
}
export function rustTarget(
  index: RustIndex,
  edge: ImportEdge,
  packages: readonly PackageNode[],
): Target {
  const parts = edge.specifier.replace(/^::/u, "").split("::");
  const first = String(parts[0]);
  const internal = edge.declaration || ["crate", "self", "super"].includes(first);
  const owners = index.filter((m) => m.path === edge.path && same(m.inline, edge.module ?? []));
  if (edge.wildcards) return wildcard(index, owners, edge, parts, first, edge.wildcards);
  const candidates = owners.map((owner) => follow(index, owner, [...parts], edge));
  if (new Set(candidates.map((t) => t.to)).size > 1)
    return uncertain(issue(edge, "ownership", "Ambiguous Rust target"));
  const [target = missing]: Target[] = candidates;
  if (target.to || target.issue) return target;
  if (internal) return target;
  const pkg = packages.find((p) => p.ecosystem === "cargo" && p.id.replaceAll("-", "_") === first);
  if (pkg?.entries[0]) return { to: pkg.entries[0], external: false };
  return { to: null, external: true };
}

function importedAlias(edge: ImportEdge, current: Module) {
  return edge.reference ? { to: null, external: true } : { to: current.path, external: false };
}

function suffix(
  index: RustIndex,
  current: Module,
  part: string,
  parts: string[],
  edge: ImportEdge,
  depth: number,
): Target {
  if (current.symbols.includes(part)) return { to: current.path, external: false };
  const alias = Object.hasOwn(current.aliases, part) ? current.aliases[part] : undefined;
  if (alias && !sameRoot(part, alias)) {
    const resolved = follow(index, current, [...alias.split("::"), ...parts], edge, depth + 1);
    if (!resolved.to && !resolved.issue && !/^(?:crate|self|super)::/u.test(alias))
      return importedAlias(edge, current);
    return resolved;
  }
  if (current.expansion && !edge.declaration) return uncertain(current.expansion);
  return missing;
}

export function resolvedMacro(index: RustIndex, item: typeof GraphIssue.Type) {
  const macro = item.macro;
  if (!macro?.binding) return false;
  const owners = index.filter((m) => m.path === item.path && same(m.inline, macro.module ?? []));
  const binding = macro.binding;
  return (
    owners.length > 0 &&
    owners.every((owner) => {
      const parts = binding.split("::");
      const route = ancestry(owner, parts);
      const name = parts.pop();
      if (!name || !route) return false;
      const targets = index.filter(
        (m) => m.target === owner.target && same(m.route, [...route, ...parts]),
      );
      const [target] = targets;
      if (!target || targets.length !== 1 || !Object.hasOwn(target.aliases, name)) return false;
      return !!supported(target.aliases[name] ?? "");
    })
  );
}
