import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Context, Effect, Layer, Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { stageCargo } from "./cargo.ts";
import { isolated, privateBin } from "./env.ts";
import { io, SandboxMaterializeError, type SandboxError } from "./errors.ts";
import { hash, invocation } from "./identity.ts";
import { install } from "./installation.ts";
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
export { Command, Identity, Limits, Result, ToolIssue } from "./model.ts";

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

const stage = Effect.fn("tenet.sandbox.materialize")(function* (
  view: Snapshot,
  cmd: Command,
  chain: Toolchain,
) {
  const tree = join(yield* temporary(), "repo");
  yield* io(() => mkdir(tree));
  yield* populate(view, cmd, tree);
  yield* install(tree, chain.images);
  return tree;
}, observe("materialize"));

function mounted(tool: Tool, tree: string): Tool {
  const directories = [...tool.directories, tree];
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
  const tool = mounted(chain.tool, tree);
  yield* privateBin(root, tool);
  const cwd = join(tree, cmd.cwd);
  yield* io(() => mkdir(cwd, { recursive: true }));
  return { dirs: { root, scratch, cwd }, tool };
});

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (
    cmd: Command,
    chain: Toolchain,
    tree: Effect.Effect<string, SandboxError, Scope.Scope>,
  ) {
    yield* chain.validate;
    const { dirs, tool } = yield* workspace(cmd, chain, yield* tree);
    yield* stageCargo(join(dirs.scratch, "cargo"), chain.cargo);
    const argv = [...tool.argv, ...cmd.argv.slice(1)];
    const command = yield* isolated(dirs, tool, argv, cmd.limits.scratch);
    const watch = yield* monitor(dirs.root, cmd.limits);
    const result = yield* runProcess(command, cmd.limits, watch);
    yield* chain.validate;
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
  const key = hash([cmd.files, chain.images.map(({ image }) => image.mount)]);
  const build = stage(view, cmd, chain);
  const tree = scope ? cache.trees(key, Scope.provide(build, scope)) : build;
  const check = Effect.gen(function* () {
    const { dirs, tool } = yield* workspace(cmd, chain, yield* tree);
    yield* probe(dirs, tool, cmd);
  });
  yield* cache.probes(chain.identity, withViewScope(check));
  yield* chain.validate;
  const identity = yield* invocation(chain.identity, cmd);
  return { identity, run: () => execute(cmd, chain, tree) };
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

export const SandboxLive = Layer.effect(
  SandboxService,
  Effect.map(session, (service) => ({ ...service, session })),
);
