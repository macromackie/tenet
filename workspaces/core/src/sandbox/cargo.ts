import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Schema } from "effect";
import { invalid, io, materializeError } from "./errors.ts";
import { stamp } from "./stamps.ts";
import { inside } from "./links.ts";
import { nearest, type Metadata } from "./metadata.ts";
import { toml } from "./rust.ts";

const component = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/u));
const lockfile = Schema.Struct({
  package: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: component,
        version: component,
        source: Schema.optionalKey(Schema.String),
        checksum: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
});
const crates = "index.crates.io-1949cf8c6b5b557f";
const registry = "registry+https://github.com/rust-lang/crates.io-index";

function record(name: string) {
  const lower = name.toLowerCase();
  if (lower.length <= 2) return join(String(lower.length), lower);
  if (lower.length === 3) return join("3", lower.slice(0, 1), lower);
  return join(lower.slice(0, 2), lower.slice(2, 4), lower);
}

type Artifact = { file: string; before: string; path: string; bytes: Uint8Array; digest: string };

const artifact = Effect.fnUntraced(function* (home: string, path: string, checksum?: string) {
  const file = join(home, path);
  if (!existsSync(file))
    return yield* materializeError("Missing offline Cargo dependency: " + path);
  const canonical = yield* Effect.try({ try: () => realpathSync(file), catch: invalid });
  if (!inside(home, canonical) || canonical !== file)
    return yield* invalid("Invalid Cargo cache: " + path);
  const before = yield* Effect.try({ try: () => stamp(file), catch: invalid });
  const bytes = yield* io(() => readFile(file));
  const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  if (checksum && checksum !== digest)
    return yield* materializeError("Invalid Cargo checksum: " + path);
  return { path, bytes, digest, file, before };
});

export const cargoInputs = Effect.fnUntraced(function* (data: Metadata, cwd: string) {
  const lock = nearest(data, cwd, ["Cargo.lock"]);
  if (!lock) return [];
  const packages = (yield* toml(lockfile, lock.text)).package ?? [];
  const cached = new Map<string, Artifact>();
  const dir = process.env.CARGO_HOME ?? join(homedir(), ".cargo");
  const home = yield* Effect.try({
    try: () => (existsSync(dir) ? realpathSync(dir) : dir),
    catch: invalid,
  });
  for (const { name, version, source, checksum } of packages) {
    if (!source) continue;
    if (source !== registry || !checksum)
      return yield* materializeError("Unavailable offline Cargo dependency: " + name);
    const path = join("registry/cache", crates, name + "-" + version + ".crate");
    cached.set(path, yield* artifact(home, path, checksum));
    const index = join("registry/index", crates, ".cache", record(name));
    if (!cached.has(index)) cached.set(index, yield* artifact(home, index));
  }
  return [...cached.values()];
});

export const stageCargo = Effect.fnUntraced(function* (
  home: string,
  artifacts: readonly Artifact[],
) {
  yield* Effect.forEach(
    artifacts,
    Effect.fnUntraced(function* ({ path, bytes }: Artifact) {
      const dest = join(home, path);
      yield* io(() => mkdir(dirname(dest), { recursive: true }));
      yield* io(() => writeFile(dest, bytes, { flag: "wx" }));
    }),
    { concurrency: 16, discard: true },
  );
  if (artifacts.length) {
    const config = join(home, "registry/index", crates, "config.json");
    yield* io(() => writeFile(config, '{"dl":"https://static.crates.io/crates"}', { flag: "wx" }));
  }
});
