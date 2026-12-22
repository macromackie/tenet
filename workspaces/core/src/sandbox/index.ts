import { Context, type Effect, Layer, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import type { SandboxError } from "./errors.ts";
import type { Command } from "./model.ts";
import { runner, type Prepared, type Projection } from "./runner.ts";

export {
  type SandboxError,
  SandboxUnavailableError,
  SandboxExecError,
  SandboxDeadlineError,
  SandboxTimeoutError,
  SandboxInvalidError,
  MissingToolError,
  MissingRuntimeError,
  AmbiguousToolError,
  ChangedIdentityError,
  LaunchFailedError,
} from "./errors.ts";
export { ProbeDeadline, withinDeadline, remainingFor } from "./process.ts";
export { batchInstallations, inventoryBatch } from "./mounts.ts";
export { Capture, defaults, Command, Identity, Limits, Result } from "./model.ts";

export { validateManifest } from "./manifest.ts";
export type { Prepared } from "./runner.ts";

export class SandboxService extends Context.Service<
  SandboxService,
  {
    prewarm?(view: Snapshot, command: Command): Effect.Effect<void, SandboxError>;
    readonly prepare: (
      view: Snapshot,
      command: Command,
      projection?: Projection,
    ) => Effect.Effect<Prepared, SandboxError, Scope.Scope>;
  }
>()("tenet/sandbox/Sandbox") {}

export const SandboxLive = Layer.effect(SandboxService, runner);
