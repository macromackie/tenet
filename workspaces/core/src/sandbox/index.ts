import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Context, Effect, Layer, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { stageCargo } from "./cargo.ts";
import { isolated, privateBin } from "./env.ts";
import { io, SandboxMaterializeError, type SandboxError } from "./errors.ts";
import { invocation } from "./identity.ts";
import { install } from "./installation.ts";
import { manifestIndex, validateScope } from "./manifest.ts";
import { monitor } from "./limits.ts";
import { temporary } from "./links.ts";
import { populate } from "./materialize.ts";
import type { Command, Identity, Result } from "./model.ts";
import { probe } from "./preflight.ts";
import { remainingProbeTime, runProcess } from "./process.ts";
import { caches, toolchain, type Cache, type Toolchain } from "./toolchain.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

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
export { ProbeDeadline, remainingProbeTime } from "./process.ts";
export { batchInstallations } from "./mounts.ts";
export { Capture, defaults, Command, Identity, Limits, Result } from "./model.ts";

export type Prepared = {
  readonly identity: Identity;
  readonly details: { workspace_root: string; executable: string; linker?: string };
  validate(): Effect.Effect<void, SandboxError>;
  run(): Effect.Effect<Result, SandboxError>;
};

function withViewScope<A, E extends SandboxError>(work: Effect.Effect<A, E, Scope.Scope>) {
  return Effect.scoped(work).pipe(
    Effect.catchDefect((cause) =>
      cause instanceof SandboxMaterializeError ? Effect.fail(cause) : Effect.die(cause),
    ),
  );
}

const stage = Effect.fn("tenet.sandbox.materialize")(function* (
  view: Snapshot,
  cmd: Command,
  chain: Toolchain,
) {
  yield* Effect.annotateCurrentSpan("stage", true);
  const tree = join(yield* temporary(), "repo");
  yield* io(() => mkdir(tree));
  yield* remainingProbeTime;
  yield* populate(view, cmd, tree);
  const directories = yield* install(tree, chain.images);
  return { tree, directories };
}, observe("materialize"));

type Staged = Effect.Success<ReturnType<typeof stage>>;

function mounted({ tool }: Toolchain, { tree, directories: installations }: Staged): Tool {
  const directories = [...tool.directories, tree, ...installations];

  if (!tool.local) return { ...tool, directories };
  const entry = join(tree, tool.local);
  const argv: [string, ...string[]] = [...tool.argv];
  argv[argv.length - 1] = entry;
  return { ...tool, entry, argv, directories };
}

const workspace = Effect.fnUntraced(function* (cmd: Command, chain: Toolchain, staged: Staged) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  yield* io(() => mkdir(scratch));
  const tool = mounted(chain, staged);
  yield* privateBin(root, tool);
  const cwd = join(staged.tree, cmd.cwd);
  yield* io(() => mkdir(cwd, { recursive: true }));
  return { dirs: { root, scratch, cwd }, tool };
});

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (cmd: Command, chain: Toolchain, staged: Staged) {
    yield* chain.validateBindings();
    const { dirs, tool } = yield* workspace(cmd, chain, staged);
    yield* stageCargo(join(dirs.scratch, "cargo"), chain.cargo);
    const argv = [...tool.argv, ...cmd.argv.slice(1)];
    const command = yield* isolated(dirs, tool, argv, cmd.limits.scratch);
    const watch = yield* monitor(dirs.root, cmd.limits);
    const result = yield* Effect.exit(runProcess(command, cmd.limits, watch));
    yield* chain.validate();
    return yield* result;
  },
  withViewScope,
  observe("execute"),
);

const preflight = Effect.fnUntraced(function* (cmd: Command, chain: Toolchain, staged: Staged) {
  const { dirs, tool } = yield* workspace(cmd, chain, staged);
  yield* probe(dirs, tool, cmd);
}, withViewScope);

const acquire = Effect.fn("tenet.sandbox.prepare")(function* (
  view: Snapshot,
  raw: Command,
  cache: Cache,
): Effect.fn.Return<Prepared, SandboxError, Scope.Scope> {
  const cmd = yield* validateScope(view, raw);
  const chain = yield* toolchain(view, cmd, cache);
  const { digest } = yield* manifestIndex(view, cmd.files);
  const identity = yield* invocation(chain.identity, cmd, digest);
  const run = Effect.fnUntraced(function* () {
    yield* remainingProbeTime;
    yield* chain.validate();
    yield* remainingProbeTime;
    const staged = yield* stage(view, cmd, chain);
    yield* chain.validateBindings();
    yield* cache.probes(chain.identity, preflight(cmd, chain, staged));
    return yield* execute(cmd, chain, staged);
  }, withViewScope);
  return { identity, details: chain.details, validate: chain.validate, run };
});

export class SandboxService extends Context.Service<
  SandboxService,
  {
    readonly prepare: (
      view: Snapshot,
      command: Command,
    ) => Effect.Effect<Prepared, SandboxError, Scope.Scope>;
  }
>()("tenet/sandbox/Sandbox") {}

export const SandboxLive = Layer.effect(
  SandboxService,
  Effect.gen(function* () {
    const cache = caches(yield* Effect.scope);
    return { prepare: (view, cmd) => acquire(view, cmd, cache) };
  }),
);
