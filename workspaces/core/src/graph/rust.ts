import { parameters } from "./rust-token-trees.ts";
import { Scope, type Binding } from "./scopes.ts";
import type { Operations } from "./operations.ts";
import { member } from "./references.ts";
import { rustExecution, type RustSyntax } from "./rust-macros.ts";

import { posix } from "node:path";
import { Effect } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import type { Graph, FileFacts, GraphIssue, PackageNode, SymbolRef } from "./model.ts";
import { GraphInvalidError } from "./errors.ts";
import { memo } from "./cache.ts";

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

type Crates = Pick<Graph, "packages"> & { view: Snapshot; syntax: Graph["facts"] };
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

function symbolScope(log: Operations) {
  const root = new Scope();
  for (const symbol of log.file.symbols) {
    if (symbol.exported)
      log.expose(symbol, symbol.name, symbol.name, null, symbol.shape === "type");
    if (symbol.shape === "mod") root.names.set(symbol.name, { specifier: symbol.name, name: "*" });
  }
  return root;
}

function rustBindings(log: Operations) {
  const root = symbolScope(log);
  const references = new Map<number, Binding>();
  for (const edge of log.file.imports) {
    if (edge.declaration) continue;
    const specifier = edge.specifier;
    const name = specifier.slice(specifier.lastIndexOf(":") + 1);
    const local = edge.alias ?? name;
    const binding = { specifier, name };
    if (edge.reference) {
      const offset = (log.source.starts[edge.line - 1] ?? 0) + edge.column - 1;
      references.set(offset, binding);
      continue;
    }
    if (edge.module?.length) continue;
    if (name !== "*") root.names.set(local, binding);
    if (edge.kind === "reexport") log.expose(edge, name, local, binding);
  }
  return { root, references };
}

function rustScopes(root: Scope, code: string) {
  const params = parameters(code);
  let scope = root;
  return (token: RegExpExecArray) => {
    if (token[0] === "{") {
      scope = new Scope(scope);
      for (const name of params.get(token.index) ?? []) scope.names.set(name, null);
    }
    if (token[0] === "}") scope = scope.parent ?? root;

    return scope;
  };
}

function rustCall(log: Operations, scope: Scope, start: number, path: string, reference?: Binding) {
  const callee = path.replace(/\s/gu, "").replaceAll("::", ".");
  if (/^(?:if|while|for|match|return|pub|fn|let|as|in)$/u.test(callee)) return;
  const [name = "", ...rest] = callee.split(".");
  let binding = scope.lookup(name);
  if (binding !== null && reference && !path.includes(".")) binding = reference;
  else if (binding && rest.length) binding = member(binding, rest.join("."));
  log.invoke(start, callee, binding);
}

function genericPaths(log: Operations, code: string) {
  const masked = code.replace(/::\s*<[\w\s,:&'[\]]+>(?=\s*[(;])/gu, (part) =>
    part.replace(/[^\r\n]/g, " "),
  );
  for (const item of masked.matchAll(/::\s*</gu))
    log.source.gap(item.index, "unsupported Rust generic path");
  return masked;
}

function letBinding(
  log: Operations,
  scope: Scope,
  code: string,
  token: RegExpExecArray,
  name: string,
) {
  const start = token.index + token[0].length;
  const expr = code
    .slice(start)
    .match(/^\s*(?::[^=;]+)?=\s*([^;]+)/u)?.[1]
    ?.trim();
  const path = expr?.replace(/\s/gu, "").replaceAll("::", ".");
  if (!path || !/^\w+(?:\.\w+)*$/u.test(path)) {
    if (expr && /\w+\s*\[|\b(?:if|match)\b/u.test(expr))
      log.source.gap(start, "dynamic Rust binding");
    scope.names.set(name, null);
    return;
  }
  bindPath(scope, name, path);
}

function bindPath(scope: Scope, name: string, path: string) {
  const [base = "", ...rest] = path.split(".");
  const binding = scope.lookup(base);
  if (binding && rest.length) scope.names.set(name, member(binding, rest.join(".")));
  else if (binding === undefined && rest.length)
    scope.names.set(name, { specifier: null, name: path });
  else scope.names.set(name, binding ?? null);
}

export function rustOperations({ log, syntax }: { log: Operations; syntax: RustSyntax }) {
  const code = genericPaths(log, rustExecution(syntax));
  const { root, references } = rustBindings(log);
  const context = rustScopes(root, code);
  const tokens =
    /\bunsafe\s*(?=\{|(?:extern\s+)?fn\s+\w)|\b(?:fn|struct|enum)\s+\w+|\b(\w+(?:\s*(?:::|\.)\s*\w+)*)\s*\(|[{}]|\blet\s+(?:mut\s+)?(\w+)/gu;
  for (const match of code.matchAll(tokens)) {
    const scope = context(match);
    if (match[2]) letBinding(log, scope, code, match, match[2]);
    if (match[0].trim() === "unsafe") {
      const block = code[match.index + match[0].length] === "{";
      log.record(match.index, "unsafe-block", block ? "unsafe" : "unsafe fn", null);
      continue;
    }
    if (match[1]) rustCall(log, scope, match.index, match[1], references.get(match.index));
  }
  for (const dynamic of code.matchAll(/(?:\]|\))\s*\(|\b(?:dyn\s+Fn|asm!)\b/gu))
    log.source.gap(dynamic.index, "unsupported dynamic Rust invocation");
}
