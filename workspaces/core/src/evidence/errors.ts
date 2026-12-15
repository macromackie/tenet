import { Data, Effect } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class EvidenceDecodeError extends Data.TaggedError("EvidenceDecodeError")<Failure> {}
export class EvidenceIntegrityError extends Data.TaggedError("EvidenceIntegrityError")<Failure> {}
export class EvidenceSealError extends Data.TaggedError("EvidenceSealError")<Failure> {}
export class EvidenceInvalidError extends Data.TaggedError("EvidenceInvalidError")<Failure> {}

export type EvidenceError =
  | EvidenceDecodeError
  | EvidenceIntegrityError
  | EvidenceSealError
  | EvidenceInvalidError;

export function invalid(message: string) {
  return new EvidenceInvalidError({ message });
}

export function integrity(condition: boolean, message: string) {
  return condition ? Effect.void : Effect.fail(new EvidenceIntegrityError({ message }));
}
