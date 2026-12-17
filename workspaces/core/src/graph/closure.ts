import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { fingerprint, type Snapshot, type Digest } from "../snapshot/index.ts";
import { GraphInvalidError } from "./errors.ts";
import { Path } from "./decode.ts";
import { grouped } from "./errors.ts";
import type { Graph, GraphIssue, Boundary, Resolution, FileFacts } from "./model.ts";
import { compilerIncludes, resolveTsConfig } from "./tsconfig.ts";
import { sources, within } from "./source.ts";
import { memo } from "./cache.ts";

type Relations = Omit<Graph, "closure">;
function sorted(paths: Iterable<string>) {
  return [...new Set(paths)].sort();
}
function state(roots: readonly string[]) {
  return {
    roots: sorted(roots),
    visited: new Set(roots),
    upstream: new Set(roots),
    imports: new Set<string>(),
    callers: new Set<string>(),
    implementations: new Set<string>(),
    candidates: new Set<string>(),
    issues: new Map<string, GraphIssue>(),
    gaps: new Set<string>(),
    edges: new Map<string, Digest>(),
    symbols: new Map<string, Digest>(),
  };
}
type State = ReturnType<typeof state>;

function follow(s: State, kind: "imports" | "callers" | "implementations", path: string) {
  s[kind].add(path);
  if (kind !== "imports") s.upstream.add(path);
  s.visited.add(path);
}

const symbolRelations = Effect.fnUntraced(function* (graph: Relations, file: FileFacts) {
  const callers = new Set<string>(),
    implementations = new Set<string>();
  const sets = [];
  const gaps = new Set<string>();
  for (const symbol of file.symbols) {
    const references = yield* graph.references(symbol.id);
    const matches = yield* graph.implementations(symbol.id);
    for (const ref of references.value) if (ref.path !== file.path) callers.add(ref.path);
    for (const impl of matches.value) implementations.add(impl.path);
    for (const gap of references.gaps) gaps.add(gap);
    for (const gap of matches.gaps) gaps.add(gap);
    sets.push([symbol.id, references.value, matches.value]);
  }
  return { callers, implementations, gaps, digest: fingerprint(["symbolSets/2", sets]) };
});

type Setting = {
  kind: "compiler" | "policy" | "selection" | "dependency" | "verification" | "unresolved";
  consumers: Set<string>;
};
const kinds: [RegExp, Setting["kind"], RegExp][] = [
  [/^(tenet\.toml|decisions\.yaml)$/u, "policy", /.*/u],
  [/^\.gitattributes$/u, "selection", /.*/u],
  [/^(Cargo\.(toml|lock)|\.?rustfmt\.toml)$/u, "dependency", /\.rs$/u],
  [/^(pyproject\.toml|uv\.lock|poetry\.lock|\.?ruff\.toml|ty\.toml)$/u, "dependency", /\.pyi?$/u],
  [
    /^(package\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|package-lock\.json)$/u,
    "dependency",
    /\.[cm]?[jt]sx?$/u,
  ],
  [/^\.ox(fmt|lint)rc\.jsonc?$/u, "verification", /\.[cm]?[jt]sx?$/u],
  [/(\.lockb?|-lock\.(yaml|json))$/u, "unresolved", /.*/u],
];

type ConfigScope = {
  view: Snapshot;
  path: string;
  files: readonly string[];
  index: Map<string, Setting>;
};
const compilerInputs = Effect.fnUntraced(function* ({ view, path, files, index }: ConfigScope) {
  const config = yield* resolveTsConfig(view, path);
  const root = posix.dirname(path);
  const kind = config.gaps.length ? "unresolved" : "compiler";
  const consumers = files.filter((file) => {
    if (!/\.[cm]?[jt]sx?$/u.test(file)) return false;
    if (compilerIncludes(file, path, config)) return true;
    if (!within({ root, file })) return false;
    return (
      config.gaps.length > 0 ||
      (posix.basename(path) === "tsconfig.json" && !nestedConfig({ view, file, root }))
    );
  });
  for (const input of new Set([path, ...(config.inputs ?? [])])) {
    const setting = index.getOrInsert(input, { kind, consumers: new Set() });
    if (config.gaps.length) setting.kind = "unresolved";
    for (const file of consumers) setting.consumers.add(file);
  }
});
const discoverInputs = Effect.fnUntraced(function* (view: Snapshot) {
  const index = new Map<string, Setting>();
  const files = sources(view);
  for (const path of view.glob("**/*")) {
    const name = posix.basename(path);
    const dir = posix.dirname(path);
    if (/^(ts|js)config.*\.json$/u.test(name)) {
      yield* compilerInputs({ view, path, files, index });
      continue;
    }
    const match = kinds.find(([pattern]) => pattern.test(name));
    if (!match) continue;
    const [, kind, language] = match;
    const consumers = files.filter(
      (file) => language.test(file) && (kind === "policy" || within({ root: dir, file })),
    );
    index.set(path, { kind, consumers: new Set(consumers) });
  }
  return index;
});
function nestedConfig({ view, file, root }: { view: Snapshot; file: string; root: string }) {
  for (let dir = posix.dirname(file); dir !== root && dir !== "."; dir = posix.dirname(dir))
    if (view.file(posix.join(dir, "tsconfig.json"))) return true;
  return false;
}
const indexes = new WeakMap<Snapshot, Effect.Success<ReturnType<typeof discoverInputs>>>();
export const configurationInputs = Effect.fnUntraced(function* (view: Snapshot) {
  const known = indexes.get(view);
  if (known) return known;
  return indexes.getOrInsert(view, yield* discoverInputs(view));
});

function linkedConfigs(view: Snapshot, s: State, all: ReadonlyMap<string, Setting>) {
  const configs: string[] = [];
  for (const [path, { consumers }] of all)
    if (s.visited.has(path) || !s.visited.isDisjointFrom(consumers)) configs.push(path);
  for (const m of view.manifest.members) {
    if (m.lane === "generated" && (s.visited.has(m.path) || s.candidates.has(m.path)))
      configs.push(m.path);
  }
  return sorted(configs);
}
function digest(domain: string, index: Map<string, Digest>) {
  return fingerprint([domain, [...index].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
}

function result(configs: string[], s: State, widened: Boundary["widened"]): Resolution<Boundary> {
  const { gaps, issues = [] } = grouped([...s.issues.values()]);
  return {
    gaps: sorted([...gaps, ...s.gaps]),
    issues,
    warnings: [],
    value: {
      roots: s.roots,
      imports: sorted(s.imports),
      callers: sorted(s.callers),
      implementations: sorted(s.implementations),
      candidates: sorted(s.candidates),
      configs,
      edges: digest("edges/2", s.edges),
      symbolSets: digest("symbols/2", s.symbols),
      widened,
    },
  };
}

const recordEdges = Effect.fnUntraced(function* (
  graph: Relations,
  s: State,
  path: string,
  callers: readonly string[],
) {
  const linked = yield* graph.linked(path);
  for (const item of linked.issues) s.issues.set(item.id, item);
  for (const edge of linked.value?.imports ?? []) {
    if (edge.to) follow(s, "imports", edge.to);
    for (const candidate of edge.candidates ?? []) s.candidates.add(candidate);
  }
  s.edges.set(path, fingerprint(["relations/2", linked.value?.imports ?? [], callers]));
});
function recordSymbols(
  s: State,
  path: string,
  related: Effect.Success<ReturnType<typeof symbolRelations>>,
) {
  for (const gap of related.gaps) s.gaps.add(gap);
  s.symbols.set(path, related.digest);
  for (const caller of related.callers) follow(s, "callers", caller);
  for (const impl of related.implementations) follow(s, "implementations", impl);
}

function widening(s: State) {
  return [...s.issues.values()].some((i) => i.kind !== "generated_input") ? "repo" : "none";
}

export function closure(view: Snapshot, graph: Relations): Graph["closure"] {
  const files = new Set(sources(view));

  const symbols = memo(
    Effect.fnUntraced(function* (path: string) {
      const { value } = yield* graph.facts(path);
      return value ? yield* symbolRelations(graph, value) : null;
    }),
  );
  return Effect.fn("tenet.graph.closure")(function* (
    roots: readonly string[],
    mode: "impact" | "evidence" = "evidence",
  ) {
    yield* Schema.decodeUnknownEffect(Schema.Array(Path))(roots).pipe(
      Effect.mapError(
        (cause) => new GraphInvalidError({ message: "Invalid closure roots", cause }),
      ),
    );
    const s = state(roots);
    // A dependency's other consumers are siblings, not callers of a changed root.
    const incoming = new Map<string, readonly string[]>();
    for (const path of s.upstream) {
      const reverse = yield* graph.reverse(path);
      incoming.set(path, reverse.value);
      for (const caller of reverse.value) follow(s, "callers", caller);
      if (mode === "impact" || !files.has(path)) continue;
      const related = yield* symbols(path);
      if (related) recordSymbols(s, path, related);
    }
    for (const path of s.visited) {
      if (files.has(path)) yield* recordEdges(graph, s, path, incoming.get(path) ?? []);
    }
    const widened = widening(s);
    return result(linkedConfigs(view, s, yield* configurationInputs(view)), s, widened);
  });
}
