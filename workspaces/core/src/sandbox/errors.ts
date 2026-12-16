import type { Capture, Timeout } from "./model.ts";
import { Data, Effect } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class SandboxUnavailableError extends Data.TaggedError("SandboxUnavailableError")<
  Failure & { readonly code?: number }
> {}
export class SandboxMaterializeError extends Data.TaggedError("SandboxMaterializeError")<Failure> {}
export class SandboxExecError extends Data.TaggedError("SandboxExecError")<
  Failure & { readonly code?: "ENOENT" }
> {}
export class SandboxDeadlineError extends Data.TaggedError("SandboxDeadlineError")<{
  readonly timeout?: Timeout;
  readonly output?: { stdout: Capture; stderr: Capture };
}> {
  override get message() {
    return "Probe deadline expired";
  }
}
export class SandboxTimeoutError extends Data.TaggedError("SandboxTimeoutError")<
  Failure & {
    readonly timeout?: Timeout;
    readonly stdout: Capture;
    readonly stderr: Capture;
    readonly commandOutput?: boolean;
  }
> {}
export class SandboxInvalidError extends Data.TaggedError("SandboxInvalidError")<Failure> {}

export type SandboxError =
  | MissingToolError
  | MissingRuntimeError
  | AmbiguousToolError
  | ChangedIdentityError
  | LaunchFailedError
  | SandboxUnavailableError
  | SandboxMaterializeError
  | SandboxExecError
  | SandboxDeadlineError
  | SandboxTimeoutError
  | SandboxInvalidError;

export function invalid(cause: unknown) {
  return new SandboxInvalidError({ message: String(cause), cause });
}

export function unavailable(cause: unknown) {
  return new SandboxUnavailableError({ message: `Isolation unavailable: ${String(cause)}`, cause });
}

export function execError(cause: unknown) {
  return new SandboxExecError({ message: String(cause), cause });
}

export function materializeError(cause: unknown) {
  return new SandboxMaterializeError({ message: String(cause), cause });
}

export function io<A>(operation: () => Promise<A>) {
  return Effect.uninterruptible(Effect.tryPromise({ try: operation, catch: materializeError }));
}

export class MissingToolError extends Data.TaggedError("MissingToolError")<Failure> {}
export class MissingRuntimeError extends Data.TaggedError("MissingRuntimeError")<Failure> {}
export class AmbiguousToolError extends Data.TaggedError("AmbiguousToolError")<Failure> {}
export class ChangedIdentityError extends Data.TaggedError("ChangedIdentityError")<
  Failure & { readonly path: string }
> {}
export class LaunchFailedError extends Data.TaggedError("LaunchFailedError")<
  Failure & { readonly code: number | null; readonly stderr: string }
> {}

export function missing(name: string) {
  return new MissingToolError({ message: "Missing tool: " + name });
}

export function changed(path: string) {
  return new ChangedIdentityError({ path, message: "Prepared input changed: " + path });
}
