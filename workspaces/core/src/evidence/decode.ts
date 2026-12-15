import { Effect, Schema } from "effect";
import { EvidenceDecodeError, EvidenceSealError } from "./errors.ts";

export const Text = Schema.String.check(Schema.makeFilter((s) => s.trim().length > 0));
export const Token = Text.check(Schema.isPattern(/^[^/\s]+$/u));
export const Position = Schema.Int.check(Schema.isGreaterThan(0));

export function decodeEvidence<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError((cause) => new EvidenceDecodeError({ message: cause.message, cause })),
  );
}

export function encode<A, I>(schema: Schema.Codec<A, I>, value: A) {
  return Schema.encodeEffect(schema, { onExcessProperty: "error" })(value).pipe(
    Effect.mapError((cause) => new EvidenceSealError({ message: cause.message, cause })),
  );
}
