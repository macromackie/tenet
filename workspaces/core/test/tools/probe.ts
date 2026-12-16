import { test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { Effect, Layer, Schema, type Scope } from "effect";
import * as C from "../../src/contracts/index.ts";
import * as T from "../../src/tools/index.ts";
import * as S from "../../src/sandbox/index.ts";
import { hashBytes, type Digest } from "../../src/snapshot/index.ts";

export function write(root: string, path: string, body: string) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body, { mode: 0o755 });
}
export function config(...use: string[]) {
  return "version=1\n[pack]\nuse=" + JSON.stringify(use) + '\n[policy]\nprofile="strict"\n';
}
export const fixture = Effect.fnUntraced(function* (files: Record<string, string>) {
  const root = yield* Effect.acquireRelease(
    Effect.sync(() => realpathSync.native(mkdtempSync(join(tmpdir(), "tenet-tool-")))),
    (dir) => Effect.sync(() => rmSync(dir, { recursive: true, force: true })),
  );
  for (const [path, body] of Object.entries(files)) write(root, path, body);
  return root;
});
export function memory() {
  const bytes = new Map<Digest, Uint8Array>(),
    index = new Map<Digest, Digest>();
  const store: T.ProbeStore = {
    get: (key) =>
      Effect.sync(() => {
        const object = index.get(key);
        if (!object) return null;
        const data = bytes.get(object);
        if (!data || hashBytes(data) !== object) return null;
        const receipt = Schema.decodeUnknownSync(Schema.fromJsonString(T.ProbeReceipt))(
          new TextDecoder().decode(data),
        );
        for (const artifact of [receipt.stdout, receipt.stderr]) {
          if (!artifact) continue;
          const blob = bytes.get(artifact.digest);
          if (!blob || hashBytes(blob) !== artifact.digest || blob.length !== artifact.kept)
            return null;
        }
        return receipt;
      }),
    put: (data) =>
      Effect.sync(() => {
        const id = hashBytes(data);
        bytes.set(id, data.slice());
        return id;
      }),
    remember: (key, id) =>
      Effect.sync(() => {
        index.set(key, id);
      }),
  };
  return { store, bytes, index };
}
export function capture(text: string, cap = Infinity) {
  const data = new TextEncoder().encode(text);
  return { bytes: data.slice(0, cap), total: data.length, truncated: data.length > cap };
}
export function output(stdout = "", code = 0, stderr = ""): S.Result {
  return { end: "exit", code, stdout: capture(stdout), stderr: capture(stderr) };
}
export function fake(
  run: (command: S.Command) => ReturnType<S.Prepared["run"]>,
  identity = "a".repeat(64),
) {
  return Layer.succeed(S.SandboxService, {
    prepare: (...[, cmd]) =>
      Effect.succeed({
        identity,
        details: { workspace_root: cmd.cwd, executable: cmd.argv[0] },
        validate: () => Effect.void,
        run: () => run(cmd),
      }),
  });
}
export function scenario(name: string, body: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))), 30000);
}
export const inventory = Effect.fnUntraced(function* (root: string) {
  const project = yield* C.openProject({ root, base: null }, T.standards);
  return { project, plan: yield* C.plan(project, "all") };
});
export type Inventory = Effect.Success<ReturnType<typeof inventory>>;
export function open(
  { project, plan }: Inventory,
  sandbox: Layer.Layer<S.SandboxService>,
  store = memory().store,
  fresh = false,
  limits = S.defaults,
) {
  const live = T.ProbeLive.pipe(Layer.provide(sandbox));
  return Effect.gen(function* () {
    const context = yield* Layer.build(live);
    const service = yield* Effect.provide(T.ProbeService, context);
    return yield* service.open(project, plan, store, fresh, limits);
  });
}
export function target(p: T.Probes, tool: string) {
  const found = p.menu.targets.find((t) => t.tool === tool);
  if (!found) throw new Error("Missing target " + tool);
  return found.id;
}
