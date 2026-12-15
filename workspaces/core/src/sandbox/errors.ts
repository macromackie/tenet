import { Data, Effect } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class SandboxUnavailableError extends Data.TaggedError("SandboxUnavailableError")<
  Failure & { readonly code?: number }
> {}
export class SandboxMaterializeError extends Data.TaggedError("SandboxMaterializeError")<Failure> {}
export class SandboxExecError extends Data.TaggedError("SandboxExecError")<Failure> {}
export class SandboxTimeoutError extends Data.TaggedError("SandboxTimeoutError")<
  Failure & { readonly stdout: string; readonly stderr: string; readonly truncated: boolean }
> {}
export class SandboxInvalidError extends Data.TaggedError("SandboxInvalidError")<Failure> {}

export type SandboxError =
  | SandboxUnavailableError
  | SandboxMaterializeError
  | SandboxExecError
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
