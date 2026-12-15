import { Effect, Schema } from "effect";
import { dependencyId, direct, node } from "./dependencies.ts";
import { Digest, Json, fingerprint, queryId } from "./fingerprint.ts";
import type { Chunks, Query, Trace } from "./index.ts";
import { Key, type Dependency } from "./validate.ts";

const Record = Schema.Struct({
  key: Key,
  hash: Digest,
  edges: Schema.Array(Schema.Natural),
  value: Schema.optionalKey(Json),
});
type Record = typeof Record.Type;
const Batch = Schema.fromJsonString(Schema.Array(Record));
type Table = ReadonlyMap<Digest, Trace<Json>>;

function pack(table: Table, retain: (name: string) => boolean) {
  const records: Record[] = [];
  const indices = new Map<Digest, number>();
  function insert(dep: Dependency): number {
    const id = dependencyId(dep);
    return indices.getOrInsertComputed(id, () => {
      const edges = direct(dep).map(insert);
      const { key, hash } = dep;
      const value = retain(key.name) ? table.get(id)?.value : undefined;
      const record = value === undefined ? { key, hash, edges } : { key, hash, edges, value };
      return records.push(record) - 1;
    });
  }
  for (const { root } of table.values()) if (retain(root.key.name)) insert(root);
  return records;
}

// Only backward indices are valid. A truncated or cyclic batch cannot seed the runtime.
function unpack(records: readonly Record[]) {
  const nodes: Dependency[] = [];
  const traces = new Map<Digest, Trace<Json>>();
  const seen = new Set<Digest>();
  for (const record of records) {
    const id = queryId(record.key);
    if (seen.has(id)) return;
    seen.add(id);
    const deps: Dependency[] = [];
    for (const index of record.edges) {
      const dep = nodes[index];
      if (!dep) return;
      deps.push(dep);
    }
    if (new Set(deps).size !== deps.length) return;
    const root = node(record, deps, id);
    nodes.push(root);
    if (record.value !== undefined)
      traces.set(id, { root, deps: direct(root), value: record.value, reused: true });
  }
  return traces;
}

export type Selection = (name: string) => "retain" | "transient" | "regular";

export class QueryBatch {
  private dirty = false;

  constructor(
    private readonly chunks: Chunks,
    private readonly key: Digest,
    private readonly previous: Digest,
    readonly exact: boolean,
    readonly select: Selection,
    private readonly traces: Table,
  ) {}

  lookup<O extends Json>(
    id: Digest,
    query: Pick<Query<Json, O>, "output" | "reusable" | "incremental">,
  ) {
    const hit = this.traces.get(id);
    if (!hit || (!this.exact && !query.incremental)) return Effect.succeed(undefined);
    return query.output(hit.value).pipe(
      Effect.map((value) => {
        if (query.reusable?.(value) === false || fingerprint(value) !== hit.root.hash) return;
        return { ...hit, value };
      }),
      Effect.orElseSucceed(() => undefined),
    );
  }

  changed() {
    this.dirty = true;
  }

  save(table: Table) {
    if (!this.dirty && this.exact) return Effect.void;
    const records = pack(table, (name) => this.select(name) === "retain");
    return Schema.encodeEffect(Batch)(records).pipe(
      Effect.flatMap((text) => this.chunks.write(this.key, text)),
      Effect.andThen(this.chunks.write(this.previous, this.key)),
      Effect.ignore,
    );
  }
}

export const loadBatch = Effect.fn("tenet.kernel.loadBatch")(function* (
  chunks: Chunks,
  key: Digest,
  previous: Digest,
  select: Selection,
) {
  const exact = yield* chunks.read(key);
  const prior = exact ? null : yield* chunks.read(previous);
  const text = exact ?? (Schema.is(Digest)(prior) ? yield* chunks.read(prior) : null);
  const traces =
    text &&
    (yield* Schema.decodeUnknownEffect(Batch, { onExcessProperty: "error" })(text).pipe(
      Effect.map(unpack),
      Effect.orElseSucceed(() => undefined),
    ));
  return new QueryBatch(chunks, key, previous, !!exact, select, traces || new Map());
});
