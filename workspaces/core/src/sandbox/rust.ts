import type { Command } from "./model.ts";
import { existsSync, realpathSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Effect, Schema } from "effect";
import { invalid, io, missing } from "./errors.ts";
import { nearest, type Metadata } from "./metadata.ts";
type Search = (
  name: string,
) => Effect.Effect<{ path: string; entry: string } | undefined, ReturnType<typeof invalid>>;

const channel = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u));
const config = Schema.Struct({ toolchain: Schema.Struct({ channel }) });
const settings = Schema.Struct({ default_toolchain: channel });

export function toml<A>(schema: Schema.ConstraintDecoder<A>, text: string) {
  return Effect.try({ try: () => Bun.TOML.parse(text), catch: invalid }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError(invalid),
  );
}

const selection = Effect.fnUntraced(function* (data: Metadata, cwd: string) {
  const file = nearest(data, cwd, ["rust-toolchain.toml", "rust-toolchain"]);
  if (file?.path.endsWith(".toml") && data.manifests.has(file.path.slice(0, -5)))
    return yield* invalid("Conflicting Rust toolchain files in " + dirname(file.path));
  if (!file) return;
  if (!file.path.endsWith(".toml") && !file.text.includes("["))
    return yield* Schema.decodeUnknownEffect(channel)(file.text.trim()).pipe(
      Effect.mapError(invalid),
    );
  return (yield* toml(config, file.text)).toolchain.channel;
});

const installed = Effect.fnUntraced(function* (home: string, pin: string) {
  const dir = join(home, "toolchains");
  if (!existsSync(dir)) return yield* missing("Rust toolchain " + pin);
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
  const os = process.platform === "darwin" ? "apple-darwin" : "unknown-linux";
  const names = yield* io(() => readdir(dir));
  const matches = names.filter((name) => name.startsWith(pin + "-" + arch + "-" + os));
  const selected = names.includes(pin) ? pin : matches[0];
  if (!selected || (!names.includes(pin) && matches.length > 1))
    return yield* missing("Rust toolchain " + pin);
  return join(dir, selected, "bin");
});

const rustBin = Effect.fnUntraced(function* (name: string, pin: string | undefined, find: Search) {
  const home = process.env.RUSTUP_HOME ?? join(homedir(), ".rustup");
  if (pin) return yield* installed(home, pin);
  const binary = yield* find(name);
  if (!binary) return yield* missing(name);
  const bin = dirname(binary.path);
  const proxy = join(bin, "rustup");
  const linked = yield* Effect.try({
    try: () => existsSync(proxy) && statSync(proxy).ino === statSync(binary.entry).ino,
    catch: invalid,
  });
  if (!linked && basename(binary.entry) !== "rustup") return dirname(binary.entry);
  const current = process.env.RUSTUP_TOOLCHAIN;
  if (current) return yield* installed(home, current);
  const path = join(home, "settings.toml");
  if (!existsSync(path)) return yield* missing("rustup default toolchain");
  const parsed = yield* toml(settings, yield* io(() => readFile(path, "utf8")));
  return yield* installed(home, parsed.default_toolchain);
});

const linker = Effect.fnUntraced(function* (name: string) {
  if (name !== "cargo") return;
  const path =
    process.platform === "darwin"
      ? "/Library/Developer/CommandLineTools/usr/bin/clang"
      : "/usr/bin/cc";
  if (!existsSync(path)) return;
  return yield* Effect.try({ try: () => realpathSync(path), catch: invalid });
});

const channelFor = Effect.fnUntraced(function* (
  data: Metadata,
  cwd: string,
  choice: Command["formatter"],
) {
  return choice?.pin ?? (yield* selection(data, cwd)) ?? choice?.fallback;
});
export const rustBinaries = Effect.fnUntraced(function* (
  name: string,
  action: string | undefined,
  data: Metadata,
  cwd: string,
  find: Search,
  formatter?: Command["formatter"],
) {
  const pin = yield* channelFor(data, cwd, name === "rustfmt" ? formatter : undefined);
  const bin = yield* rustBin(name, pin, find);
  const names = [name];
  if (name === "cargo") names.push("rustc");
  if (action === "clippy") names.push("cargo-clippy", "clippy-driver");
  const binaries: Record<string, string> = {};
  for (const key of names) {
    const path = join(bin, key);
    if (!existsSync(path)) return yield* missing(key + " in " + bin);
    const entry = yield* Effect.try({ try: () => realpathSync(path), catch: invalid });
    if (basename(entry) === "rustup") return yield* missing("concrete " + key);
    binaries[key] = entry;
  }
  const root = dirname(bin);
  const directories = [join(root, "lib"), join(root, "libexec")].filter(existsSync);
  const cc = yield* linker(name);
  if (cc) binaries.cc = cc;
  return { binaries, directories };
});
