import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Context, Effect, Fiber, Layer, Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { stageCargo } from "./cargo.ts";
import { isolated, privateBin } from "./env.ts";
import { io, SandboxMaterializeError, type SandboxError } from "./errors.ts";
import { hash, invocation } from "./identity.ts";
import { install } from "./installation.ts";
import { manifestIndex } from "./manifest.ts";
import { monitor } from "./limits.ts";
import { temporary } from "./links.ts";
import { dependencies, populate, validateScope } from "./materialize.ts";
import type { Command, Identity, Result } from "./model.ts";
import { probe } from "./preflight.ts";
import { runProcess } from "./process.ts";
import { caches, toolchain, type Cache, type Toolchain } from "./toolchain.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

export {
  type SandboxError,
  SandboxUnavailableError,
  SandboxMaterializeError,
  SandboxExecError,
  SandboxTimeoutError,
  SandboxInvalidError,
  MissingToolError,
  MissingRuntimeError,
  AmbiguousToolError,
  ChangedIdentityError,
  LaunchFailedError,
} from "./errors.ts";
export { validateManifest } from "./manifest.ts";
export { Command, Identity, Limits, Result, ToolIssue } from "./model.ts";

export type Prepared = {
  readonly identity: Identity;
  readonly details?: { workspace_root: string; executable: string; linker?: string };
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
  yield* populate(view, cmd, tree);
  yield* install(tree, chain.images);
  return tree;
}, observe("materialize"));

function mounted({ tool, images }: Toolchain, tree: string): Tool {
  const directories = [...tool.directories, tree];
  for (const { image } of images) if (image.shared) directories.push(image.shared);
  if (!tool.local) return { ...tool, directories };
  const entry = join(tree, tool.local);
  const argv: [string, ...string[]] = [...tool.argv];
  argv[argv.length - 1] = entry;
  return { ...tool, entry, argv, directories };
}

const workspace = Effect.fnUntraced(function* (cmd: Command, chain: Toolchain, tree: string) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  yield* io(() => mkdir(scratch));
  const tool = mounted(chain, tree);
  yield* privateBin(root, tool);
  const cwd = join(tree, cmd.cwd);
  yield* io(() => mkdir(cwd, { recursive: true }));
  return { dirs: { root, scratch, cwd }, tool };
});

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (cmd: Command, chain: Toolchain, tree: string) {
    yield* chain.validate();
    const { dirs, tool } = yield* workspace(cmd, chain, tree);
    yield* stageCargo(join(dirs.scratch, "cargo"), chain.cargo);
    const argv = [...tool.argv, ...cmd.argv.slice(1)];
    const command = yield* isolated(dirs, tool, argv, cmd.limits.scratch);
    const watch = yield* monitor(dirs.root, cmd.limits);
    const result = yield* runProcess(command, cmd.limits, watch);
    yield* chain.validate();
    return result;
  },
  withViewScope,
  observe("execute"),
);

const acquire = Effect.fn("tenet.sandbox.prepare")(function* (
  view: Snapshot,
  raw: Command,
  cache: Cache,
  scope?: Scope.Scope,
): Effect.fn.Return<Prepared, SandboxError> {
  const cmd = yield* dependencies(view, yield* validateScope(view, raw));
  const chain = yield* toolchain(view, cmd, cache, scope);
  const { digest } = yield* manifestIndex(view, cmd.files);
  const identity = yield* invocation(chain.identity, cmd, digest);
  // A caller can edit a package and immediately repeat a request before
  // the filesystem delivers the corresponding watch event.
  yield* chain.validate(cache.prepared.has(identity));
  cache.prepared.add(identity);
  let ran = false;
  const run = Effect.fnUntraced(function* () {
    const checkInputs = chain.validate(ran);
    ran = true;
    yield* checkInputs;
    const build = stage(view, cmd, chain);
    const key = hash([
      digest,
      chain.images.map(({ image, fingerprint }) => [image.mount, fingerprint]),
    ]);
    const tree = scope ? yield* cache.trees(key, Scope.provide(build, scope)) : yield* build;
    const check = Effect.gen(function* () {
      const { dirs, tool } = yield* workspace(cmd, chain, tree);
      yield* probe(dirs, tool, cmd);
    });
    yield* cache.probes(chain.identity, withViewScope(check));
    return yield* execute(cmd, chain, tree);
  }, withViewScope);
  return { identity, details: chain.details, run };
});

export function prepare(view: Snapshot, cmd: Command) {
  return acquire(view, cmd, caches());
}

const session = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const snapshots = new WeakMap<Snapshot, Cache>();
  return {
    prepare: (view: Snapshot, cmd: Command) =>
      acquire(view, cmd, snapshots.getOrInsertComputed(view, caches), scope),
  };
});

export class SandboxService extends Context.Service<
  SandboxService,
  { readonly prepare: typeof prepare; readonly session?: typeof session }
>()("tenet/sandbox/Sandbox") {}

// Start reclaiming a finished group's trees while other tools still run.
// The enclosing check joins cleanup, including failures, before it returns.
function groupSession(owner: Scope.Scope) {
  return Effect.gen(function* () {
    const group = yield* Effect.acquireRelease(Scope.fork(owner), (scope, exit) =>
      Effect.gen(function* () {
        const cleanup = yield* Effect.forkIn(Scope.close(scope, exit), owner, {
          uninterruptible: true,
          startImmediately: true,
        });
        yield* Scope.addFinalizer(owner, Fiber.join(cleanup));
      }),
    );
    return yield* Scope.provide(session, group);
  });
}

export const SandboxLive = Layer.effect(
  SandboxService,
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    return { ...(yield* session), session: groupSession(scope) };
  }),
);
