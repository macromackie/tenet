import { dirname, join, relative } from "node:path";
import { Effect, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { singleFlight } from "./cache.ts";
import { cargoInputs } from "./cargo.ts";
import { invalid } from "./errors.ts";
import { type Binary, binaries, digest, hash } from "./identity.ts";
import { freeze, type Installation } from "./installation.ts";
import { installationStamp, unchanged, stamp } from "./stamps.ts";
import { dependencies } from "./materialize.ts";
import { ancestors, inventory, type Metadata } from "./metadata.ts";
import type { Command } from "./model.ts";
import { locate, resolveTool, rustTool, type Location, type Tool } from "./tools.ts";

export function caches() {
  return {
    metadata: singleFlight<Metadata>(),
    tools: singleFlight<Tool>(),
    locations: singleFlight<Location>(),
    binaries: singleFlight<Binary>(),
    installations: singleFlight<Installation>(),
    prepared: new Set<string>(),
    cargo: singleFlight<Effect.Success<ReturnType<typeof cargoInputs>>>(),
    probes: singleFlight<void>(),
    trees: singleFlight<string>(),
  };
}
export type Cache = ReturnType<typeof caches>;

function packageDirectories(cmd: Command, data: Metadata) {
  const directories = new Set(ancestors(cmd.cwd));
  if (["tsc", "oxfmt", "oxlint"].includes(cmd.argv[0])) {
    for (const [path] of data.hashes)
      if (/(?:package\.json|pnpm-workspace\.yaml|bun\.lock|pnpm-lock\.yaml)$/u.test(path))
        directories.add(dirname(path));
  }
  return directories;
}

function discovered(cmd: Command, data: Metadata, root: string) {
  const links = new Map(cmd.readOnlyLinks?.map((link) => [link.path, link]));
  const stamps = new Map<string, string>();
  for (const dir of packageDirectories(cmd, data)) {
    const path = join(dir, "node_modules");
    const target = join(root, path);
    const status = installationStamp(target);
    if (!links.has(path) && status !== "absent") links.set(path, { path, target });
    if (status !== "installed") stamps.set(target, status);
    for (const name of ["bun.lock", "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml"]) {
      const file = join(root, dir, name);
      stamps.set(file, stamp(file));
    }
  }
  return { links: [...links.values()].sort((a, b) => a.path.localeCompare(b.path)), stamps };
}

const mounts = Effect.fnUntraced(function* (
  view: Snapshot,
  cmd: Command,
  data: Metadata,
  cache: Cache,
  local: string | undefined,
  scope?: Scope.Scope,
) {
  const root = cmd.projectRoot;
  const images: Installation[] = [];
  let stamps = new Map<string, string>();
  if (!root) return { images, stamps };
  let verified = cmd;
  if (local || ["tsc", "oxlint", "oxfmt"].includes(cmd.argv[0])) {
    const found = yield* Effect.try({ try: () => discovered(cmd, data, root), catch: invalid });
    verified = yield* dependencies(view, { ...cmd, readOnlyLinks: found.links });
    stamps = found.stamps;
  }
  for (const mount of verified.readOnlyLinks ?? []) {
    images.push(yield* cache.installations(hash([root, mount]), freeze(root, mount, scope)));
  }
  return { images, stamps };
});

export const toolchain = Effect.fnUntraced(function* (
  view: Snapshot,
  cmd: Command,
  cache: Cache,
  scope?: Scope.Scope,
) {
  const {
    projectRoot: root,
    cwd,
    argv: [name, action],
  } = cmd;
  const rust = rustTool(name);
  const data = yield* cache.metadata(rust ? "rust" : "node", inventory(view, rust));
  const key = hash([root, cwd, name, name === "cargo" ? action : null]);
  const location = yield* cache.locations(key, locate(cmd, data));
  const tool: Tool = yield* cache.tools(hash([root, location]), resolveTool(location, root));
  const { images, stamps } = yield* mounts(view, cmd, data, cache, tool.local, scope);
  const binary = yield* binaries(tool, (path) => cache.binaries(path, digest(path)));
  for (const [path, value] of binary.stamps) stamps.set(path, value);
  const cargo = name === "cargo" ? yield* cache.cargo(cwd, cargoInputs(data, cwd)) : [];
  const identity = hash({
    tool: binary.identity,
    metadata: data.hashes,
    action: name === "cargo" ? action : null,
    dependencies: images.map(({ image, fingerprint }) => [image.mount, fingerprint]),
    cargo: cargo.map(({ path, digest }) => [path, digest]),
  });
  const validate = Effect.fnUntraced(function* (repeat = false) {
    yield* unchanged(stamps);
    for (const image of images) yield* repeat ? image.rescan : image.validate;
  });
  const details = describe(tool, location.workspace, root);
  return { tool, images, cargo, identity, validate, details };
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
