import { relative } from "node:path";
import { Effect, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { singleFlight } from "./cache.ts";
import { processSamples } from "./limits.ts";
import { checkNode } from "./preflight.ts";
import { cargoInputs } from "./cargo.ts";

import { type Binary, binaries, digest, hash } from "./identity.ts";
import { pool, mounts, normalizeRoot, validationFor } from "./mounts.ts";
import { inventory, type Metadata } from "./metadata.ts";
import type { Command } from "./model.ts";
import { locate, resolveTool, rustTool, type Location, type Tool } from "./tools.ts";

export function caches(scope: Scope.Scope) {
  return {
    metadata: singleFlight<Metadata>(),
    tools: singleFlight<Tool>("success"),
    identities: singleFlight<Effect.Success<ReturnType<typeof binaries>>>("success"),
    locations: singleFlight<Location>("success"),
    binaries: singleFlight<Binary>("success"),
    pool: pool(scope),
    cargo: singleFlight<Effect.Success<ReturnType<typeof cargoInputs>>>(),
    runtimes: singleFlight<void>(),
    probes: singleFlight<void>(),
    samples: processSamples(),
  };
}
export type Cache = ReturnType<typeof caches>;

export const prewarmMounts = Effect.fnUntraced(function* (
  view: Snapshot,
  input: Command,
  cache: Cache,
) {
  const cmd = yield* normalizeRoot(input, cache.pool);
  const data = yield* cache.metadata(hash([view.id, false]), inventory(view, false));
  yield* mounts(cmd, input.projectRoot, data, cache.pool, true);
});

export const resolveBinaries = Effect.fnUntraced(function* (
  view: Snapshot,
  input: Command,
  cache: Cache,
) {
  const cmd = yield* normalizeRoot(input, cache.pool);
  const {
    projectRoot: root,
    cwd,
    argv: [name, action],
  } = cmd;
  const rust = rustTool(name);
  const data = yield* cache.metadata(hash([view.id, rust]), inventory(view, rust));
  const key = hash([data.hashes, cmd.formatter, root, cwd, name, name === "cargo" ? action : null]);
  const location = yield* cache.locations(key, locate(cmd, data));
  const id = hash([root, location]);
  const tool = yield* cache.tools(id, resolveTool(location, root));
  const binary = yield* cache.identities(
    id,
    binaries(tool, (path) => cache.binaries(path, digest(path))),
  );
  return { cmd, data, location, tool, binary };
});

export const toolchain = Effect.fnUntraced(function* (
  view: Snapshot,
  input: Command,
  cache: Cache,
) {
  const { cmd, data, location, tool, binary } = yield* resolveBinaries(view, input, cache);
  const {
    projectRoot: root,
    cwd,
    argv: [name, action],
  } = cmd;
  const runtime = runtimeCheck(tool, cache, cmd);
  const observed = yield* mounts(
    cmd,
    input.projectRoot,
    data,
    cache.pool,
    Boolean(tool.local) || ["tsc", "oxlint", "oxfmt", "node", "bun"].includes(name),
  );
  const { images, stamps } = observed;
  for (const [path, value] of binary.stamps) stamps.set(path, value);
  const cargo =
    name === "cargo" ? yield* cache.cargo(hash([cwd, data.hashes]), cargoInputs(data, cwd)) : [];
  const identity = hash({
    tool: binary.identity,
    metadata: data.hashes,
    formatter: cmd.formatter,
    action: name === "cargo" ? action : null,
    dependencies: images.map((item) => item.logical),
    cargo: cargo.map(({ path, digest }) => [path, digest]),
  });
  for (const { file, before } of cargo) stamps.set(file, before);
  const checks = yield* validationFor(cache.pool, observed, images, tool.resolutions);
  const details = describe(tool, location.workspace, root);
  return { tool, images, cargo, identity, runtime, ...checks, details, samples: cache.samples };
});
export type Toolchain = Effect.Success<ReturnType<typeof toolchain>>;

function describe(tool: Tool, workspace_root: string, root?: string) {
  const executable = root && tool.local ? relative(root, tool.entry) : tool.entry;
  const details = { workspace_root, executable };
  if (executable.includes("node_modules/.bun/")) return { ...details, linker: "isolated" };
  if (executable.includes("node_modules/.pnpm/")) return { ...details, linker: "pnpm" };
  if (tool.binaries.cc) return { ...details, linker: tool.binaries.cc };
  return details;
}

function runtimeCheck(tool: Tool, cache: Cache, cmd: Command) {
  const node = tool.binaries.node;
  if (!node || !tool.pin) return Effect.void;
  return cache.runtimes(
    hash([node, tool.pin, cmd.limits]),
    checkNode(node, tool.pin, cmd, cache.samples),
  );
}
