import { posix } from "node:path";
import { Effect } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import type { FileQueries } from "./file-queries.ts";
import type { FileFacts, GraphIssue, PackageNode, SymbolRef } from "../syntax/file-schema.ts";
import { GraphInvalidError } from "../syntax/errors.ts";
import { memo } from "./parse-cache.ts";
import { repoPath } from "./packages.ts";

type Location = {
  target: { path: string; pkg: PackageNode | undefined; modules: Map<string, Module[]> };
  route: string[];
  path: string;
  dir: string;
  inline: string[];
  test: boolean;
  ancestry: string[];
};
export type Module = Location & {
  symbols: Map<string, boolean>;
  aliases: Map<string, string>;
  stars: string[];
  candidates: Map<string, string[]>;
  expansion: GraphIssue | undefined;
};
export type RustIndex = readonly Module[];
export function same({ a, b }: { a: readonly string[]; b: readonly string[] }) {
  return a.length === b.length && a.every((part, i) => part === b[i]);
}
function roots({ files, pkg }: { files: Set<string>; pkg: PackageNode | undefined }) {
  const dir = pkg?.root ?? ".";
  const paths = new Set(pkg?.entries ?? ["src/lib.rs", "src/main.rs", "lib.rs", "main.rs"]);
  const extra = /^(?:src\/bin|tests|examples|benches)\/[^/]+(?:\/main)?\.rs$|^build\.rs$/u;
  for (const path of files) if (extra.test(posix.relative(dir, path))) paths.add(path);
  const tests = new Set(pkg?.testTargets);
  return [...paths]
    .filter((p) => files.has(p))
    .map((path): Location => ({
      target: { path, pkg, modules: new Map() },
      path,
      test: tests.has(path) || posix.relative(dir, path).startsWith("tests/"),
      route: [],
      inline: [],
      dir: posix.dirname(path),
      ancestry: [path],
    }));
}
type Child = { owner: Module; symbol: SymbolRef; queue: Location[]; files: Set<string> };
function enqueue({ owner, symbol, queue, files }: Child) {
  const { name, modulePath, inline } = symbol;
  const parent = modulePath && !owner.inline.length ? posix.dirname(owner.path) : owner.dir;
  const dir = posix.join(parent, modulePath ?? name);
  const route = [...owner.route, name];
  const test = owner.test || symbol.role === "test";
  const child = { target: owner.target, route, test, dir, ancestry: owner.ancestry };
  if (inline) {
    queue.push({ ...child, inline: [...owner.inline, name], path: owner.path });
    return;
  }
  const choices = modulePath ? [dir] : [dir + ".rs", posix.join(dir, "mod.rs")];
  const paths = choices.filter((p) => repoPath(p) && p !== ".");
  owner.candidates.set(
    name,
    paths.filter((p) => !files.has(p)),
  );
  for (const path of paths.filter((p) => files.has(p) && !owner.ancestry.includes(p)))
    queue.push({
      ...child,
      path,
      dir: modulePath ? posix.dirname(path) : dir,
      inline: [],
      ancestry: [...owner.ancestry, path],
    });
}
type Visit = { location: Location; file: FileFacts; queue: Location[]; files: Set<string> };
function visit({ location, file, queue, files }: Visit) {
  const { inline } = location;
  const owner: Module = {
    ...location,
    test: location.test || file.role?.role === "test",
    symbols: new Map(),
    aliases: new Map(),
    stars: [],
    candidates: new Map(),
    expansion: file.includes?.find((item) => same({ a: item.module, b: inline }))?.issue,
  };
  for (const symbol of file.symbols) {
    if (!same({ a: symbol.module ?? [], b: inline })) continue;
    if (symbol.shape === "mod") enqueue({ owner, symbol, queue, files });
    else owner.symbols.set(symbol.name, symbol.exported);
  }
  owner.target.modules.getOrInsert(owner.route.join("::"), []).push(owner);
  importsOf({ owner, file });
  return owner;
}
function importsOf({ owner, file }: { owner: Module; file: FileFacts }) {
  const { inline } = owner;
  for (const edge of file.imports) {
    if (edge.declaration || edge.reference || !same({ a: edge.module ?? [], b: inline })) continue;
    const name = edge.alias ?? edge.specifier.split("::").at(-1);
    if (name === "*" && edge.kind === "reexport") owner.stars.push(edge.specifier.slice(0, -3));
    else if (name) owner.aliases.set(name, edge.specifier);
  }
}

type Crates = Pick<FileQueries, "packages"> & { view: Snapshot; syntax: FileQueries["facts"] };
export function rustModules({ view, syntax, packages }: Crates) {
  return memo(
    Effect.fnUntraced(function* () {
      const cargo = (yield* packages(".")).value.filter((p) => p.ecosystem === "cargo");
      const files = new Set(view.glob("**/*.rs"));
      const queue = (cargo.length ? cargo : [undefined]).flatMap((pkg) => roots({ pkg, files }));
      const rows: Module[] = [];
      for (const location of queue) {
        if (queue.length > 65536)
          return yield* new GraphInvalidError({
            message: "Rust module expansion exceeds 65536 occurrences",
          });
        const file = (yield* syntax(location.path)).value;
        if (file) rows.push(visit({ location, file, queue, files }));
      }
      return rows;
    }),
  );
}
export type RustModules = ReturnType<typeof rustModules>;
