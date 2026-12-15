import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Effect, type Scope } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { singleFlight } from "./cache.ts";
import { cargoInputs } from "./cargo.ts";
import { invalid } from "./errors.ts";
import { type Binary, binaries, digest, hash } from "./identity.ts";
import { freeze, type Installation, unchanged, stamp } from "./installation.ts";
import { dependencies } from "./materialize.ts";
import { ancestors, inventory, type Metadata } from "./metadata.ts";
import type { Command } from "./model.ts";
import { locate, resolveTool, type Location, type Tool } from "./tools.ts";

export function caches() {
  return {
    metadata: singleFlight<Metadata>(),
    tools: singleFlight<Tool>(),
    locations: singleFlight<Location>(),
    binaries: singleFlight<Binary>(),
    installations: singleFlight<Installation>(),
    cargo: singleFlight<Effect.Success<ReturnType<typeof cargoInputs>>>(),
    probes: singleFlight<void>(),
    trees: singleFlight<string>(),
  };
}
export type Cache = ReturnType<typeof caches>;

function discovered(cmd: Command, data: Metadata, root: string) {
  const links = new Map(cmd.readOnlyLinks?.map((link) => [link.path, link]));
  const directories = new Set(ancestors(cmd.cwd));
  if (["tsc", "oxfmt", "oxlint"].includes(cmd.argv[0])) {
    for (const [path] of data.hashes)
      if (/(?:package\.json|pnpm-workspace\.yaml|bun\.lock|pnpm-lock\.yaml)$/u.test(path))
        directories.add(dirname(path));
  }
  const stamps = new Map<string, string>();
  for (const dir of directories) {
    const path = join(dir, "node_modules");
    const target = join(root, path);
    if (!links.has(path) && existsSync(target)) links.set(path, { path, target });
    stamps.set(target, stamp(target));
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
  const data = yield* cache.metadata("metadata", inventory(view));
  const {
    projectRoot: root,
    cwd,
    argv: [name, action],
  } = cmd;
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
  const validate = Effect.gen(function* () {
    yield* unchanged(stamps);
    for (const image of images) yield* image.validate;
  });
  const directories = [...tool.directories];
  for (const { image } of images) if (image.shared) directories.push(image.shared);
  return { tool: { ...tool, directories }, images, cargo, identity, validate };
});
export type Toolchain = Effect.Success<ReturnType<typeof toolchain>>;
