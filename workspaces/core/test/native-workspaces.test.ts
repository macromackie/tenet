import { afterEach, beforeEach, expect, test, spyOn } from "bun:test";
import * as fs from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type * as K from "../src/kernel/index.ts";
import {
  mixedSession,
  project,
  analysis,
  migrations,
  workspace,
  typescript,
  traceCounts,
} from "./native-session.ts";
import { Schema, Effect } from "effect";
import * as C from "../src/contracts/index.ts";
import { analyzers } from "../src/packs/index.ts";
import { execute, SandboxLive, ToolIssue, validateManifest } from "../src/mechanical/index.ts";
import {
  type Command,
  SandboxService,
  SandboxInvalidError,
  prepare as prepareSandbox,
} from "../src/sandbox/index.ts";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-cargo-")));
});
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

test("member obligations share frozen workspace commands and retain inherited editions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* project(root, { "bun.lock": "{}", [migrations + "b.sql"]: "select 2;" });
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
        const job = yield* project(root);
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
            const job = yield* project(root, { ...toolchain, "bun.lock": "{}", ...edits }, cache);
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
        const native = yield* typescript(root);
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

test("an effective project keeps workspace dependencies and maps exit 2 to a confirmed type error", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* typescript(root);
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
        const job = yield* project(root, {
          "tenet.toml": workspace["tenet.toml"].replace('"rust@1"', '"rust@1","typescript@1"'),
          "package.json": '{"name":"example"}',
          "tsconfig.json": '{"include":["app.ts"]}',
          "app.ts": "export const app=1;",
        });
        const { prepare, session, ran, started } = yield* mixedSession(job.project.head.snapshot);
        const plan: typeof analyzers.plan = (ctx, item) => {
          const work = analyzers.plan(ctx, item);
          return item.clause.endsWith("#tsc") ? Effect.andThen(started, work) : work;
        };
        const result = yield* execute({ ...job, analyzers: { ...analyzers, plan } }).pipe(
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

test("61 TypeScript projects share one verified manifest while retaining separate commands", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const files: Record<string, string> = {
          "tenet.toml": 'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"',
          "package.json": "{}",
        };
        for (let i = 0; i < 61; i++) {
          files[`p${i}/tsconfig.json`] = "{}";
          files[`p${i}/a.ts`] = "export {}";
        }
        const job = yield* project(root, files);
        const commands: Command[] = [];
        const { counts, tracer } = traceCounts();
        const prepare = (view: C.View["snapshot"], command: Command) => {
          commands.push(command);
          return prepareSandbox(view, { ...command, argv: ["tenet-missing-tool-test"] });
        };
        yield* execute(job).pipe(
          Effect.provideService(SandboxService, { prepare }),
          Effect.withTracer(tracer),
        );
        const projects = commands.filter((cmd) => cmd.argv[0] === "tsc");
        expect(new Set(projects.map((cmd) => cmd.cwd)).size).toBe(61);
        expect(new Set(commands.map((cmd) => cmd.files)).size).toBe(1);
        expect(counts.get("tenet.sandbox.manifest")).toBe(1);
        const inputs = commands[0]?.files;
        const file = inputs?.[0];
        if (!inputs || !file) throw new Error("Missing workspace inputs");
        const { head } = job.project;
        expect(Reflect.set(file.entry, "mode", "symlink")).toBe(false);
        const copy = structuredClone(inputs);
        expect(yield* validateManifest(head.snapshot, copy)).toBe(inputs);
        const distinct = validateManifest(head.snapshot, inputs.slice(1));
        expect(yield* distinct.pipe(Effect.withTracer(tracer))).toHaveLength(inputs.length - 1);
        expect(counts.get("tenet.sandbox.manifest")).toBe(2);
        Reflect.set(copy[0] ?? {}, "path", "../foreign");
        for (const bad of [
          validateManifest(head.snapshot, copy),
          validateManifest({ ...head.snapshot }, inputs),
        ]) {
          expect(yield* Effect.flip(bad)).toBeInstanceOf(SandboxInvalidError);
        }
      }),
    ),
  ));

test("a size-only clause selection never plans or prepares native commands", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const job = yield* project(root, {
          "tenet.toml": workspace["tenet.toml"].replace('"rust@1"', '"rust@1","universal@1"'),
        });
        expect(job.inventory.items.length).toBeGreaterThan(0);
        const inventory = yield* C.compile(job.project, "all", "mechanical", [
          "universal@1#file-ceiling",
        ]);
        const { counts, tracer } = traceCounts();
        const result = yield* execute({ ...job, inventory }).pipe(
          Effect.provide(SandboxLive),
          Effect.withTracer(tracer),
        );
        expect(result.results.length).toBeGreaterThan(0);
        expect(result.native).toHaveLength(0);
        for (const span of ["mechanical.plan", "sandbox.prepare", "sandbox.fingerprint"])
          expect(counts.has("tenet." + span)).toBe(false);
      }),
    ),
  ));
