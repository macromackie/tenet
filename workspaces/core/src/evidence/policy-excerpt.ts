import { Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { decodeEvidence, Text } from "./decode.ts";
import { integrity, invalid } from "./errors.ts";

const PolicyClause = Schema.Struct({
  id: Text,
  path: Text,
  scope: Text,
  text: Text,
  parents: Schema.Array(Text),
});
export type PolicyClause = typeof PolicyClause.Type;

function validParents(clauses: readonly PolicyClause[]) {
  const contracts = new Map(clauses.filter((c) => c.scope === "file").map((c) => [c.id, c]));
  const visited = new Set<string>();
  const pending = new Set<string>();
  function visit(id: string): boolean {
    if (visited.has(id)) return true;
    const clause = contracts.get(id);
    if (!clause || pending.has(id)) return false;
    pending.add(id);
    if (!clause.parents.every(visit)) return false;
    pending.delete(id);
    visited.add(id);
    return true;
  }
  return clauses.every((c) => c.parents.every(visit)) || "Invalid policy parent";
}

const PolicyExcerpt = Schema.Struct({
  policy: K.Digest,
  clauses: Schema.Array(PolicyClause).check(
    Schema.makeFilter(
      (clauses) =>
        new Set(clauses.map((c) => JSON.stringify([c.id, c.scope]))).size === clauses.length ||
        "Duplicate policy clause",
    ),
    Schema.makeFilter(validParents),
  ),
});

export const decodeExcerpt = Effect.fnUntraced(function* (
  raw: unknown,
  expected: K.Digest,
  key: K.Digest,
  legacyBase?: K.Digest,
) {
  const excerpt = yield* decodeEvidence(PolicyExcerpt, raw);
  yield* integrity(
    excerpt.policy === expected || excerpt.policy === legacyBase,
    "Unrelated policy excerpt",
  );
  yield* integrity(K.fingerprint(excerpt) === key, "Policy excerpt hash mismatch");
  return excerpt;
});

export const capturePolicy = Effect.fnUntraced(function* (
  raw: C.Policy,
  expected: K.Digest,
  objects: Map<K.Digest, K.Json>,
) {
  const { digest: policy, ...source } = yield* decodeEvidence(C.Policy, raw);
  yield* integrity(K.fingerprint(source) === policy, "Policy content does not match its digest");
  const clauses: PolicyClause[] = [];
  for (const { clauses: entries, path } of source.contracts) {
    for (const { id, text, parents } of entries) {
      clauses.push({ id, text, parents, path, scope: "file" });
    }
  }
  for (const pack of source.packs) {
    for (const { clause, text, scope } of pack.rules) {
      clauses.push({ id: clause, text, scope, path: pack.id, parents: [] });
    }
  }
  const excerpt = { policy, clauses };
  const key = K.fingerprint(excerpt);
  objects.set(key, yield* decodeExcerpt(excerpt, expected, key));
  return key;
});

export const effectiveClauses = Effect.fnUntraced(function* (
  clauses: readonly PolicyClause[],
  items: readonly Pick<C.Obligation, "clause" | "scope">[],
) {
  const selected = new Set<PolicyClause>();
  const parents = new Map(clauses.filter((c) => c.scope === "file").map((c) => [c.id, c]));
  const scopes = new Map<string, Set<string>>();
  for (const item of items) {
    scopes.getOrInsertComputed(item.clause, () => new Set<string>()).add(item.scope);
  }
  for (const clause of clauses) {
    const applicable = scopes.get(clause.id);
    if (applicable && (applicable.has(clause.scope) || applicable.has("discovery")))
      selected.add(clause);
  }
  for (const clause of selected) {
    for (const id of clause.parents) {
      const parent = parents.get(id);
      if (!parent) return yield* invalid("Missing policy parent");
      selected.add(parent);
    }
  }
  return [...selected];
});
