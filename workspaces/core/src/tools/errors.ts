import { Data, Effect, Schema } from "effect";
import type { ContractsError } from "../contracts/index.ts";
import type { SnapshotError } from "../snapshot/index.ts";
import type { GraphError } from "../graph/index.ts";
import type { SandboxError } from "../sandbox/index.ts";

type Failure = { readonly message: string; readonly cause?: unknown };
export class ToolValidationError extends Data.TaggedError("ToolValidationError")<Failure> {}
export class ToolReadError extends Data.TaggedError("ToolReadError")<Failure> {}
export class ToolSyncError extends Data.TaggedError("ToolSyncError")<Failure> {}
export type ToolsError = ToolValidationError | ToolReadError | ToolSyncError;
export type ReadError = ContractsError | GraphError | SnapshotError | ToolsError;

export function toolsError(cause: ReadError | SandboxError): ToolsError {
  if (
    cause instanceof ToolValidationError ||
    cause instanceof ToolReadError ||
    cause instanceof ToolSyncError
  )
    return cause;
  return new ToolReadError({ message: cause.message, cause });
}

export function validationError(cause: Schema.SchemaError) {
  return new ToolValidationError({ message: cause.message, cause });
}

export function validate<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError(validationError),
  );
}

export function invalid(message: string) {
  return new ToolValidationError({ message });
}
