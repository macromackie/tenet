import { Data, Effect, Schema } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };
export class ReviewBudgetError extends Data.TaggedError("ReviewBudgetError")<Failure> {}
export class ReviewSessionError extends Data.TaggedError("ReviewSessionError")<Failure> {}
export class ReviewCitationError extends Data.TaggedError("ReviewCitationError")<Failure> {}
export class ReviewModelError extends Data.TaggedError("ReviewModelError")<Failure> {}
export class ReviewToolError extends Data.TaggedError("ReviewToolError")<Failure> {}
export class ReviewInvalidError extends Data.TaggedError("ReviewInvalidError")<Failure> {}

export type ReviewError =
  | ReviewBudgetError
  | ReviewSessionError
  | ReviewCitationError
  | ReviewModelError
  | ReviewToolError
  | ReviewInvalidError;

export function invalid(message: string) {
  return new ReviewInvalidError({ message });
}

export function reviewError(cause: unknown): ReviewError {
  if (
    cause instanceof ReviewBudgetError ||
    cause instanceof ReviewSessionError ||
    cause instanceof ReviewCitationError ||
    cause instanceof ReviewModelError ||
    cause instanceof ReviewToolError ||
    cause instanceof ReviewInvalidError
  )
    return cause;
  return new ReviewInvalidError({ message: String(cause), cause });
}

export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError((cause) => new ReviewToolError({ message: cause.message, cause })),
  );
}

export function durable<A>(action: () => Promise<A>) {
  return Effect.tryPromise({
    try: action,
    catch: (cause) => new ReviewSessionError({ message: String(cause), cause }),
  });
}

export function modelError(cause: unknown) {
  return new ReviewModelError({ message: String(cause), cause });
}
