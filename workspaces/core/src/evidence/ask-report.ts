import { Effect, Schema } from "effect";
import type * as K from "../kernel/index.ts";
import { decodeEvidence, encode, Text } from "./decode.ts";
import { invalid } from "./errors.ts";
import type { End } from "./manifest.ts";
import type { PolicyClause } from "./policy-excerpt.ts";
import type { StoredProof } from "./proof.ts";
import type { Coverage, Finding, Row } from "./report.ts";

const AskOriginal = Schema.Struct({
  run: Text,
  snapshot: Text,
  finding: Text,
  clause: Text,
  evidence: Schema.NonEmptyArray(Text).check(Schema.isUnique()),
});
type AskOriginal = typeof AskOriginal.Type;

export const AskReport = Schema.Struct({
  schema: Schema.Literal("tenet.ask/1"),
  original: AskOriginal,
  question: Text,
  answer: Text,
  recommendations: Schema.optionalKey(Schema.Array(Text)),
  decisions: Schema.optionalKey(Schema.Array(Text)),
  new_checks: Schema.Array(Schema.Never).check(Schema.isMaxLength(0)),
});
export type AskReport = typeof AskReport.Type;

export const AskTarget = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("finding"), run: Text, finding: Text }),
  Schema.Struct({ kind: Schema.Literal("run"), run: Text }),
  Schema.Struct({ kind: Schema.Literal("clause"), contract: Text, clause: Schema.NullOr(Text) }),
]);
export type AskTarget = typeof AskTarget.Type;

export type ResolvedAskContext = {
  target: AskTarget;
  run: string;
  runSnapshot: K.Digest;
  snapshot: K.Digest;
  baseSnapshot: K.Digest | null;
  end: End;
  complete: boolean;
  finding: Finding | null;
  row: Row | null;
  findings: readonly Finding[];
  obligations: readonly Row[];
  coverage: Coverage;
  proofs: readonly StoredProof[];
  policy: readonly (PolicyClause & { side?: "base" | "head" })[];
  emptyReason: string | null;
};

const originals = new WeakMap<ResolvedAskContext, AskOriginal>();

export const bindOriginal = Effect.fnUntraced(function* (
  context: ResolvedAskContext,
  finding: Finding,
) {
  if (context.row?.outcome !== "violated") return yield* invalid("Missing violated obligation");
  originals.set(context, {
    run: context.run,
    snapshot: context.snapshot,
    finding: finding.id,
    clause: finding.clause,
    evidence: [...finding.evidence],
  });
});

export function validateAskReport(raw: unknown) {
  return decodeEvidence(AskReport, raw);
}

export const buildAskReport = Effect.fn("tenet.evidence.buildAskReport")(function* (input: {
  context: ResolvedAskContext;
  question: string;
  answer: string;
  recommendations?: readonly string[];
  decisions?: readonly string[];
}) {
  const { context, ...answer } = input;
  const original = originals.get(context);
  if (!original || context.finding?.id !== original.finding)
    return yield* invalid("A JSON answer requires a verified finding");
  return yield* encode(AskReport, { ...answer, schema: "tenet.ask/1", original, new_checks: [] });
});
