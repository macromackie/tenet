import { Context, type Effect, Option, Schema } from "effect";
import * as K from "../kernel/index.ts";
import type { SnapshotError } from "./errors.ts";
import { FilePath, GeneratedPath, normalize } from "./paths.ts";

function exact<const F extends Record<string, Schema.Codec<unknown>>>(fields: F) {
  const shape = Schema.Struct(fields);
  const decode = Schema.decodeUnknownOption(shape, { onExcessProperty: "error" });
  return Schema.declare((raw): raw is typeof shape.Type => Option.isSome(decode(raw)));
}

export const Entry = exact({
  hash: K.Digest,
  mode: Schema.Literals(["file", "executable", "symlink"]),
});
export type Entry = typeof Entry.Type;

const Edit = exact({ path: FilePath, text: Schema.NullOr(Schema.String) });
export const SnapshotOverlay = Schema.Array(Edit).check(
  Schema.makeFilter((edits) => {
    const paths = new Set(edits.map(({ path }) => normalize(path)));
    return paths.size === edits.length || "Duplicate overlay path";
  }),
);
export type SnapshotOverlay = typeof SnapshotOverlay.Type;

const canonicalPath = Schema.String.check(
  Schema.makeFilter((path) => normalize(path) === path && Schema.is(FilePath)(path)),
);
export const Change = Schema.Union([
  exact({ kind: Schema.Literals(["add", "edit", "delete"]), path: canonicalPath }),
  exact({ kind: Schema.Literal("rename"), from: canonicalPath, path: canonicalPath }).check(
    Schema.makeFilter(({ from, path }) => from !== path || "Expected a different rename target"),
  ),
]);
export type Change = typeof Change.Type;

export const GeneratedInputs = Schema.Array(
  Schema.Struct({
    path: GeneratedPath,
    entry: Schema.NullOr(
      Entry.check(
        Schema.makeFilter((entry) => entry.mode !== "symlink" || "Unexpected generated symlink"),
      ),
    ),
  }),
).check(
  Schema.makeFilter(
    (items) =>
      items.every(({ path }, i) => !i || (items[i - 1]?.path ?? "") < path) ||
      "Unordered generated inputs",
  ),
);
export type GeneratedInputs = typeof GeneratedInputs.Type;

export const SnapshotIdentity = Schema.Struct({
  id: K.Digest,
  host: K.Digest,
  virtual: Schema.Boolean,
});
export interface Snapshot {
  readonly identity: K.Query<string, typeof SnapshotIdentity.Type, SnapshotError>;
  readonly generated: K.Query<string, GeneratedInputs, SnapshotError>;
  readonly projectedFile: K.Query<string, Entry | null, SnapshotError>;
  readonly projectedGlob: K.Query<string, readonly string[], SnapshotError>;
  readonly id: K.Digest;
  readonly file: K.Query<string, Entry | null, SnapshotError>;
  readonly exists: K.Query<string, boolean, SnapshotError>;
  readonly list: K.Query<string, readonly string[], SnapshotError>;
  readonly glob: K.Query<string, readonly string[], SnapshotError>;
  bytes(hash: K.Digest): Effect.Effect<Uint8Array, SnapshotError>;
}

export class SnapshotService extends Context.Service<SnapshotService, Snapshot>()(
  "tenet/snapshot/Snapshot",
) {}

export type Revision = {
  readonly baseSha?: string | null;
  readonly base: Snapshot;
  readonly head: Snapshot;
  readonly changes: readonly Change[];
};
