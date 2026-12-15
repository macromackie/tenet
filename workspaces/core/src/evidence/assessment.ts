import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { DependencySets } from "./dependencies.ts";
import { checkExclusion } from "./coverage.ts";
import { decodeEvidence, encode } from "./decode.ts";
import { type EvidenceError, EvidenceSealError, integrity, invalid } from "./errors.ts";
import { ObligationAssessment, StoredProof } from "./proof.ts";
import type { Row } from "./report.ts";
import { checkSemanticProof } from "./semantic-verifier.ts";

const Assessments = Schema.Array(ObligationAssessment);
export const validateAssessments = Effect.fnUntraced(function* (
  inv: C.Inventory,
  results: readonly ObligationAssessment[],
) {
  const decoded = yield* decodeEvidence(Assessments, results);
  const items = new Map(inv.items.map((item) => [item.id, item]));
  // Decoding copies the obligation. Only the original reference proves revalidation against this inventory.
  const checked: ObligationAssessment[] = [];
  for (const [index, result] of decoded.entries()) {
    if (!("proof" in result)) {
      checked.push(result);
      continue;
    }
    const original = results[index];
    const obligation = items.get(result.id);
    if (
      !obligation ||
      !original ||
      !("proof" in original) ||
      original.proof.obligation !== obligation
    )
      return yield* new EvidenceSealError({ message: "Proof from another inventory" });
    checked.push({ ...result, proof: { ...result.proof, obligation } });
  }
  return checked;
});

function matchesVerifier({ binding, clause }: C.Obligation, verifier: string) {
  switch (binding.kind) {
    case "embedded":
      return verifier === "embedded:" + binding.rule;
    case "native":
      return verifier === "native:" + binding.tool;
    case "declared":
      return verifier === "declared:" + clause;
    case "semantic":
      return verifier.startsWith("semantic:") && K.isDigest(verifier.slice(9));
  }
}

function matchesFields(value: K.Json, fields: Record<string, string>) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return true;
  return Object.entries(value).every(
    ([key, actual]) => !Object.hasOwn(fields, key) || actual === fields[key],
  );
}

function supported(value: K.Json, item: C.Obligation, snapshot: K.Digest) {
  if (value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value !== "object") return true;
  const { subject, target, requirement } = item;
  return (
    Object.keys(value).length > 0 &&
    matchesFields(value, { subject, file: target, target, requirement, snapshot })
  );
}

export function assessmentContext(inv: C.Inventory, item: C.Obligation) {
  return {
    snapshot: item.cell.endsWith("/base") ? inv.baseSnapshot : inv.snapshot,
    policy: item.cell.startsWith("base/") ? inv.basePolicy : inv.policy,
  };
}

export const checkProof = Effect.fnUntraced(function* (
  proof: StoredProof,
  inv: C.Inventory,
  item: C.Obligation,
  outcome: "holds" | "violated",
) {
  const { value, root } = proof.trace;
  const { snapshot, policy } = assessmentContext(inv, item);
  yield* integrity(proof.snapshot === snapshot && proof.policy === policy, "Wrong proof context");
  yield* integrity(isDeepStrictEqual(proof.obligation, item), "Proof does not match obligation");
  yield* integrity(matchesVerifier(item, proof.verifier), "Verifier does not match binding");
  yield* integrity(value.id === item.id, "Observation does not match obligation");
  yield* integrity(root.hash === K.fingerprint(value), "Observation hash mismatch");
  const { id, requirement } = item;
  yield* integrity(
    matchesFields(root.key.input, { id, requirement, policy, snapshot }),
    "Wrong query context",
  );
  if (item.binding.kind === "semantic")
    yield* checkSemanticProof(root.key, proof.verifier, value, item, policy);
  else if (!supported(value.support, item, snapshot))
    return yield* invalid("Missing or mismatched evidence support");
  if (outcome === "holds") {
    if (value.gap !== null || value.failures.length) return yield* invalid("Unsupported clearance");
  } else if (!value.failures.length) return yield* invalid("Violation lacks a defect");
});

export const assess = Effect.fnUntraced(function* (
  inv: C.Inventory,
  item: C.Obligation,
  result: ObligationAssessment | undefined,
  proofs: Map<K.Digest, StoredProof>,
  objects: Map<K.Digest, K.Json>,
  sets = new DependencySets(objects),
): Effect.fn.Return<Row, EvidenceError> {
  const { id, clause, subject, scope } = item;
  const identity = { id, clause, subject, scope, side: C.comparisonSide(item) };
  if (!result) {
    return {
      ...identity,
      outcome: "unverified",
      reason: "Assessment missing from verifier output",
      reused: false,
      evidence: [],
    };
  }
  yield* checkExclusion(inv.mode, item, result.outcome);
  if (!("proof" in result)) {
    return {
      ...identity,
      outcome: result.outcome,
      reason: result.reason,
      reused: false,
      evidence: [],
    };
  }
  const { trace } = result.proof;
  const deps = yield* sets.store(trace, item);
  const proof = yield* encode(StoredProof, {
    ...assessmentContext(inv, item),
    ...result.proof,
    trace: { ...trace, deps },
  });
  yield* checkProof(proof, inv, item, result.outcome);
  const key = K.fingerprint(proof);
  proofs.set(key, proof);
  objects.set(key, proof);
  const row: Row = { ...identity, outcome: result.outcome, reused: trace.reused, evidence: [key] };
  return trace.value.gap === null ? row : { ...row, reason: trace.value.gap };
});
