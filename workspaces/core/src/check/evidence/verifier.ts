import { Schema as S } from "effect";
import { Digest } from "../../snapshot/index.ts";

export const Choice = S.Struct({
  provider: S.NonEmptyString,
  modelId: S.NonEmptyString,
  effort: S.NonEmptyString,
});
export type Choice = typeof Choice.Type;

export const Verifier = S.Struct({
  engine: Digest,
  skills: Digest,
  tools: Digest,
  settings: Digest,
  trust: Digest,
  coordinator: Choice,
  worker: Choice,
});
export type Verifier = typeof Verifier.Type;
