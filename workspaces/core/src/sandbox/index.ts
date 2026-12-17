import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Context, Effect, Layer, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { stageCargo } from "./cargo.ts";
import { isolated, privateBin } from "./env.ts";
import { io, SandboxMaterializeError, type SandboxError } from "./errors.ts";
import { invocation } from "./identity.ts";
import { manifestIndex, validateScope } from "./manifest.ts";
import { monitor } from "./limits.ts";
import { temporary } from "./links.ts";
import { materializations, type Staged } from "./materialize.ts";
import type { Command, Identity, Result } from "./model.ts";
import { probe } from "./preflight.ts";
import { remainingProbeTime, runProcess, withinDeadline } from "./process.ts";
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
export { ProbeDeadline, remainingProbeTime, withinDeadline, remainingFor } from "./process.ts";
import { Binaries } from "./installation-inventory.ts";
import type { Binary } from "./identity.ts";
export { batchInstallations, inventoryBatch } from "./mounts.ts";
export { Capture, Timeout, defaults, Command, Identity, Limits, Result } from "./model.ts";

export { validateManifest } from "./manifest.ts";
import { ancestors } from "./metadata.ts";
type Projection = {
  files: Command["files"];
  external: readonly { from: string; name: string }[];
};

function installed(chain: Toolchain, { from, name }: Projection["external"][number]) {
  for (const dir of ancestors(dirname(from))) {
    const image = chain.images.find((i) => i.mount.path === join(dir, "node_modules"));
    const status = image?.packageAt(name);
    if (status !== undefined) return status;
  }
  return false;
}

export type Prepared = {
  readonly projected?: boolean;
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
  return { dirs: { root, scratch, cwd }, tool };
});

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (cmd: Command, chain: Toolchain, staged: Staged) {
    yield* chain.validateBindings();
    const { dirs, tool } = yield* workspace(cmd, chain, staged);
    yield* stageCargo(join(dirs.scratch, "cargo"), chain.cargo);
    const argv = [...tool.argv, ...cmd.argv.slice(1)];
    const command = yield* isolated(dirs, tool, argv, cmd.limits.scratch);
    const watch = yield* monitor(dirs.root, cmd.limits, chain.samples);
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
  reserve: ReturnType<typeof materializations>,
  projection?: Projection,
): Effect.fn.Return<Prepared, SandboxError, Scope.Scope> {
  let cmd = yield* validateScope(view, raw);
  const files: Binary[] = [];
  const binaries: Cache["binaries"] = (key, load) =>
    cache.binaries(key, load).pipe(
      Effect.tap((file) =>
        Effect.sync(() => {
          files.push(file);
        }),
      ),
    );
  const chain = yield* toolchain(view, cmd, { ...cache, binaries }).pipe(
    Effect.provideService(Binaries, files),
  );
  let projected = false;
  if (projection) {
    const { paths } = yield* manifestIndex(view, cmd.files);
    if (
      projection.external.every((e) => paths.has(e.from) && installed(chain, e)) &&
      projection.files.every((f) => paths.has(f.path))
    ) {
      cmd = yield* validateScope(view, { ...cmd, files: projection.files });
      projected = true;
    }
  }
  const { digest, directories } = yield* manifestIndex(view, cmd.files);
  const identity = yield* invocation(chain.identity, cmd, digest);
  const materialize = reserve(view, cmd, chain, digest, directories.has(cmd.cwd));
  const run = Effect.fnUntraced(function* () {
    yield* remainingProbeTime;
    yield* chain.validate();
    yield* remainingProbeTime;
    yield* chain.runtime;
    const staged = yield* withinDeadline("staging", materialize);
    yield* chain.validateBindings();
    yield* cache.probes(chain.identity, preflight(cmd, chain, staged));
    return yield* execute(cmd, chain, staged);
  }, withViewScope);
  return { projected, identity, details: chain.details, validate: chain.validateReceipt, run };
});

export class SandboxService extends Context.Service<
  SandboxService,
  {
    readonly prepare: (
      view: Snapshot,
      command: Command,
      projection?: Projection,
    ) => Effect.Effect<Prepared, SandboxError, Scope.Scope>;
  }
>()("tenet/sandbox/Sandbox") {}

export const SandboxLive = Layer.effect(
  SandboxService,
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const cache = caches(scope);
    const reserve = materializations(scope);
    return { prepare: (view, cmd, projection) => acquire(view, cmd, cache, reserve, projection) };
  }),
);
