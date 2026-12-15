import { afterEach, beforeEach, expect, test, spyOn } from "bun:test";
import * as fs from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type * as K from "../src/kernel/index.ts";
import { mixedSession } from "./native-session.ts";
import { Schema, Effect } from "effect";
import * as C from "../src/contracts/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";
import { execute, SandboxLive, ToolIssue } from "../src/mechanical/index.ts";

import { type Command, SandboxService } from "../src/sandbox/index.ts";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-cargo-")));
});
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

const migrations = "packages/postgres/migrations/";
const build = `use std::fs;

fn main() {
    let dir = "../../packages/postgres/migrations";
    let count = fs::read_dir(dir).unwrap().count();
    let path = std::env::var("OUT_DIR").unwrap() + "/migrations.rs";
    fs::write(path, format!("pub const COUNT: usize = {count};")).unwrap();
}
`;
const workspace = {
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

const project = Effect.fnUntraced(function* (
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

function analysis(view: C.View): C.Analysis {
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(view.runtime.run(query, input), (trace) => trace.value);
  return { ...view, read: { get } };
}

test("member obligations share frozen workspace commands and retain inherited editions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* project({ "bun.lock": "{}", [migrations + "b.sql"]: "select 2;" });
        const plans = yield* Effect.forEach(job.inventory.items, (item) =>
          analyzers.plan(analysis(job.project.head), item),
        );
        expect(plans).toHaveLength(6);
        for (const plan of plans) {
          expect(plan.files).not.toContain("bun.lock");
          expect(plan.files).toContain(migrations + "a.sql");
          expect(plan.files).toContain(migrations + "b.sql");
          expect(plan.files).toContain(".cargo/config.toml");
          if (plan.argv[0] === "rustfmt") {
            expect(plan.argv).toContain("2024");
            continue;
          }
          expect(plan.cwd).toBe(".");
          expect(plan.argv).toContain("--workspace");
          expect(plan.argv).toContain("--all-targets");
          expect(plan.argv).toContain("--frozen");
        }
      }),
    ),
  ));

test("Cargo package IDs assign member-relative diagnostics without clearing unfinished crates", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* project();
        const items = job.inventory.items.filter((item) => item.clause.endsWith("#cargo"));
        const message = {
          level: "error",
          message: "unknown type",
          spans: [{ file_name: "src/lib.rs", line_start: 1, column_start: 1 }],
        };
        const stdout = JSON.stringify({
          reason: "compiler-message",
          message,
          package_id: "path+file:///tmp/view/repo/crates/db#0.1.0",
        });
        const rows = yield* analyzers.decode("cargo", { code: 101, stdout, stderr: "" }, items);
        const failures = rows.flatMap((row) => row.failures);
        expect(failures.map((d) => d.path)).toEqual(["crates/db/src/lib.rs"]);
        expect(rows.find((row) => !row.failures.length)?.gap).toBeTruthy();
      }),
    ),
  ));

const home = process.env.RUSTUP_HOME ?? join(homedir(), ".rustup");
const installed = join(home, "toolchains");
const pin = fs.existsSync(installed)
  ? fs
      .readdirSync(installed)
      .find(
        (name) =>
          /^(?:1\.\d+\.\d+|stable)-/u.test(name) &&
          ["rustfmt", "cargo-clippy", "clippy-driver"].every((tool) =>
            fs.existsSync(join(installed, name, "bin", tool)),
          ),
      )
  : undefined;
const available = process.platform === "darwin" || fs.existsSync("/usr/bin/bwrap");

test.skipIf(!pin || !available)(
  "pinned Rust checks reuse JS edits but invalidate Cargo.lock and migration changes",
  () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const toolchain = { "rust-toolchain.toml": '[toolchain]\nchannel="' + pin + '"' };
          const memos = new Map<K.Digest, K.Memo>();
          const cache: K.PersistenceAdapter = {
            load: (id) => Effect.succeed(memos.get(id)),
            replace: (id, memo) => Effect.sync(() => void memos.set(id, memo)),
            dependents: () => Effect.succeed([]),
          };
          const verify = Effect.fnUntraced(function* (
            edits: Record<string, string>,
            reused: boolean,
          ) {
            const job = yield* project({ ...toolchain, "bun.lock": "{}", ...edits }, cache);
            const { results, native } = yield* execute(job).pipe(Effect.provide(SandboxLive));
            const db = native.filter((row) => row.target === "crates/db");
            expect(db.map((row) => row.tool).sort()).toEqual(["cargo", "clippy", "rustfmt"]);
            for (const row of db)
              expect(row).toMatchObject({ workspace_root: ".", reused, exit_code: 0 });
            expect(results).toHaveLength(6);
            for (const result of results) {
              if (!("proof" in result)) throw new Error(result.reason);
              expect(result.outcome, JSON.stringify(result.proof.trace.value)).toBe("holds");
              expect(result.proof.trace.reused, result.proof.verifier).toBe(reused);
            }
          });
          yield* verify({}, false);
          yield* verify({ "bun.lock": "{}\n" }, true);
          yield* verify({ "pnpm-lock.yaml": "{}", "app.ts": "" }, true);
          yield* verify({ "Cargo.lock": workspace["Cargo.lock"] + "\n" }, false);
          yield* verify({ [migrations + "a.sql"]: "select 2;" }, false);
          yield* verify({ [migrations + "b.sql"]: "select 2;" }, false);
          expect(fs.readdirSync(root)).toEqual([]);
        }),
      ),
    ),
  60000,
);

test.each([126, 127])("exit %i reports a bounded launch failure before parsing", (code) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const native = yield* typescript();
        const adapter = { ...analyzers };
        const decode = spyOn(adapter, "decode");
        const stderr = "\x1b[31mexec: node: not found\x1b[0m\n" + "🙂".repeat(2048);
        const output = { end: "exit" as const, code, stdout: "", stderr, truncated: true };
        const prepare = () =>
          Effect.succeed({ identity: "1".repeat(64), run: () => Effect.succeed(output) });
        const { results } = yield* execute({ ...native, analyzers: adapter }).pipe(
          Effect.provideService(SandboxService, { prepare }),
        );
        expect(decode).not.toHaveBeenCalled();
        for (const row of results) {
          if (row.outcome !== "unverified") throw new Error("Expected launch issue");
          const issue = Schema.decodeUnknownSync(ToolIssue)(row.support);
          expect(issue).toMatchObject({ kind: "launch_failed", exit_code: code });
          expect(issue.stderr_head).toStartWith("exec: node: not found");
        }
      }),
    ),
  ),
);

const typescript = Effect.fnUntraced(function* () {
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

test("an effective project keeps workspace dependencies and maps exit 2 to a confirmed type error", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* typescript();
        const output = {
          end: "exit" as const,
          code: 2,
          stdout: "src/a.ts(1,14): error TS2322: Type mismatch.",
          stderr: "",
          truncated: false,
        };
        const prepare = (snapshot: unknown, cmd: Command) =>
          Effect.sync(() => {
            expect(snapshot).toBe(job.project.head.snapshot);
            expect(cmd.files.map((f) => f.path)).toContain("packages/b/index.ts");
            expect(cmd.files.map((f) => f.path)).not.toContain("packages/c/index.ts");
            return { identity: "a".repeat(64), run: () => Effect.succeed(output) };
          });
        const result = yield* execute(job).pipe(Effect.provideService(SandboxService, { prepare }));
        expect(result.results[0]).toMatchObject({
          outcome: "violated",
          proof: {
            trace: { value: { failures: [{ path: "packages/a/src/a.ts", code: "TS2322" }] } },
          },
        });
      }),
    ),
  ));

test("a mixed workspace releases Node inputs while Cargo is still running", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* project({
          "tenet.toml": workspace["tenet.toml"].replace('"rust@1"', '"rust@1","typescript@1"'),
          "package.json": '{"name":"example"}',
          "tsconfig.json": '{"include":["app.ts"]}',
          "app.ts": "export const app=1;",
        });
        const { prepare, session, ran } = yield* mixedSession(job.project.head.snapshot);
        const result = yield* execute(job).pipe(
          Effect.provideService(SandboxService, { prepare, session }),
          Effect.timeout(4000),
        );
        expect(ran).toContain("tsc");
        expect(ran).not.toContain("cargo");
        expect(result.results).toHaveLength(job.inventory.items.length);
        for (const row of result.results)
          expect(row.outcome, "reason" in row ? row.reason : row.id).toBe("holds");
      }),
    ),
  ));
