import { Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { encode, Text } from "./decode.ts";
import { capturePolicy, decodeExcerpt, type PolicyClause } from "./policy-excerpt.ts";
import { Exclusions } from "./exclusions.ts";
import { Row } from "./report.ts";

export const End = Schema.Literals(["finished", "failed", "cancelled"]);
export type End = typeof End.Type;

function identity({ id, cell, clause, subject, scope }: C.Obligation) {
  return id === K.fingerprint({ cell, clause, subject, scope });
}

function unique(values: readonly string[]) {
  return new Set(values).size === values.length;
}

function validChange(change: C.PolicyChange) {
  return [
    change.affectedOwners,
    change.missingProjections,
    change.obsoleteChecks,
    change.lostSubjects,
  ].every(unique);
}

export const Inventory = C.Inventory.check(
  Schema.makeFilter((inv) => !inv.omitted || "Unpartitioned exclusions"),
  Schema.makeFilter(({ items }) => items.every(identity) || "Invalid obligation ID"),
  Schema.makeFilter(({ scope }) => typeof scope === "string" || unique(scope) || "Duplicate scope"),
  Schema.makeFilter(
    ({ policyChanges = [] }) =>
      (unique(policyChanges.map((c) => c.clause)) && policyChanges.every(validChange)) ||
      "Duplicate policy change",
  ),
);

export const Manifest = Schema.Struct({
  inventory: Inventory,
  exclusions: Schema.optionalKey(Exclusions),
  // Older seals include base-code assessments in the report and omit this field.
  comparisons: Schema.optionalKey(Schema.Array(Row)),
  links: Schema.Record(Text, K.Digest),
  end: End,
  policyExcerpt: Schema.optionalKey(K.Digest),
  basePolicyExcerpt: Schema.optionalKey(K.Digest),
  digest: K.Digest,
});
export type Manifest = typeof Manifest.Type;

type Metadata = Omit<Manifest, "digest">;
export type Policies = C.Policy | { base?: C.Policy; head: C.Policy };

export function sealDigest(bytes: string, metadata: Metadata, keys: Iterable<K.Digest>) {
  return K.fingerprint({ bytes, ...metadata, objects: [...keys].sort() });
}

const capture = Effect.fnUntraced(function* (
  selection: C.Inventory,
  objects: Map<K.Digest, K.Json>,
  policy?: Policies,
) {
  if (!policy) return {};
  if ("head" in policy) {
    const policyExcerpt = yield* capturePolicy(policy.head, selection.policy, objects);
    if (!policy.base) return { policyExcerpt };
    const basePolicyExcerpt = yield* capturePolicy(policy.base, selection.basePolicy, objects);
    return { policyExcerpt, basePolicyExcerpt };
  }
  const expected = policy.digest === selection.policy ? selection.policy : selection.basePolicy;
  return { policyExcerpt: yield* capturePolicy(policy, expected, objects) };
});

export const buildManifest = Effect.fn("tenet.evidence.buildManifest")(function* (
  bytes: string,
  metadata: Metadata,
  keys: Iterable<K.Digest>,
  objects: Map<K.Digest, K.Json>,
  policy?: Policies,
) {
  const excerpts = yield* capture(metadata.inventory, objects, policy);
  const data = { ...metadata, ...excerpts };
  const manifest = yield* encode(Manifest, { ...data, digest: sealDigest(bytes, data, keys) });
  const policies = new Map<K.Digest, readonly PolicyClause[]>();
  const { policy: head, basePolicy: base } = metadata.inventory;
  for (const key of [manifest.policyExcerpt, manifest.basePolicyExcerpt]) {
    if (!key) continue;
    const excerpt = yield* decodeExcerpt(objects.get(key), head, key, base);
    policies.set(excerpt.policy, excerpt.clauses);
  }
  return { manifest, policies };
});
