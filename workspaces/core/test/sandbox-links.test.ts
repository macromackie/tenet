import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import {
  type Command,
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
      for (const dir of [
        "workspaces/a",
        "workspaces/b",
        path + "/@demo/ordinary",
        path + "/@other",
      ]) {
        fs.mkdirSync(join(root, dir), { recursive: true });
      }
      fs.symlinkSync("../../../a", core);
      fs.symlinkSync("../../a", join(modules, "top"));
      fs.symlinkSync("ordinary", join(scoped, "internal"));
      fs.symlinkSync("missing", join(scoped, "broken"));
      cmd = { ...cmd, readOnlyLinks: [{ path, target: modules }] };
      const mount = { path, target: modules };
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
