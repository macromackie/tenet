import { existsSync } from "node:fs";
import { open, readlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { Effect, Schema } from "effect";
import { isolated } from "./env.ts";
import { io, invalid, unavailable, type SandboxError } from "./errors.ts";
import { entries, linkTopology } from "./links.ts";
import { IdentityPayload, type Command } from "./model.ts";
import type { Tool } from "./tools.ts";

const digest = Effect.fnUntraced(function* (path: string) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const file = yield* Effect.acquireRelease(
        io(() => open(path)),
        (handle) => io(() => handle.close()).pipe(Effect.orDie),
      );
      const hash = new Bun.CryptoHasher("sha256");
      const buffer = Buffer.allocUnsafe(256 * 1024);
      while (true) {
        const { bytesRead } = yield* io(() => file.read(buffer));
        if (!bytesRead) return hash.digest("hex");
        hash.update(buffer.subarray(0, bytesRead));
      }
    }),
  );
});

function directoryHash(dir: string): Effect.Effect<string, SandboxError> {
  return Effect.gen(function* () {
    const hash = new Bun.CryptoHasher("sha256");
    for (const entry of yield* entries(dir)) {
      const path = join(dir, entry.name);
      if (entry.isDirectory())
        hash.update(JSON.stringify(["dir", entry.name, yield* directoryHash(path)]));
      else if (entry.isFile())
        hash.update(JSON.stringify(["file", entry.name, yield* digest(path)]));
      else if (entry.isSymbolicLink())
        hash.update(JSON.stringify(["link", entry.name, yield* io(() => readlink(path))]));
      else return yield* invalid(`Unsupported dependency: ${path}`);
    }
    return hash.digest("hex");
  });
}

const linkIdentities = Effect.fnUntraced(function* (cmd: Command, tool: Tool) {
  const links = [];
  for (const link of cmd.readOnlyLinks ?? []) {
    // The lockfile covers installed packages. Other directories need a content hash.
    const locked =
      basename(link.target) === "node_modules" &&
      cmd.projectRoot &&
      tool.manifests.includes(join(cmd.projectRoot, "bun.lock"));
    const hash = locked
      ? yield* linkTopology(link.target, cmd.projectRoot)
      : yield* directoryHash(link.target);
    links.push({ ...link, hash });
  }
  return links;
});

const encode = Schema.encodeEffect(Schema.fromJsonString(IdentityPayload));

export const identity = Effect.fnUntraced(function* (tool: Tool, cmd: Command) {
  const dirs = { root: "/view", cwd: "/view/repo/" + cmd.cwd, scratch: "/view/scratch" };
  const invocation = yield* isolated(dirs, tool, tool.argv, cmd.limits.scratch);
  const launcher = invocation.argv[0];
  if (!existsSync(launcher)) return yield* unavailable(`missing ${launcher}`);
  const paths = new Set([tool.entry, tool.argv[0], ...tool.manifests]);
  const inputs = yield* encode({
    platform: process.platform,
    arch: process.arch,
    tool: yield* Effect.forEach(
      paths,
      (path) => Effect.map(digest(path), (hash): [string, string] => [path, hash]),
      { concurrency: 4 },
    ),
    links: yield* linkIdentities(cmd, tool),
    launcher: yield* digest(launcher),
    invocation,
    limits: cmd.limits,
    files: cmd.files,
  }).pipe(Effect.mapError(invalid));
  return new Bun.CryptoHasher("sha256").update(inputs).digest("hex");
});
