import { expect } from "bun:test";
import { Deferred, Effect, Tracer } from "effect";
import type { Snapshot } from "../src/snapshot/index.ts";
import { type Command, SandboxLive } from "../src/sandbox/index.ts";
import type * as K from "../src/kernel/index.ts";
import * as C from "../src/contracts/index.ts";
import { execute } from "../src/mechanical/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

// A held compiler is released only by cleanup of the other sandbox session.
export const mixedSession = Effect.fnUntraced(function* (view: Snapshot) {
  const started = yield* Deferred.make<void>();
  const released = yield* Deferred.make<void>();
  const output = { end: "exit" as const, code: 0, stdout: "", stderr: "", truncated: false };
  const prepare = (snapshot: unknown, cmd: Command) =>
    Effect.succeed({
      identity: "a".repeat(64),
      run: () =>
        Effect.gen(function* () {
          expect(snapshot).toBe(view);
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(released);
          return cmd.argv[0] === "cargo"
            ? { ...output, stdout: '{"reason":"build-finished","success":true}' }
            : output;
        }),
    });
  const ran: string[] = [];
  const session = Effect.acquireRelease(
    Effect.succeed({
      prepare: (snapshot: unknown, cmd: Command) => {
        expect(snapshot).toBe(view);
        return Effect.succeed({
          identity: "b".repeat(64),
          run: () =>
            Effect.gen(function* () {
              yield* Deferred.await(started);
              ran.push(cmd.argv[0]);
              return cmd.argv[0] === "oxlint"
                ? { ...output, stdout: '{"diagnostics":[]}' }
                : output;
            }),
        });
      },
    }),
    () => Deferred.succeed(released, undefined),
  );
  return { prepare, session, ran, started: Deferred.await(started) };
});

export const migrations = "packages/postgres/migrations/";
const build = `use std::fs;

fn main() {
    let dir = "../../packages/postgres/migrations";
    let count = fs::read_dir(dir).unwrap().count();
    let path = std::env::var("OUT_DIR").unwrap() + "/migrations.rs";
    fs::write(path, format!("pub const COUNT: usize = {count};")).unwrap();
}
`;
export const workspace = {
  "tenet.toml": 'version=1\n[pack]\nuse=["rust@1"]\n[policy]\nprofile="strict"',
  "Cargo.toml":
    '[workspace]\nmembers=["crates/*"]\nresolver="3"\n[workspace.package]\nedition="2024"',
  "Cargo.lock":
    'version = 4\n[[package]]\nname = "db"\nversion = "0.1.0"\ndependencies = ["migrations"]\n[[package]]\nname = "migrations"\nversion = "0.1.0"\n',
  ".cargo/config.toml": "[build]\njobs=2",
  "crates/db/Cargo.toml":
    '[package]\nname="db"\nversion="0.1.0"\nedition.workspace=true\n[dependencies]\nmigrations={path="../migrations"}',
  "crates/db/src/lib.rs": "pub use migrations::COUNT;\n",
  "crates/migrations/Cargo.toml":
    '[package]\nname="migrations"\nversion="0.1.0"\nedition.workspace=true',
  "crates/migrations/src/lib.rs":
    'include!(concat!(env!("OUT_DIR"), "/migrations.rs"));\npub const SQL: &str = include_str!("../../../packages/postgres/migrations/a.sql");\n',
  "crates/migrations/build.rs": build,
  [migrations + "a.sql"]: "select 1;",
};
const limits = {
  ms: 30000,
  bytes: 1024 ** 2,
  memory: 2 * 1024 ** 3,
  processes: 64,
  scratch: 512 * 1024 ** 2,
};

export const typescript = Effect.fnUntraced(function* (root: string) {
  const config = 'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"';
  const files = {
    "tenet.toml": config,
    "package.json": '{"workspaces":["packages/*"]}',
    "packages/a/package.json": '{"name":"a","dependencies":{"b":"workspace:*"}}',
    "packages/a/tsconfig.json": '{"include":["src"]}',
    "packages/a/src/a.ts": 'export const n: number="x";',
    "packages/b/package.json": '{"name":"b"}',
    "packages/b/index.ts": "export const b=1;",
    "packages/c/package.json": '{"name":"c"}',
    "packages/c/index.ts": "export const c=2;",
  };
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  const project = yield* C.openProject({ root, base: null, overlay, cache: null }, standards);
  const inventory = yield* C.compile(project, "all", "mechanical");
  const items = inventory.items.filter(
    (o) => o.clause.endsWith("#tsc") && o.target === "packages/a",
  );
  expect(items).toHaveLength(1);
  return {
    project,
    inventory: { ...inventory, items },
    limits,
    analyzers,
    emit: () => Effect.void,
  };
});

export function traceCounts() {
  const counts = new Map<string, number>();
  const tracer = Tracer.make({
    span(options) {
      counts.set(options.name, (counts.get(options.name) ?? 0) + 1);
      return Tracer.nativeTracer.span(options);
    },
  });
  return { counts, tracer };
}

export function checkReuse(root: string, limits: Command["limits"]) {
  const memos = new Map<K.Digest, K.Memo>();
  const cache: K.PersistenceAdapter = {
    load: (key) => Effect.succeed(memos.get(key)),
    replace: (key, memo) => Effect.sync(() => void memos.set(key, memo)),
    dependents: () => Effect.succeed([]),
  };

  return Effect.fnUntraced(function* (text: string, reused: boolean) {
    const overlay = [{ path: "main.ts", text }];
    const project = yield* C.openProject({ root, base: null, cache, overlay }, standards);
    const inventory = yield* C.compile(project, "all", "mechanical");
    const items = inventory.items.filter((item) => item.clause.endsWith("#tsc"));
    const { counts, tracer } = traceCounts();
    const job = { project, limits, analyzers, emit: () => Effect.void };
    const { results, native } = yield* execute({
      ...job,
      inventory: { ...inventory, items },
    }).pipe(Effect.provide(SandboxLive), Effect.withTracer(tracer));
    expect(results).toMatchObject([{ outcome: "holds", proof: { trace: { reused } } }]);
    const executable = "node_modules/checker/cli.js";
    expect(native).toMatchObject([
      { tool: "tsc", workspace_root: ".", executable, exit_code: 0, reused },
    ]);
    for (const step of ["materialize", "probe", "execute"])
      expect(counts.has("tenet.sandbox." + step), step).toBe(!reused);
  });
}

export const project = Effect.fnUntraced(function* (
  root: string,
  edits: Record<string, string> = {},
  cache: K.PersistenceAdapter | null = null,
) {
  const overlay = Object.entries({ ...workspace, ...edits }).map(([path, text]) => ({
    path,
    text,
  }));
  const current = yield* C.openProject({ root, base: null, cache, overlay }, standards);
  const inventory = yield* C.compile(current, "all", "mechanical");
  const items = inventory.items.filter((item) => item.binding.kind === "native");
  return {
    project: current,
    inventory: { ...inventory, items },
    limits,
    analyzers,
    emit: () => Effect.void,
  };
});

export function analysis(view: C.View): C.Analysis {
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(view.runtime.run(query, input), (trace) => trace.value);
  return { ...view, read: { get } };
}
