import { dirname, join, relative } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { invalid } from "./errors.ts";

const rustMetadata = /(?:^|\/)(?:Cargo\.(?:toml|lock)|rust-toolchain(?:\.toml)?)$/u;
const metadata =
  /(?:^|\/)(?:package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml|bun\.lock|\.?mise\.toml|\.node-version|\.nvmrc|\.tool-versions)$/u;
const reader = { get: () => Effect.die("Expected a snapshot input") };

export const inventory = Effect.fnUntraced(function* (view: Snapshot, rust: boolean) {
  const pattern = rust ? rustMetadata : metadata;
  const paths = yield* view.glob.evaluate(reader, "**/*");
  const manifests = new Map<string, string>();
  const hashes: [string, string][] = [];
  for (const path of paths.filter((file) => pattern.test(file))) {
    const entry = yield* view.file.evaluate(reader, path);
    if (!entry || entry.mode === "symlink") return yield* invalid("Invalid metadata: " + path);
    hashes.push([path, entry.hash]);
    if (!/(?:pnpm-lock\.yaml|bun\.lock)$/u.test(path)) {
      manifests.set(path, new TextDecoder().decode(yield* view.bytes(entry.hash)));
    }
  }
  return { manifests, hashes };
}, Effect.mapError(invalid));

export type Metadata = Effect.Success<ReturnType<typeof inventory>>;

export function* ancestors(cwd: string) {
  for (let dir = cwd; ; dir = dirname(dir)) {
    yield dir;
    if (dir === ".") break;
  }
}

export function nearest(data: Metadata, cwd: string, names: string[]) {
  for (const dir of ancestors(cwd)) {
    for (const name of names) {
      const path = join(dir, name);
      const text = data.manifests.get(path);
      if (text !== undefined) return { path, text };
    }
  }
  return;
}

const deps = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));
const patterns = Schema.Array(Schema.String);
const pnpm = Schema.Struct({ packages: Schema.optionalKey(patterns) });
const manifest = Schema.fromJsonString(
  Schema.Struct({
    dependencies: deps,
    devDependencies: deps,
    optionalDependencies: deps,
    peerDependencies: deps,
    engines: deps,
    workspaces: Schema.optionalKey(Schema.Union([patterns, Schema.Struct({ packages: patterns })])),
    volta: Schema.optionalKey(Schema.Struct({ node: Schema.optionalKey(Schema.String) })),
  }),
);
export const packageInfo = (text: string) =>
  Schema.decodeUnknownEffect(manifest)(text).pipe(Effect.mapError(invalid));

const mise = Schema.Struct({
  tools: Schema.optionalKey(
    Schema.Struct({
      node: Schema.optionalKey(
        Schema.Union([Schema.String, Schema.Struct({ version: Schema.String })]),
      ),
    }),
  ),
});

export const nodePin = Effect.fnUntraced(function* (data: Metadata, cwd: string) {
  for (const dir of ancestors(cwd)) {
    const pin = nearestIn(data, dir);
    if (pin) return pin;
    const configured = yield* misePin(data, dir);
    if (configured) return configured;
    const pkg = data.manifests.get(join(dir, "package.json"));
    if (pkg) {
      const info = yield* packageInfo(pkg);
      if (info.volta?.node) return info.volta.node;
      if (info.engines?.node) return info.engines.node;
    }
  }
  return;
});

function nearestIn(data: Metadata, dir: string) {
  const get = (name: string) => data.manifests.get(join(dir, name))?.trim();
  return (
    get(".node-version") ??
    get(".nvmrc") ??
    get(".tool-versions")?.match(/^node(?:js)?\s+(\S+)/mu)?.[1]
  );
}

const misePin = Effect.fnUntraced(function* (data: Metadata, dir: string) {
  const settings =
    data.manifests.get(join(dir, "mise.toml")) ?? data.manifests.get(join(dir, ".mise.toml"));
  if (!settings) return;
  const toml = yield* Effect.try({ try: () => Bun.TOML.parse(settings), catch: invalid });
  const node = (yield* Schema.decodeUnknownEffect(mise)(toml).pipe(Effect.mapError(invalid))).tools
    ?.node;
  return typeof node === "string" ? node : node?.version;
});

const workspacePatterns = Effect.fnUntraced(function* (data: Metadata, dir: string) {
  const yaml = data.manifests.get(join(dir, "pnpm-workspace.yaml"));
  if (yaml) {
    const parsed = yield* Effect.try({ try: () => Bun.YAML.parse(yaml), catch: invalid });
    return (yield* Schema.decodeUnknownEffect(pnpm)(parsed).pipe(Effect.mapError(invalid)))
      .packages;
  }
  const text = data.manifests.get(join(dir, "package.json"));
  if (!text) return;
  const { workspaces } = yield* packageInfo(text);
  if (!workspaces) return;
  return "packages" in workspaces ? workspaces.packages : workspaces;
});

function member(patterns: readonly string[], path: string) {
  const matches = (glob: string) => new Bun.Glob(glob.replace(/^\.\//u, "")).match(path);
  return (
    patterns.some((glob) => !glob.startsWith("!") && matches(glob)) &&
    !patterns.some((glob) => glob.startsWith("!") && matches(glob.slice(1)))
  );
}

export const workspaceRoot = Effect.fnUntraced(function* (data: Metadata, owner: string) {
  for (const dir of ancestors(owner)) {
    const patterns = yield* workspacePatterns(data, dir);
    if (patterns && (dir === owner || member(patterns, relative(dir, owner)))) return dir;
    if (
      data.hashes.some(
        ([path]) => path === join(dir, "pnpm-lock.yaml") || path === join(dir, "bun.lock"),
      )
    )
      return dir;
  }
  return owner;
});
