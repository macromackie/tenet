import { type Effect, Schema } from "effect";
import { Digest } from "./digest.ts";
import type { Manifest } from "./manifest.ts";
import type { SnapshotError } from "./errors.ts";
import { FilePath, GeneratedPath, normalize } from "./paths.ts";

export const Entry = Schema.Struct({
  hash: Digest,
  mode: Schema.Literals(["file", "executable", "symlink"]),
});
export type Entry = typeof Entry.Type;
const validFile = Schema.is(FilePath);
export const Path = Schema.String.check(
  Schema.makeFilter((p) => p === normalize(p) && validFile(p)),
);
export const Member = Schema.Struct({
  path: Path,
  lane: Schema.Literals(["ordinary", "generated"]),
  entry: Schema.NullOr(Entry),
}).check(
  Schema.makeFilter((m) =>
    m.lane === "ordinary"
      ? m.entry !== null
      : Schema.is(GeneratedPath)(m.path) && m.entry?.mode !== "symlink",
  ),
);
export type Member = typeof Member.Type;
export const Change = Schema.Struct({
  kind: Schema.Literals(["add", "delete", "edit", "rename"]),
  before: Schema.NullOr(Member),
  after: Schema.NullOr(Member),
  match: Schema.NullOr(Schema.Literals(["exact", "hint"])),
});
export type Change = typeof Change.Type;
export type SideBytes = (hash: Digest) => Effect.Effect<Uint8Array, SnapshotError>;
export type Snapshot = {
  readonly id: Digest;
  readonly manifest: Manifest;
  readonly bytes: SideBytes;
  readonly file: (path: string) => Entry | null;
  readonly list: (dir: string) => readonly string[];
  readonly glob: (pattern: string) => readonly string[];
  readonly projectedFile: (path: string) => Entry | null;
  readonly projectedGlob: (pattern: string) => readonly string[];
};
export type Revision = {
  readonly root: string;
  readonly baseSha: string | null;
  readonly headSha: string | null;
  readonly base: Snapshot;
  readonly head: Snapshot;
  readonly changes: readonly Change[];
};
