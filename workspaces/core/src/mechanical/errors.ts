import { Data, Effect, Schema } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class MechanicalInvalidError extends Data.TaggedError("MechanicalInvalidError")<Failure> {}
export class MechanicalCheckError extends Data.TaggedError("MechanicalCheckError")<Failure> {}
export type MechanicalError = MechanicalInvalidError | MechanicalCheckError;

export function invalid(message: string, cause?: unknown) {
  return new MechanicalInvalidError({ message, cause });
}

export function checkError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : String(cause);
  return new MechanicalCheckError({ message, cause });
}

export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError((cause) => invalid(cause.message, cause)),
  );
}
