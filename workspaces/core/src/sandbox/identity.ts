import { existsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { Effect, Schema } from "effect";
import { changed, invalid, io, unavailable, type SandboxError } from "./errors.ts";
import { stamp } from "./stamps.ts";
import { Identity, type Command } from "./model.ts";
import type { Tool } from "./tools.ts";
import { launcher } from "./env.ts";

export function hash(value: unknown) {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(value)).digest("hex");
}

export const digest = Effect.fnUntraced(function* (path: string) {
  const before = yield* Effect.try({ try: () => stamp(path), catch: invalid });
  const file = yield* Effect.acquireRelease(
    io(() => open(path)),
    (handle) => io(() => handle.close()).pipe(Effect.orDie),
  );
  const hasher = new Bun.CryptoHasher("sha256");
  const buffer = Buffer.allocUnsafe(256 * 1024);
  while (true) {
    const { bytesRead } = yield* io(() => file.read(buffer));
    if (!bytesRead) break;
    hasher.update(buffer.subarray(0, bytesRead));
  }
  if ((yield* Effect.try({ try: () => stamp(path), catch: invalid })) !== before)
    return yield* changed(path);
  const mode = yield* Effect.try({ try: () => statSync(path).mode, catch: invalid });
  return { path, stamp: before, digest: hasher.digest("hex"), mode };
}, Effect.scoped);

export type Binary = Effect.Success<ReturnType<typeof digest>>;

export const binaries = Effect.fn("tenet.sandbox.binaries")(function* (
  tool: Tool,
  read: (path: string) => Effect.Effect<Binary, SandboxError>,
) {
  if (!launcher || !existsSync(launcher)) {
    const hint =
      process.platform === "linux"
        ? ". Install bubblewrap and allow unprivileged user namespaces on Linux CI runners."
        : "";
    return yield* unavailable("missing " + launcher + hint);
  }
  const paths = new Set([launcher, tool.entry, ...Object.values(tool.binaries)]);
  const files = yield* Effect.forEach(paths, read, { concurrency: 4 });
  const stamps = new Map(files.map((file) => [file.path, file.stamp]));
  const identity = hash([
    process.platform,
    process.arch,
    tool,
    files.map(({ path, digest, mode }) => [path, digest, mode]),
  ]);
  return { identity, stamps };
});

export function invocation(toolchain: string, cmd: Command, manifest: string) {
  const { argv, cwd, limits } = cmd;
  return Schema.encodeEffect(Identity)(
    hash({ policy: 5, toolchain, argv, cwd, manifest, limits }),
  ).pipe(Effect.mapError(invalid));
}
