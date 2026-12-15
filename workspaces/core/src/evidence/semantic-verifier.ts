import { Effect, Schema } from "effect";
import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { decodeEvidence, Text } from "./decode.ts";
import { invalid } from "./errors.ts";
import { Model, semanticObservation } from "./semantic.ts";

export const SemanticVerifierConfig = Schema.Struct({
  model: Model,
  challengerModel: Schema.optionalKey(Model),
  effort: Model,
  settingsDigest: K.Digest,
});
export type SemanticVerifierConfig = typeof SemanticVerifierConfig.Type;

const Verifier = Schema.Struct({ promptDigest: K.Digest, verifierConfig: SemanticVerifierConfig });
const ReviewInput = Schema.Struct({
  ...Verifier.fields,
  obligationId: K.Digest,
  cell: C.Cell,
  subject: Text,
  target: Text,
  scope: Text,
  requirement: K.Digest,
  policyDigest: K.Digest,
  mechanicalFingerprints: Schema.Array(K.Digest),
});

function identity({ promptDigest, verifierConfig }: typeof Verifier.Type) {
  return "semantic:" + K.fingerprint({ promptDigest, verifierConfig });
}

export const semanticVerifier = Effect.fn("tenet.evidence.semanticVerifier")(function* (
  promptDigest: unknown,
  verifierConfig: unknown,
) {
  return identity(yield* decodeEvidence(Verifier, { promptDigest, verifierConfig }));
});

function matches(input: typeof ReviewInput.Type, item: C.Obligation, policy: K.Digest) {
  return (
    input.obligationId === item.id &&
    input.cell === item.cell &&
    input.subject === item.subject &&
    input.target === item.target &&
    input.scope === item.scope &&
    input.requirement === item.requirement &&
    input.policyDigest === policy
  );
}

export const checkSemanticProof = Effect.fn("tenet.evidence.checkSemanticProof")(function* (
  key: K.Key,
  verifier: string,
  observation: C.Observation,
  item: C.Obligation,
  policy: K.Digest,
) {
  const { support } = yield* semanticObservation(observation, item);
  if (key.name !== "review.observation" || key.version !== 2)
    return yield* invalid("Wrong semantic query");
  const input = yield* decodeEvidence(ReviewInput, key.input);
  if (!matches(input, item, policy)) return yield* invalid("Wrong semantic query context");
  const config = input.verifierConfig;
  if (support.promptDigest !== input.promptDigest || support.model !== config.model)
    return yield* invalid("Wrong reviewer or prompt");
  if (support.challenge && support.challenge.challengerModel !== config.challengerModel)
    return yield* invalid("Wrong challenger");
  if (verifier !== identity(input)) return yield* invalid("Wrong semantic verifier");
});
