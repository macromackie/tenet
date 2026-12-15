import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema, Tracer } from "effect";
import * as C from "../src/contracts/index.ts";
import type * as K from "../src/kernel/index.ts";
import { execute } from "../src/mechanical/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";
import {
  type Command,
  ChangedIdentityError,
  SandboxService,
  SandboxLive,
  Identity,
  prepare,
  SandboxInvalidError,
  SandboxUnavailableError,
} from "../src/sandbox/index.ts";
import { captureHead } from "../src/snapshot/index.ts";
import { dependencies, materialize, validateScope } from "../src/sandbox/materialize.ts";
import { freeze, install } from "../src/sandbox/installation.ts";

const limits = {
  ms: 5000,
  bytes: 65536,
  memory: 256 * 1024 * 1024,
  processes: 32,
  scratch: 1024 * 1024,
};
let root: string;
let entry: string;
let metadata: string;
let cmd: Command;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-sandbox-links-")));
  const bin = join(root, "node_modules/.bin");
  const pkg = join(root, "node_modules/checker");
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(pkg);
  entry = join(pkg, "cli.js");
  metadata = join(pkg, "package.json");
  fs.writeFileSync(join(root, "package.json"), '{"name":"root"}');
  fs.writeFileSync(join(root, "bun.lock"), "{}\n");
  fs.writeFileSync(metadata, '{"name":"checker"}');
  fs.writeFileSync(entry, "console.log(1)");
  fs.symlinkSync(entry, join(bin, "checker"));
  cmd = { argv: ["checker"], cwd: ".", files: [], limits, projectRoot: root };
});
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

const key = Effect.fnUntraced(function* () {
  return (yield* prepare(yield* captureHead(root), cmd)).identity;
});

const missingLauncher = process.platform === "linux" && !fs.existsSync("/usr/bin/bwrap");

test("workspace redirects bind locked identity and scoped siblings use the frozen tree", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const path = "workspaces/web/node_modules";
      const modules = join(root, path);
      const scoped = join(modules, "@demo");
      const core = join(scoped, "core");
      const dirs = ["workspaces/a", "workspaces/b", path + "/@demo/ordinary", path + "/@other"];
      for (const dir of dirs) {
        fs.mkdirSync(join(root, dir), { recursive: true });
      }
      fs.symlinkSync("../../../a", core);
      fs.symlinkSync("../../a", join(modules, "top"));
      fs.symlinkSync("ordinary", join(scoped, "internal"));
      fs.symlinkSync("missing", join(scoped, "broken"));
      const mount = { path, target: modules };
      cmd = { ...cmd, readOnlyLinks: [mount] };
      const topology = (yield* freeze(root, mount)).fingerprint;
      const before = missingLauncher ? null : yield* key();
      fs.unlinkSync(core);
      fs.symlinkSync("../../../b", core);
      const image = yield* freeze(root, mount);
      expect(image.fingerprint).not.toBe(topology);
      if (before) expect(yield* key()).not.toBe(before);

      const tree = join(root, "view");
      for (const dir of ["workspaces/a", "workspaces/b"]) {
        fs.mkdirSync(join(tree, dir), { recursive: true });
      }
      yield* install(tree, [image]);
      const mounted = join(tree, path);
      expect(fs.realpathSync(join(mounted, "@demo/core"))).toBe(join(tree, "workspaces/b"));
      expect(fs.realpathSync(join(mounted, "top"))).toBe(join(tree, "workspaces/a"));
      expect(fs.realpathSync(join(mounted, "@demo/internal"))).toBe(
        join(mounted, "@demo/ordinary"),
      );
      expect(fs.readlinkSync(join(mounted, "@demo/broken"))).toBe("missing");
      expect(fs.realpathSync(join(mounted, "@other"))).toBe(join(mounted, "@other"));
    }),
  ));

test("tool, package and unlocked dependency contents invalidate execution identity", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const target = join(root, "types");
      fs.mkdirSync(target);
      const types = join(target, "input.d.ts");
      fs.writeFileSync(types, "type T = string");
      cmd = { ...cmd, readOnlyLinks: [{ path: "types", target }] };
      if (missingLauncher) {
        expect(yield* Effect.flip(key())).toBeInstanceOf(SandboxUnavailableError);
        return;
      }
      const initial = yield* key();
      expect(Schema.is(Identity)(initial)).toBe(true);
      expect(yield* key()).toBe(initial);
      fs.writeFileSync(types, "type T = number");
      const changed = yield* key();
      expect(changed).not.toBe(initial);
      fs.writeFileSync(metadata, '{"version":"2"}');
      const upgraded = yield* key();
      expect(upgraded).not.toBe(changed);
      fs.writeFileSync(entry, "console.log(2)");
      expect(yield* key()).not.toBe(upgraded);
    }),
  ));

test("a symlink cannot substitute mise for the requested tool", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const mise = join(root, "mise");
      const alias = join(root, "checker");
      fs.writeFileSync(mise, "#!/bin/sh\nexit 0", { mode: 0o755 });
      fs.symlinkSync("mise", alias);
      const error = yield* Effect.flip(
        prepare(yield* captureHead(root), { ...cmd, argv: [alias, "--version"] }),
      );
      expect(error.message).toMatch(/missing tool/i);
    }),
  ));

test("dependency links expose only validated directories without shadowing inputs", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        fs.writeFileSync(join(root, "source"), "original");
        const head = yield* captureHead(root);
        const source = yield* head.file.evaluate(
          { get: () => Effect.die("Unexpected read") },
          "source",
        );
        if (!source) return yield* Effect.die("Missing source");
        const target = join(root, "deps");
        fs.mkdirSync(target);
        fs.writeFileSync(join(target, "entry"), "package");
        fs.symlinkSync(tmpdir(), join(root, "outside"));
        const link = { path: "node_modules", target };
        const input = { ...cmd, files: [{ path: "source", entry: source }], readOnlyLinks: [link] };
        const verified = yield* dependencies(head, yield* validateScope(head, input));
        const view = yield* materialize(head, verified);
        expect(fs.readFileSync(join(view.cwd, "node_modules/entry"), "utf8")).toBe("package");
        for (const bad of [
          { ...link, target: root },
          { ...link, target: join(root, "source") },
          { ...link, target: join(root, "outside") },
          { ...link, path: "../escape" },
          { ...link, path: "source" },
        ]) {
          const error = yield* Effect.flip(prepare(head, { ...input, readOnlyLinks: [bad] }));
          expect(error).toBeInstanceOf(SandboxInvalidError);
        }
      }),
    ),
  ));

test("Vitest writes during execution leave the staged installation and reuse key intact", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const service = yield* SandboxService;
      const modules = join(root, "node_modules");
      const cache = join(modules, ".vite/vitest");
      fs.writeFileSync(
        entry,
        'console.log(require("fs").readdirSync("node_modules").sort().join(","))',
      );
      for (const dir of [".cache", ".turbo", ".vitest", ".parcel-cache"])
        fs.mkdirSync(join(modules, dir));
      const packageDir = join(modules, "checker");
      for (let i = 0; i < 1024; i++) fs.writeFileSync(join(packageDir, "f" + i), "");
      fs.writeFileSync(join(modules, ".eslintcache"), "");
      fs.writeFileSync(join(modules, "app.tsbuildinfo"), "");
      const ready = yield* service.prepare(yield* captureHead(root), cmd);
      const tracer = Tracer.make({
        span(options) {
          if (options.name === "tenet.sandbox.execute") {
            fs.mkdirSync(cache, { recursive: true });
            fs.writeFileSync(join(cache, "results.json"), "{}");
          }
          return Tracer.nativeTracer.span(options);
        },
      });
      const result = yield* ready.run().pipe(Effect.withTracer(tracer));
      expect(result.stdout.trim()).toBe(".bin,checker");
      expect(fs.existsSync(join(cache, "results.json"))).toBe(true);
      expect(yield* key()).toBe(ready.identity);
      fs.writeFileSync(join(cache, "results.json"), '{"success":true}');
      expect((yield* ready.run()).code).toBe(0);
      fs.writeFileSync(metadata, '{"name":"changed"}');
      expect(yield* Effect.flip(ready.run())).toBeInstanceOf(ChangedIdentityError);
    }).pipe(Effect.provide(SandboxLive)),
  ));

test("persisted native hits skip staging, preflight and execution across sandbox sessions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const memos = new Map<K.Digest, K.Memo>();
        const cache: K.PersistenceAdapter = {
          load: (key) => Effect.succeed(memos.get(key)),
          replace: (key, memo) => Effect.sync(() => void memos.set(key, memo)),
          dependents: () => Effect.succeed([]),
        };
        fs.symlinkSync(entry, join(root, "node_modules/.bin/tsc"));
        fs.writeFileSync(entry, 'if (process.argv[2] === "--version") console.log("1.0.0")');
        fs.writeFileSync(
          join(root, "tenet.toml"),
          'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"',
        );
        const check = Effect.fnUntraced(function* (text: string, reused: boolean) {
          const overlay = [{ path: "main.ts", text }];
          const project = yield* C.openProject({ root, base: null, cache, overlay }, standards);
          const inventory = yield* C.compile(project, "all", "mechanical");
          const items = inventory.items.filter((item) => item.clause.endsWith("#tsc"));
          const spans = new Set<string>();
          const tracer = Tracer.make({
            span(options) {
              spans.add(options.name);
              return Tracer.nativeTracer.span(options);
            },
          });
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
            expect(spans.has("tenet.sandbox." + step), step).toBe(!reused);
        });
        yield* check("export {}", false);
        yield* check("export {}", true);
        yield* check("export const x = 1", false);
      }),
    ),
  ));

test("generated inputs reach tsc while oxfmt checks only authored files", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const config =
          'version = 1\n[pack]\nuse = ["typescript@1"]\n[policy]\nprofile = "strict"\n[roles]\ngenerated = ["schema.ts"]\n';
        fs.writeFileSync(join(root, "tenet.toml"), config);
        fs.writeFileSync(join(root, "package.json"), "{}\n");
        for (const name of ["routeTree.gen.ts", "schema.ts"])
          fs.writeFileSync(join(root, name), "export const x=1");
        fs.writeFileSync(join(root, "app.ts"), "export const y = 1;\n");
        const project = yield* C.openProject(
          { root, base: null, cache: null, overlay: [] },
          standards,
        );
        const { items } = yield* C.compile(project, "all", "mechanical");
        const { head } = project;
        const get: K.Reader["get"] = (q, input) =>
          Effect.map(head.runtime.run(q, input), (t) => t.value);
        const plans = yield* Effect.forEach(
          items.filter((i) => i.binding.kind === "native"),
          (item) => analyzers.plan({ ...head, read: { get } }, item),
        );
        const tsc = plans.find((p) => p.argv[0] === "tsc");
        expect(tsc?.files).toContain("routeTree.gen.ts");
        expect(tsc?.files).toContain("schema.ts");
        const fmt = plans.find((p) => p.argv[0] === "oxfmt");
        if (!fmt) throw new Error("Missing formatter");
        const bin = join(import.meta.dir, "../../../node_modules/.bin/oxfmt");
        const check = () =>
          Bun.spawnSync([process.execPath, bin, ...fmt.argv.slice(1)], { cwd: root });
        const clean = check();
        expect(clean.exitCode, clean.stdout.toString() + clean.stderr.toString()).toBe(0);
        fs.writeFileSync(join(root, "app.ts"), "export const y=1");
        const bad = check();
        expect(bad.exitCode).toBe(1);
        expect(bad.stdout.toString().trim()).toBe("app.ts");
      }),
    ),
  ));
