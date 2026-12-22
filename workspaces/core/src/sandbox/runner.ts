import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect, Latch, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { stageCargo } from "./cargo.ts";
import { isolated, privateBin } from "./env.ts";
import { io, SandboxMaterializeError, type SandboxError } from "./errors.ts";
import { invocation } from "./identity.ts";
import { manifestIndex, validateScope } from "./manifest.ts";
import { WorkersStarted } from "./fingerprint.ts";
import { ancestors } from "./metadata.ts";
import { monitor } from "./limits.ts";
import { temporary } from "./links.ts";
import { materializations, type Staged } from "./materialize.ts";
import type { Command, Identity, Result } from "./model.ts";
import { probe } from "./preflight.ts";
import { remainingProbeTime, runProcess, withinDeadline } from "./process.ts";
import {
  caches,
  prewarmMounts,
  resolveBinaries,
  toolchain,
  type Cache,
  type Toolchain,
} from "./toolchain.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

export type Projection = {
  files: Command["files"];
  external: readonly { from: string; name: string }[];
};

function installed({ chain, from, name }: Projection["external"][number] & { chain: Toolchain }) {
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
  stage?(): Effect.Effect<void, SandboxError>;
  run(): Effect.Effect<Result, SandboxError>;
};

function withViewScope<A, E extends SandboxError>(work: Effect.Effect<A, E, Scope.Scope>) {
  return Effect.scoped(work).pipe(
    Effect.catchDefect((cause) =>
      cause instanceof SandboxMaterializeError ? Effect.fail(cause) : Effect.die(cause),
    ),
  );
}

type Execution = { cmd: Command; chain: Toolchain; staged: Staged };

function mounted({
  chain: { tool },
  staged: { tree, directories: installations },
}: Execution): Tool {
  const directories = [...tool.directories, tree, ...installations];

  if (!tool.local) return { ...tool, directories };
  const entry = join(tree, tool.local);
  const argv: [string, ...string[]] = [...tool.argv];
  argv[argv.length - 1] = entry;
  return { ...tool, entry, argv, directories };
}

const workspace = Effect.fnUntraced(function* (execution: Execution) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  yield* io(() => mkdir(scratch));
  const tool = mounted(execution);
  yield* privateBin(root, tool);
  const cwd = join(execution.staged.tree, execution.cmd.cwd);
  return { dirs: { root, scratch, cwd }, tool };
});

const execute = Effect.fn("tenet.sandbox.execute")(
  function* (execution: Execution) {
    const { cmd, chain } = execution;
    yield* chain.validateBindings();
    const { dirs, tool } = yield* workspace(execution);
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

const preflight = Effect.fnUntraced(function* (execution: Execution) {
  const { dirs, tool } = yield* workspace(execution);
  yield* probe(dirs, tool, execution.cmd, execution.chain.samples);
}, withViewScope);

type Resolution = { view: Snapshot; cmd: Command; cache: Cache };
type Preparation = Resolution & {
  reserve: ReturnType<typeof materializations>;
  projection: Projection | undefined;
};
const acquire = Effect.fn("tenet.sandbox.prepare")(function* ({
  view,
  cmd: raw,
  cache,
  reserve,
  projection,
}: Preparation): Effect.fn.Return<Prepared, SandboxError, Scope.Scope> {
  let cmd = yield* validateScope(view, raw);
  const chain = yield* toolchain(view, cmd, cache);
  let projected = false;
  if (projection) {
    const { paths } = yield* manifestIndex(view, cmd.files);
    if (
      projection.external.every((e) => paths.has(e.from) && installed({ ...e, chain })) &&
      projection.files.every((f) => paths.has(f.path))
    ) {
      cmd = yield* validateScope(view, { ...cmd, files: projection.files });
      projected = true;
    }
  }
  const { digest, directories } = yield* manifestIndex(view, cmd.files);
  const identity = yield* invocation(chain.identity, cmd, digest);
  const materialize = reserve(view, cmd, chain.images, digest, directories.has(cmd.cwd));
  const run = Effect.fnUntraced(function* () {
    yield* remainingProbeTime;
    yield* chain.validate();
    yield* remainingProbeTime;
    yield* chain.runtime;
    const staged = yield* withinDeadline("staging", materialize);
    yield* chain.validateBindings();
    const execution = { cmd, chain, staged };
    yield* cache.probes(chain.identity, preflight(execution));
    return yield* execute(execution);
  }, withViewScope);
  const prepared = {
    projected,
    identity,
    details: chain.details,
    validate: chain.validate,
    run,
  };
  if (cmd.readOnlyLinks?.length) return prepared;
  const stage = () => withinDeadline("staging", materialize).pipe(Effect.asVoid, withViewScope);
  return { ...prepared, stage };
});

export const runner = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const cache = caches(scope);
  const reserve = materializations(scope);
  const prewarm = Effect.fn("tenet.sandbox.prewarm")(function* (
    view: Snapshot,
    command: Command,
    started?: Latch.Latch,
  ) {
    const cmd = yield* validateScope(view, command);
    const signal = started ?? (yield* Latch.make());
    yield* prewarmMounts(view, cmd, cache).pipe(
      Effect.provideService(WorkersStarted, signal),
      Effect.ensuring(signal.open),
    );
  });
  return {
    prewarm,
    prewarmBinary: (view: Snapshot, command: Command) =>
      validateScope(view, command).pipe(
        Effect.flatMap((cmd) => resolveBinaries(view, cmd, cache)),
        Effect.asVoid,
      ),
    prepare: (view: Snapshot, cmd: Command, projection?: Projection) =>
      acquire({ view, cmd, cache, reserve, projection }),
  };
});
