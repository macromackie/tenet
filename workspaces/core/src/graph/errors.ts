import { Data } from "effect";
import type { KernelError } from "../kernel/index.ts";
import type { SnapshotError } from "../snapshot/index.ts";

type Failure = { readonly message: string; readonly cause?: unknown };

export class GraphDecodeError extends Data.TaggedError("GraphDecodeError")<Failure> {}
export class GraphParseError extends Data.TaggedError("GraphParseError")<Failure> {}
export class GraphSnapshotError extends Data.TaggedError("GraphSnapshotError")<Failure> {}
export class GraphInvalidError extends Data.TaggedError("GraphInvalidError")<Failure> {}

export type GraphError =
  | GraphDecodeError
  | GraphParseError
  | GraphSnapshotError
  | GraphInvalidError;
export type ReadError = GraphError | KernelError | SnapshotError;

export function graphError(cause: ReadError): GraphError {
  const message = cause.message;
  switch (cause._tag) {
    case "GraphDecodeError":
    case "GraphParseError":
    case "GraphSnapshotError":
    case "GraphInvalidError":
      return cause;
    case "QueryInvalidError":
      return new GraphDecodeError({ message, cause });
    default:
      return cause._tag.startsWith("Snapshot")
        ? new GraphSnapshotError({ message, cause })
        : new GraphInvalidError({ message, cause });
  }
}
