import { Schema } from "effect";
import { Digest, hashBytes } from "./digest.ts";
import { Member } from "./model.ts";
function identity(members: readonly Member[]) {
  // Manifest keys are fixed. Emit them in fingerprint order without sorting each file.
  const rows = members.map(({ entry, lane, path }) => ({
    entry: entry && { hash: entry.hash, mode: entry.mode },
    lane,
    path,
  }));
  return hashBytes(new TextEncoder().encode(JSON.stringify(["tenet.tree/2", rows])));
}
export const Manifest = Schema.Struct({
  schema: Schema.Literal("tenet.tree/2"),
  id: Digest,
  members: Schema.Array(Member),
}).check(
  Schema.makeFilter(
    ({ members, id }) =>
      members.every(({ path }, i) => (members[i - 1]?.path ?? "") < path) &&
      identity(members) === id,
  ),
);
export type Manifest = typeof Manifest.Type;
export function manifest(items: Member[]): Manifest {
  const members = Object.freeze(
    items
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .map((item) => Object.freeze(item)),
  );
  return Object.freeze({ schema: "tenet.tree/2", id: identity(members), members });
}
