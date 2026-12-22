import { Effect, Schema } from "effect";
import { Digest, Entry, type Snapshot } from "../../snapshot/index.ts";
import { grouped } from "../syntax/errors.ts";
import { sources } from "../syntax/source.ts";
import { GraphIssue, Path } from "../syntax/file-schema.ts";
import type { FileQueries } from "./file-queries.ts";
import { Observations, type ImportCache } from "./import-summaries.ts";

const paths = Schema.Array(Path);
const Row = Schema.Struct({
  path: Path,
  entry: Entry,
  ordinary: Schema.Boolean,
  all: paths,
  runtime: paths,
  missing: paths,
  issues: Schema.Array(GraphIssue),
  observations: Observations,
});
type Row = typeof Row.Type;
const Network = Schema.Struct({
  rows: Schema.Array(Row),
  callers: Schema.Record(Path, paths),
  rust: Digest,
});
type Network = typeof Network.Type;
export type Adjacency = Pick<Network, "rows" | "callers">;
export type Imports = FileQueries["imports"] & { index: ImportCache };

type Input = { view: Snapshot; imports: Imports; side: "base" | "head" };
const resolveRow = Effect.fnUntraced(function* (
  { view, imports }: Input,
  path: string,
  entry: Entry,
) {
  const { value, issues } = yield* imports(path);
  const all = new Set<string>(),
    runtime = new Set<string>(),
    missing = new Set<string>();
  for (const edge of value) {
    for (const candidate of edge.candidates ?? []) missing.add(candidate);
    if (!edge.to) continue;
    all.add(edge.to);
    if (edge.usage === "runtime" && !(edge.reference && edge.path === edge.to))
      runtime.add(edge.to);
  }
  const observations = imports.index.observations.get(path) ?? {
    declared: [],
    directories: [],
    contents: [],
  };
  return {
    path,
    entry,
    ordinary: Boolean(view.file(path)),
    issues,
    observations,
    all: [...all],
    runtime: [...runtime],
    missing: [...missing],
  };
});

function reverseIndex(prior: Network) {
  const changes = new Map<string, Set<string>>();
  function update(row: Row, add: boolean) {
    for (const target of [...row.all, ...row.missing]) {
      const callers = changes.getOrInsertComputed(target, () => {
        if (!Object.hasOwn(prior.callers, target)) return new Set<string>();
        return new Set(prior.callers[target]);
      });
      if (add) callers.add(row.path);
      else callers.delete(row.path);
    }
  }
  function finish() {
    const callers = new Map(Object.entries(prior.callers));
    for (const [path, paths] of changes) {
      if (paths.size) callers.set(path, [...paths].sort());
      else callers.delete(path);
    }
    return Object.fromEntries(callers);
  }
  return { update, finish };
}

function reusable({ view, imports }: Input, row: Row, entry: Entry, sameRust: boolean) {
  if (row.entry.hash !== entry.hash || row.entry.mode !== entry.mode) return false;
  if (row.ordinary !== Boolean(view.file(row.path))) return false;
  if (!sameRust && row.path.endsWith(".rs")) return false;
  return imports.index.valid(row.observations, row.all, row.missing);
}

const patch = Effect.fnUntraced(function* (
  input: Input,
  rust: Digest,
  prior: Network = { rows: [], callers: {}, rust },
) {
  const { view } = input;
  const pending = new Map(prior.rows.map((row) => [row.path, row]));
  const reverse = reverseIndex(prior);
  const rows: Row[] = [];
  let changed = false;
  for (const path of sources(view)) {
    const entry = view.projectedFile(path);
    if (!entry) continue;
    const old = pending.get(path);
    pending.delete(path);
    if (old && reusable(input, old, entry, rust === prior.rust)) {
      rows.push(old);
      continue;
    }
    changed = true;
    if (old) reverse.update(old, false);
    const row = yield* resolveRow(input, path, entry);
    reverse.update(row, true);
    rows.push(row);
  }
  if (!changed && !pending.size) return prior;
  for (const removed of pending.values()) reverse.update(removed, false);
  return { rows, callers: reverse.finish(), rust };
});

// A new side can start from the other side's validated rows within this parse cache.
const networks = new WeakMap<
  NonNullable<ImportCache["reconcile"]>,
  Map<Digest, { id: Digest; network: Network }>
>();
export const adjacency = Effect.fn("tenet.graph.adjacency")(function* (input: Input) {
  const { reconcile, scope } = input.imports.index;
  let network: Network;
  if (reconcile) {
    const { common, rust } = yield* scope(".");
    const shared = networks.getOrInsertComputed(reconcile, () => new Map());
    const previous = shared.get(common);
    if (previous?.id === input.view.id) network = previous.network;
    else {
      network = yield* reconcile("adjacency", input.side, common, Network, (prior) =>
        patch(input, rust, prior ?? previous?.network),
      );
      shared.set(common, { id: input.view.id, network });
    }
  } else network = yield* patch(input, input.view.id);
  const { rows, callers } = network;
  const { issues = [], gaps } = grouped(rows.flatMap((row) => row.issues));
  return { value: { rows, callers }, issues, gaps, warnings: [] };
});
