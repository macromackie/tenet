import { Data } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class SnapshotNotFoundError extends Data.TaggedError("SnapshotNotFoundError")<Failure> {}
export class SnapshotGitError extends Data.TaggedError("SnapshotGitError")<Failure> {}
export class SnapshotIoError extends Data.TaggedError("SnapshotIoError")<Failure> {}
export class SnapshotInvalidError extends Data.TaggedError("SnapshotInvalidError")<Failure> {}
export class SnapshotMissingBlobError extends Data.TaggedError(
  "SnapshotMissingBlobError",
)<Failure> {}

export type SnapshotError =
  | SnapshotNotFoundError
  | SnapshotGitError
  | SnapshotIoError
  | SnapshotInvalidError
  | SnapshotMissingBlobError;

export function invalid(cause: Error) {
  return new SnapshotInvalidError({ message: cause.message, cause });
}
