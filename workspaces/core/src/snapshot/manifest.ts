import { Schema } from "effect";
import { Digest, fingerprint } from "./digest.ts";
import { Member } from "./model.ts";
function identity(members: readonly Member[]) {
  return fingerprint(["tenet.tree/2", members]);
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
