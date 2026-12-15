import { Schema } from "effect";
import { Obligation, PolicyChange } from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { decodeEvidence, Text } from "./decode.ts";
import { Defect } from "./report.ts";

export function decodeDefect(raw: unknown) {
  return decodeEvidence(Defect, raw);
}

export const Observation = Schema.Struct({
  id: K.Digest,
  support: K.Json,
  failures: Schema.Array(Defect),
  gap: Schema.NullOr(Text),
});
export type Observation = typeof Observation.Type;

const Dependency = K.Dependency.check(Schema.makeFilter((dep) => dep.key.name.trim().length > 0));
export const Dependencies = Schema.Array(Dependency);
const trace = { value: Observation, root: Dependency, reused: Schema.Boolean };
const proof = { obligation: Obligation, verifier: Text };

export const Proof = Schema.Struct({
  ...proof,
  trace: Schema.Struct({ ...trace, deps: Dependencies }),
});
export type Proof = typeof Proof.Type;

export const StoredProof = Schema.Struct({
  ...proof,
  snapshot: K.Digest,
  policy: K.Digest,
  trace: Schema.Struct({ ...trace, deps: K.Digest }),
});
export type StoredProof = typeof StoredProof.Type;

export const ObligationAssessment = Schema.Union([
  Schema.Struct({ id: K.Digest, outcome: Schema.Literals(["holds", "violated"]), proof: Proof }),
  Schema.Struct({
    id: K.Digest,
    outcome: Schema.Literals(["unverified", "excluded"]),
    reason: Text,
    support: Schema.optionalKey(K.Json),
  }),
]);
export type ObligationAssessment = typeof ObligationAssessment.Type;

export function assessmentProgress(result: ObligationAssessment) {
  const failures = "proof" in result ? result.proof.trace.value.failures : [];
  return { id: result.id, outcome: result.outcome, failures };
}
export type Progress = ReturnType<typeof assessmentProgress>;

export const AuthorityEvidence = Schema.Struct({
  subject: Text,
  change: PolicyChange,
  comparisons: Schema.Array(Schema.Struct({ id: K.Digest, evidence: K.Digest })),
}).check(Schema.makeFilter(({ subject, change }) => subject === change.clause));
export type AuthorityEvidence = typeof AuthorityEvidence.Type;
