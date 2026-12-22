import { scoped } from "../fixture.ts";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Latch } from "effect";
import { freeze, rebase } from "../../src/sandbox/installation.ts";
import { manifestIndex, validateScope } from "../../src/sandbox/manifest.ts";
import { materializations } from "../../src/sandbox/materialize.ts";
import { capture, type Snapshot } from "../../src/snapshot/index.ts";
import {
  ChangedIdentityError,
  defaults,
  SandboxLive,
  SandboxService,
  type Command,
} from "../../src/sandbox/index.ts";
import { temporary } from "../../src/sandbox/links.ts";

function command(root: string, view: Snapshot, name: string): Command {
  const path = "src/" + name;
  const entry = view.file(path);
  if (!entry) throw new Error(path);
  const script = `
    echo "$HOME"
    pwd
    ls node_modules/alias/group/workspace/
    cd node_modules/pkg && pwd -P && cat data
    echo edit > data
  `;
  return {
    projectRoot: root,
    readOnlyLinks: [{ path: "node_modules", target: join(root, "node_modules") }],
    limits: defaults,
    argv: ["/bin/sh", "-c", script],
    files: [{ path, entry }],
    cwd: ".",
  };
}

test("installation staging and frozen source reads can each wait for the other to start", () =>
  scoped(function* () {
    const scope = yield* Effect.scope;
    const root = yield* temporary();
    const target = join(root, "node_modules");
    mkdirSync(target);
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/a"), "source");
    writeFileSync(join(target, "dep"), "installed");
    const snapshot = (yield* capture(root, null)).head;
    const reading = yield* Latch.make();
    const staging = yield* Latch.make();
    const view: Snapshot = {
      ...snapshot,
      bytes: (hash) =>
        reading.open.pipe(Effect.andThen(staging.await), Effect.andThen(snapshot.bytes(hash))),
    };
    const commandA = yield* validateScope(view, command(root, view, "a"));
    const { digest } = yield* manifestIndex(view, commandA.files);
    const scan = yield* freeze(root, target, true, scope);
    const image = rebase(scan, { path: "node_modules", target });
    const directory = staging.open.pipe(
      Effect.andThen(reading.await),
      Effect.andThen(image.directory),
    );
    const stage = materializations(scope)(view, commandA, [{ ...image, directory }], digest, true);
    const { tree } = yield* stage.pipe(Effect.timeout(2000));
    expect(yield* Effect.promise(() => Bun.file(join(tree, "src/a")).text())).toBe("source");
    expect(yield* Effect.promise(() => Bun.file(join(tree, "node_modules/dep")).text())).toBe(
      "installed",
    );
  }));

const exercise = Effect.fnUntraced(function* (root: string) {
  const service = yield* SandboxService;
  const view = (yield* capture(root, null)).head;
  const first = yield* service.prepare(view, command(root, view, "a"));
  const second = yield* service.prepare(view, command(root, view, "b"));
  expect(first.identity).not.toBe(second.identity);
  const [a, b] = yield* Effect.all([first.run(), second.run()], { concurrency: 2 });
  const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes).trim().split("\n");
  const [scratch, repo, source, pkg, value] = read(a.stdout.bytes);
  if (!pkg || !scratch || !repo) throw new Error("Missing sandbox paths");
  const other = read(b.stdout.bytes);
  expect(a.code).not.toBe(0);
  expect(b.code).not.toBe(0);
  expect([source, value]).toEqual(["a", "original"]);
  expect(other.slice(2)).toEqual(["b", pkg, "original"]);
  expect(scratch).not.toBe(other[0]);
  expect(repo).not.toBe(other[1]);
  expect(pkg.startsWith(root)).toBe(false);
  expect(existsSync(pkg)).toBe(true);
  expect(existsSync(repo) || existsSync(scratch)).toBe(false);
  writeFileSync(join(root, "node_modules/pkg/data"), "mutated");
  expect(yield* Effect.flip(first.validate())).toBeInstanceOf(ChangedIdentityError);
  expect(yield* Effect.flip(second.run())).toBeInstanceOf(ChangedIdentityError);
  return pkg;
});

test("uncached commands share frozen packages and isolate workspace links and scratch until cleanup", () =>
  scoped(function* () {
    const root = yield* temporary();
    mkdirSync(join(root, "src"));
    for (const name of ["a", "b"]) writeFileSync(join(root, "src", name), name);
    mkdirSync(join(root, "node_modules/pkg"), { recursive: true });
    writeFileSync(join(root, "node_modules/pkg/data"), "original");
    mkdirSync(join(root, "node_modules/group"));
    mkdirSync(join(root, "node_modules/alias"));
    symlinkSync("../group", join(root, "node_modules/alias/group"));
    symlinkSync("../../src", join(root, "node_modules/group/workspace"));
    const pkg = yield* exercise(root).pipe(Effect.provide(SandboxLive));
    expect(existsSync(pkg)).toBe(false);
  }));

test("distinct commands share an identical sealed input tree and get private scratch", () =>
  scoped(function* () {
    const root = yield* temporary();
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/a"), "original");
    const view = (yield* capture(root, null)).head;
    const repo = yield* Effect.gen(function* () {
      const service = yield* SandboxService;
      const files = command(root, view, "a").files;
      const script = 'pwd; echo "$HOME"; echo "$1" > "$HOME/out"; cat "$HOME/out"; echo edit > a';
      const prepare = (id: string) =>
        service.prepare(view, {
          files,
          cwd: "src",
          argv: ["/bin/sh", "-c", script, "check", id],
          limits: defaults,
        });
      const first = yield* prepare("one");
      const second = yield* prepare("two");
      expect(first.identity).not.toBe(second.identity);
      const [a, b] = yield* Effect.all([first.run(), second.run()], { concurrency: 2 });
      const lines = (data: Uint8Array) => new TextDecoder().decode(data).trim().split("\n");
      const [path, home, output] = lines(a.stdout.bytes);
      const [other, scratch, result] = lines(b.stdout.bytes);
      if (!path || !home || !scratch) throw new Error("Missing staged paths");
      expect(other).toBe(path);
      expect(home).not.toBe(scratch);
      expect([output, result]).toEqual(["one", "two"]);
      expect([a.code, b.code]).not.toContain(0);
      expect(existsSync(home) || existsSync(scratch)).toBe(false);
      expect(existsSync(path)).toBe(true);
      return path;
    }).pipe(Effect.provide(SandboxLive));
    expect(existsSync(repo)).toBe(false);
  }));
