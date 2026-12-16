import { Data, Effect } from "effect";
import { CheckError } from "../check/index.ts";
class StorageError extends Data.TaggedError("StorageError")<{
  readonly code: string;
  readonly message: string;
}> {}
function storageError(cause: unknown) {
  if (cause instanceof StorageError) return cause;
  return new StorageError({
    code: "storage",
    message: cause instanceof Error ? cause.message : "Storage operation failed",
  });
}
function checkError(e: StorageError) {
  return new CheckError({ code: e.code, message: e.message });
}
export function io<A>(operation: () => A) {
  return Effect.try({ try: operation, catch: storageError }).pipe(
    Effect.mapError(checkError),
    Effect.withSpan("tenet.storage.io"),
  );
}
