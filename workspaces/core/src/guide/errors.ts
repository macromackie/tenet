import { Data } from "effect";

type Failure = { readonly message: string; readonly cause: unknown };

export class GuideValidationError extends Data.TaggedError("GuideValidationError")<Failure> {}
export class GuideReadError extends Data.TaggedError("GuideReadError")<Failure> {}
export type GuideError = GuideValidationError | GuideReadError;

export function readError(cause: Error) {
  return new GuideReadError({ message: cause.message, cause });
}
