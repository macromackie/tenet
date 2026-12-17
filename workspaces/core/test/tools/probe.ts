import { Effect, Layer, Schema } from "effect";
import * as C from "../../src/contracts/index.ts";
import * as T from "../../src/tools/index.ts";
import * as S from "../../src/sandbox/index.ts";
import { hashBytes, type Digest } from "../../src/snapshot/index.ts";

export function config(...use: string[]) {
  return "version=1\n[pack]\nuse=" + JSON.stringify(use) + '\n[policy]\nprofile="strict"\n';
}
export function compilerProjects(count: number) {
  const files: Record<string, string> = { "tenet.toml": config("typescript@1") };
  for (let i = 0; i < count; i++) {
    files[i + "/tsconfig.json"] = "{}";
    files[i + "/a.ts"] = "export {}";
  }
  return files;
}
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
export const inventory = Effect.fnUntraced(function* (
  root: string,
  scope: "all" | "changed" = "all",
) {
  const project = yield* C.openProject({ root, base: null }, T.standards);
  return { project, plan: yield* C.plan(project, scope) };
});
export type Inventory = Effect.Success<ReturnType<typeof inventory>>;
export const passing = fake(() => Effect.succeed(output()));
export function open(
  { project, plan }: Inventory,
  sandbox: Layer.Layer<S.SandboxService> = passing,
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

export const receiptFor = Effect.fnUntraced(function* (probes: T.Probes, tool: string) {
  return (yield* probes.await(target(probes, tool))).receipt;
});
export const headProbe = Effect.fnUntraced(function* (
  root: string,
  clause: string,
  scope: "all" | "changed" = "changed",
) {
  const input = yield* inventory(root, scope);
  const probes = yield* open(input);
  const claim = input.plan.claims.find((c) => c.clause === clause && c.cell === "head/head");
  const key = probes.menu.consumers.find((c) => c.claim === claim?.id)?.target;
  if (!key) return yield* Effect.die("Missing head/head probe for " + clause);
  const { receipt } = yield* probes.await(key);
  return { project: input.project, receipt };
});
