import { dirname } from "node:path";
import { Effect, Schema } from "effect";
import { alias, canonicalPath, FilePath, Directory, type Snapshot } from "../snapshot/index.ts";
import { singleFlight } from "./cache.ts";
import { invalid } from "./errors.ts";
import { hash } from "./identity.ts";
import { ancestors } from "./metadata.ts";
import { Command } from "./model.ts";

type Files = Command["files"];
type Index = {
  view: Snapshot;
  digest: string;
  links: ReadonlyMap<string, string>;
  paths: Set<string>;
  directories: Set<string>;
};

// Only vectors copied and frozen here can bypass decoding. A frozen caller-owned
// array may still contain mutable entries or getters.
const verified = new WeakMap<Files, Index>();
const manifests = new WeakMap<Snapshot, ReturnType<typeof singleFlight<Files>>>();
const decode = Schema.decodeUnknownEffect(Command.fields.files, { onExcessProperty: "error" });

function parents(directories: Set<string>, path: string) {
  for (const parent of ancestors(dirname(path))) {
    if (directories.has(parent)) break;
    directories.add(parent);
  }
}

const resolveLinks = Effect.fnUntraced(function* (
  view: Snapshot,
  files: Files,
  paths: Set<string>,
) {
  const links = new Map<string, string>();
  for (const { path, entry } of files) {
    if (entry.mode !== "symlink") continue;
    const link = alias(view, path);
    if (!link) return yield* invalid("Unverified link: " + path);
    if (link.directory) {
      for (const member of view.manifest.members) {
        if (member.path.startsWith(link.target + "/") && !paths.has(member.path))
          return yield* invalid("Incomplete directory link: " + path);
      }
    } else if (!paths.has(link.target)) return yield* invalid("Unscoped symlink: " + path);
    links.set(path, link.target);
  }
  return links;
});

const verify = Effect.fn("tenet.sandbox.manifest")(function* (view: Snapshot, inputs: Files) {
  const paths = new Set<string>();
  const directories = new Set<string>();
  const files = [];
  for (const item of inputs) {
    const path = yield* Schema.decodeUnknownEffect(FilePath)(item.path).pipe(
      Effect.mapError(invalid),
    );
    if (canonicalPath(view, path) !== path && !alias(view, path))
      return yield* invalid("Aliased input: " + path);
    if (paths.has(path)) return yield* invalid(`Duplicate input: ${path}`);
    paths.add(path);
    parents(directories, path);
    const entry = view.file(path);
    if (!entry || entry.hash !== item.entry.hash || entry.mode !== item.entry.mode) {
      return yield* invalid(`Input does not match snapshot: ${path}`);
    }
    files.push(Object.freeze({ path, entry: Object.freeze({ ...item.entry }) }));
  }
  for (const dir of directories) if (paths.has(dir)) return yield* invalid("Overlapping inputs");
  const links = yield* resolveLinks(view, files, paths);
  verified.set(files, { view, paths, directories, links, digest: hash(files) });
  return Object.freeze(files);
});

function isVerified(raw: unknown): raw is Files {
  return Array.isArray(raw) && verified.has(raw);
}

export const validateManifest = Effect.fnUntraced(function* (view: Snapshot, raw: unknown) {
  if (isVerified(raw)) {
    const index = verified.get(raw);
    if (index?.view !== view) return yield* invalid("Manifest belongs to another snapshot");
    return raw;
  }
  const decoded = yield* decode(raw).pipe(Effect.mapError(invalid));
  const inputs = decoded.map(({ path, entry: { hash, mode } }) => ({
    path,
    entry: { hash, mode },
  }));
  const cache = manifests.getOrInsertComputed(view, () => singleFlight<Files>());
  return yield* cache(hash(inputs), verify(view, inputs));
});

const options = Schema.Struct({ ...Command.fields, files: Schema.Unknown });
const decodeCommand = Schema.decodeUnknownEffect(options, { onExcessProperty: "error" });

export const validateScope = Effect.fnUntraced(function* (view: Snapshot, raw: Command) {
  const cmd = yield* decodeCommand(raw).pipe(Effect.mapError(invalid));
  const cwd = yield* Schema.decodeUnknownEffect(Directory)(cmd.cwd).pipe(Effect.mapError(invalid));
  const files = yield* validateManifest(view, cmd.files);
  const index = yield* manifestIndex(view, files);
  for (const dir of ancestors(cwd))
    if (index.paths.has(dir)) return yield* invalid("Working directory overlaps an input");
  return { ...cmd, cwd, files };
});

export function manifestIndex(view: Snapshot, files: Files) {
  const index = verified.get(files);
  if (!index || index.view !== view) return Effect.fail(invalid("Missing verified manifest"));
  return Effect.succeed(index);
}

export function mountPaths(cmd: Command) {
  const index = verified.get(cmd.files);
  const occupied = new Set<string>();
  const directories = new Set(ancestors(cmd.cwd));
  return (path: string) => {
    if (!index || index.directories.has(path) || directories.has(path)) return false;
    for (const target of index.links.values()) if (path.startsWith(target + "/")) return false;
    for (const parent of ancestors(path)) {
      if (index.paths.has(parent) || occupied.has(parent)) return false;
    }
    occupied.add(path);
    parents(directories, path);
    return true;
  };
}
