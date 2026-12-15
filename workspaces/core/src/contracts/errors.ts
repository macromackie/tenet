import { Data } from "effect";
import type { GraphError } from "../graph/index.ts";
import type { KernelError } from "../kernel/index.ts";
import type { SnapshotError } from "../snapshot/index.ts";

type Failure = {
  readonly message: string;
  readonly cause?: unknown;
  readonly path?: string;
  readonly side?: "base" | "head";
  readonly revision?: string;
};

export class ContractConfigError extends Data.TaggedError("ContractConfigError")<Failure> {}
export class ContractParseError extends Data.TaggedError("ContractParseError")<Failure> {}
export class ContractValidationError extends Data.TaggedError("ContractValidationError")<Failure> {}
export class ContractProjectionError extends Data.TaggedError("ContractProjectionError")<Failure> {}
export class ContractDecisionError extends Data.TaggedError("ContractDecisionError")<Failure> {}
export class ContractSnapshotError extends Data.TaggedError("ContractSnapshotError")<Failure> {}
export class ContractGraphError extends Data.TaggedError("ContractGraphError")<Failure> {}

export type ContractsError =
  | ContractConfigError
  | ContractParseError
  | ContractValidationError
  | ContractProjectionError
  | ContractDecisionError
  | ContractSnapshotError
  | ContractGraphError;

export type ReadError = ContractsError | KernelError | SnapshotError | GraphError;

export function contractsError(cause: ReadError): ContractsError {
  const message = cause.message;
  if (cause._tag === "QueryInvalidError") return invalid(message, cause);
  switch (cause._tag) {
    case "ContractConfigError":
    case "ContractParseError":
    case "ContractValidationError":
    case "ContractProjectionError":
    case "ContractDecisionError":
    case "ContractSnapshotError":
    case "ContractGraphError":
      return cause;
    default:
      return cause._tag.startsWith("Snapshot")
        ? new ContractSnapshotError({ message, cause })
        : new ContractGraphError({ message, cause });
  }
}

export function invalid(message: string, cause?: unknown) {
  return new ContractValidationError({ message, cause });
}
