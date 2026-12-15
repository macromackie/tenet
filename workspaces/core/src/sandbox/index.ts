import { Context, Effect, Layer, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { isolated } from "./env.ts";
import {
  invalid,
  SandboxMaterializeError,
  SandboxUnavailableError,
  unavailable,
  type SandboxError,
} from "./errors.ts";
import { identity } from "./identity.ts";
import { checkAccounting, monitor } from "./limits.ts";
import { dependencies, materialize, validateScope } from "./materialize.ts";
import type { Command, Identity, Result } from "./model.ts";
import { runProcess } from "./process.ts";
import { resolveTool, type Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

export {
  type SandboxError,
  SandboxUnavailableError,
  SandboxMaterializeError,
  SandboxExecError,
  SandboxTimeoutError,
  SandboxInvalidError,
} from "./errors.ts";
export { Command, Identity, Limits, Result } from "./model.ts";

export type Prepared = {
  readonly identity: Identity;
  run(): Effect.Effect<Result, SandboxError>;
};

function withViewScope<A, E extends SandboxError>(work: Effect.Effect<A, E, Scope.Scope>) {
  return Effect.scoped(work).pipe(
    Effect.catchDefect((cause) =>
      cause instanceof SandboxMaterializeError ? Effect.fail(cause) : Effect.die(cause),
    ),
  );
}

const probe = Effect.fn("tenet.sandbox.probe")(
  function* (view: Snapshot, tool: Tool, cmd: Command) {
    const dirs = yield* materialize(view, { ...cmd, files: [] });
    const key = yield* identity(tool, cmd);
    const argv = [
      "/bin/sh",
      "-c",
      'test -x "$1" && test -r "$2"',
      "probe",
      tool.argv[0],
      tool.entry,
    ];
    const invocation = yield* isolated(dirs, tool, argv, cmd.limits.scratch);
    const result = yield* runProcess(invocation, { ms: 3000, bytes: 4096 }).pipe(
      Effect.mapError(unavailable),
    );
    if (result.code !== 0) {
      return yield* new SandboxUnavailableError({
        message: `Isolation unavailable: ${result.stderr.trim() || "probe failed"}`,
        code: result.code,
      });
    }
    yield* checkAccounting(dirs.root).pipe(Effect.mapError(unavailable));
    return { identity: key, code: result.code };
  },
  withViewScope,
  observe("probe"),
);

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (view: Snapshot, cmd: Command, key: Identity) {
    const verified = yield* dependencies(view, cmd);
    const tool = yield* resolveTool(verified);
    if ((yield* identity(tool, verified)) !== key) return yield* invalid("Tool identity changed");
    const dirs = yield* materialize(view, verified);
    const invocation = yield* isolated(dirs, tool, tool.argv, cmd.limits.scratch);
    const watch = yield* monitor(dirs.root, cmd.limits);
    return yield* runProcess(invocation, cmd.limits, watch);
  },
  withViewScope,
  observe("execute"),
);

export const prepare = Effect.fn("tenet.sandbox.prepare")(function* (
  view: Snapshot,
  cmd: Command,
): Effect.fn.Return<Prepared, SandboxError> {
  const command = yield* validateScope(view, cmd);
  const verified = yield* dependencies(view, command);
  const tool = yield* resolveTool(verified);
  const { identity: key } = yield* probe(view, tool, verified);
  return { identity: key, run: () => execute(view, command, key) };
});

export class SandboxService extends Context.Service<
  SandboxService,
  { readonly prepare: typeof prepare }
>()("tenet/sandbox/Sandbox") {}
export const SandboxLive = Layer.succeed(SandboxService, { prepare });
