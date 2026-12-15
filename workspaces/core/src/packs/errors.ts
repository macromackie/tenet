import { Data, Effect, Schema } from "effect";
import type { Analyzers } from "../contracts/index.ts";

type Failure = { readonly message: string; readonly cause?: unknown };
export class PackValidationError extends Data.TaggedError("PackValidationError")<Failure> {}
export class PackReadError extends Data.TaggedError("PackReadError")<Failure> {}
export class PackSyncError extends Data.TaggedError("PackSyncError")<Failure> {}
export type PacksError = PackValidationError | PackReadError | PackSyncError;
export type ReadError = Effect.Error<ReturnType<Analyzers["inspect"]>>;

export function packError(cause: ReadError | PacksError): PacksError {
  if (
    cause instanceof PackValidationError ||
    cause instanceof PackReadError ||
    cause instanceof PackSyncError
  )
    return cause;
  return new PackReadError({ message: cause.message, cause });
}

export function validationError(cause: Schema.SchemaError) {
  return new PackValidationError({ message: cause.message, cause });
}

export function validate<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError(validationError),
  );
}
