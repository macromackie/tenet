import { Schema as S } from "effect";
import { Change, Digest, Path, fingerprint } from "../../snapshot/index.ts";
import { Side } from "../../contracts/index.ts";
import { SearchSpec } from "./search.ts";

const identity = {
  run: S.NonEmptyString,
  plan: Digest,
  conversation: S.Natural,
  task: S.Natural,
  call: S.NonEmptyString,
  owner: S.Natural,
  assignment: S.NullOr(S.NonEmptyString),
};
const ResultManifest = S.Struct({
  format: S.Literal("tenet.result/1"),
  size: S.Natural,
  chunks: S.Array(Digest),
});
const consultation = S.Struct({
  ...identity,
  id: Digest,
  nestedTask: S.NullOr(S.Natural),
  innerCall: S.NullOr(S.NonEmptyString),
  claims: S.Array(S.Struct({ claim: Digest, attempt: S.Natural })),
  kind: S.Literals([
    "file",
    "policy",
    "graph",
    "diff",
    "search",
    "subjects",
    "probe",
    "delegate",
    "history",
  ]),
  side: Side,
  cursor: S.optionalKey(S.Natural),
  request: Digest,
  source: Digest,
  domain: Digest,
  artifact: Digest,
  outcome: S.Literals(["complete", "empty", "gap"]),
  path: S.optionalKey(Path),
  diff: S.optionalKey(
    S.Struct({ from: S.Literals(["base", "previous"]), change: Change, hunks: Digest }),
  ),
  search: S.optionalKey(SearchSpec),
  receipt: S.optionalKey(Digest),
  receipts: S.optionalKey(S.Array(Digest)),
  history: S.optionalKey(S.Struct({ run: S.NonEmptyString, manifest: Digest })),
});
export const Consultation = Object.assign(consultation, { ResultManifest });
export type Consultation = typeof Consultation.Type;
export function consultationId(value: Omit<Consultation, "id">) {
  return fingerprint(["consultation/1", value]);
}
export const Delivery = S.Struct({
  ...identity,
  consultations: S.Array(Digest),
  request: Digest,
  text: Digest,
  refs: S.Array(S.NonEmptyString),
  producer: S.NonEmptyString,
  handle: S.NullOr(S.NonEmptyString),
  cursor: S.NullOr(S.NonEmptyString),
});
export type Delivery = typeof Delivery.Type;
