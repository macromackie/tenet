import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Reader, QueryRuntime } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { GraphIssue, Path, Text } from "./decode.ts";
import type { FileFacts, Graph, ImportEdge, Lookup, PackageNode, Resolution } from "./index.ts";
import { issue } from "./issues.ts";
import { register } from "./query.ts";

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
    if (edge.declaration || !same(edge.module ?? [], inline)) continue;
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
      for (const path of children(files, dir, symbol.name)) {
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

export function rustModules(
  view: Snapshot,
  rt: QueryRuntime,
  syntax: Graph["facts"],
  packages: Graph["packages"],
) {
  return register(
    rt,
    "rustModules",
    view.list.input,
    Schema.Array(Module),
    function* (read, manifest) {
      const pkg = (yield* read.get(packages, ".")).value.find((p) => p.manifest === manifest);
      const files = new Set(yield* read.get(view.glob, "**/*.rs"));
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
        append(rows, queue, files, next, yield* read.get(syntax, next.path));
      }
      return { value: rows, gaps: [] };
    },
  );
}

export const crateIndex = Effect.fnUntraced(function* (
  read: Reader,
  path: string,
  owner: Graph["owner"],
  modules: Lookup<RustIndex>,
) {
  const manifest = (yield* read.get(owner, path)).value?.manifest ?? ".";
  return (yield* read.get(modules, manifest)).value;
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

export function rustTarget(
  index: RustIndex,
  edge: ImportEdge,
  packages: readonly PackageNode[],
): Target {
  const parts = edge.specifier.replace(/^::/u, "").split("::");
  const first = parts[0] ?? "";
  const internal = edge.declaration || ["crate", "self", "super"].includes(first);
  const owners = index.filter((m) => m.path === edge.path && same(m.inline, edge.module ?? []));
  const candidates = owners.map((owner) => follow(index, owner, [...parts], edge));
  if (new Set(candidates.map((t) => t.to)).size > 1)
    return uncertain(issue(edge, "ownership", "Ambiguous Rust target"));
  const target = candidates[0];
  if (target?.to) return target;
  if (internal) return target ?? missing;
  const pkg = packages.find((p) => p.ecosystem === "cargo" && p.id.replaceAll("-", "_") === first);
  if (pkg?.entries[0]) return { to: pkg.entries[0], external: false };
  return { to: null, external: true };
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
  if (alias && alias !== edge.specifier)
    return follow(index, current, [...alias.split("::"), ...parts], edge, depth + 1);
  if (current.expansion && !edge.declaration) return uncertain(current.expansion);
  return missing;
}
