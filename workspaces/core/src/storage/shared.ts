import { Effect, Schema } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { corrupt, decode } from "./errors.ts";

export const Entries = Schema.Array(Schema.Tuple([K.Digest, K.Json]));
const isAuthority = Schema.is(
  Schema.Struct({
    trace: Schema.Struct({
      root: Schema.Struct({ key: Schema.Struct({ name: Schema.Literal("evidence.authority") }) }),
    }),
  }),
);
const isProof = Schema.is(E.StoredProof);
const supportOf = Schema.is(E.AuthorityEvidence);
const inputObject = Schema.is(Schema.JsonObject);

type Objects = Map<K.Digest, K.Json>;
type Links = Map<K.Digest, K.Digest>;

// The authority query and its observation both cite base/head proof digests.
// Rebind those citations after changing reuse flags, in either direction.
function relink(objects: Objects, links: Links) {
  if (!links.size) return true;
  const updates: Objects = new Map();
  for (const [key, entry] of objects) {
    const raw: unknown = entry;
    if (!isAuthority(raw) || !isProof(raw)) continue;
    if (K.fingerprint(raw) !== key) return false;
    const { trace } = raw;
    const { root, value } = trace;
    const support: unknown = value.support;
    const input: unknown = root.key.input;
    if (!supportOf(support) || !inputObject(input)) continue;
    if (!support.comparisons.some((c) => links.has(c.evidence))) continue;
    const comparisons = support.comparisons.map(({ id, evidence }) => ({
      id,
      evidence: links.get(evidence) ?? evidence,
    }));
    const observation = { ...value, support: { ...support, comparisons } };
    const query = { ...root.key, input: { ...input, comparisons } };
    const bound = { key: query, hash: K.fingerprint(observation) };
    const proof = { ...raw, trace: { ...trace, value: observation, root: bound } };
    objects.delete(key);
    updates.set(K.fingerprint(proof), proof);
  }
  for (const [key, proof] of updates) objects.set(key, proof);
  return true;
}

function rekey(
  objects: Objects,
  links: Links,
  key: K.Digest,
  proof: E.StoredProof,
  reused: boolean,
) {
  const updated = { ...proof, trace: { ...proof.trace, reused } };
  const digest = K.fingerprint(updated);
  objects.delete(key);
  objects.set(digest, updated);
  links.set(key, digest);
}

// Reuse belongs to the run. Store only the ordinals needed to recover its sealed proofs.
export const canonical = Effect.fnUntraced(function* (run: E.Sealed) {
  const objects = new Map(run.objects);
  const links: Links = new Map();
  for (const rows of [run.report.obligations, run.manifest.comparisons ?? []]) {
    for (const row of rows) {
      if (!row.reused) continue;
      const key = row.evidence[0];
      const proof = E.verifiedProof(run, key);
      if (!proof) return yield* corrupt("Missing verified proof");
      rekey(objects, links, key, proof, false);
    }
  }
  if (!relink(objects, links)) return yield* corrupt("Invalid authority citation");
  const hits = new Set(links.values());
  const rows = [...objects].sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  const reused: number[] = [];
  for (const [i, [key]] of rows.entries()) if (hits.has(key)) reused.push(i);
  return { rows, reused };
});

export const restoreProofs = Effect.fnUntraced(function* (
  rows: typeof Entries.Type,
  reused: readonly number[],
) {
  const objects = new Map(rows);
  const links: Links = new Map();
  for (const position of reused) {
    const row = rows[position];
    if (!row) return yield* corrupt("Missing shared proof");
    const proof = yield* decode(E.StoredProof, row[1]);
    if (proof.trace.reused || K.fingerprint(proof) !== row[0])
      return yield* corrupt("Invalid shared proof");
    rekey(objects, links, row[0], proof, true);
  }
  if (!relink(objects, links)) return yield* corrupt("Invalid authority citation");
  if (objects.size !== rows.length) return yield* corrupt("Duplicate object");
  return objects;
});
