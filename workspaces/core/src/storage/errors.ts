import { Data, Effect, Schema } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };
export class StorageIoError extends Data.TaggedError("StorageIoError")<Failure> {}
export class StorageSqliteError extends Data.TaggedError("StorageSqliteError")<Failure> {}
export class StorageCorruptError extends Data.TaggedError("StorageCorruptError")<Failure> {}
export class StorageNotFoundError extends Data.TaggedError("StorageNotFoundError")<Failure> {}
export class StorageInvalidError extends Data.TaggedError("StorageInvalidError")<Failure> {}

export type StorageError =
  | StorageIoError
  | StorageSqliteError
  | StorageCorruptError
  | StorageNotFoundError
  | StorageInvalidError;

export const invalid = (message: string) => new StorageInvalidError({ message });
export const corrupt = (message: string, cause?: unknown) =>
  new StorageCorruptError({ message, cause });

export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError((cause) => corrupt(cause.message, cause)),
  );
}

export function encode<A>(schema: Schema.Codec<A, string>, value: A) {
  return Schema.encodeEffect(schema, { onExcessProperty: "error" })(value).pipe(
    Effect.mapError((cause) => new StorageInvalidError({ message: cause.message, cause })),
  );
}

export function io<A>(operation: () => A) {
  return Effect.try({
    try: operation,
    catch: (cause) => {
      const message = String(cause);
      if (cause instanceof Error && "code" in cause && cause.code === "ENOENT")
        return new StorageNotFoundError({ message, cause });
      return new StorageIoError({ message, cause });
    },
  });
}

export function sql<A>(operation: () => A) {
  return Effect.try({
    try: operation,
    catch: (cause) => new StorageSqliteError({ message: String(cause), cause }),
  }).pipe(Effect.withSpan("tenet.storage.sql"));
}
