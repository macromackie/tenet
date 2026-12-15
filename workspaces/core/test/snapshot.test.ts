import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit, Fiber, Layer, Schedule, Schema, type Scope } from "effect";
import * as K from "../src/kernel/index.ts";
import * as S from "../src/snapshot/index.ts";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-capture-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

function write(path: string, data: string, mode = 0o644) {
  fs.mkdirSync(join(root, path, ".."), { recursive: true });
  fs.writeFileSync(join(root, path), data, { mode });
}

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}

function commit(message: string) {
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-qm", message);
}

function* text(view: S.Snapshot, path: string) {
  const rt = yield* K.createRuntime(null, 1);
  const { value } = yield* rt.run(view.file, path);
  if (!value) return null;
  const data = yield* view.bytes(value.hash);
  const result = new TextDecoder().decode(data);
  data.fill(0);
  return result;
}

check("merge base includes branch work and every visible working-tree change", function* () {
  git("init", "-q", "-b", "main");
  for (const path of ["staged", "unstaged", "old", "deleted"]) write(path, path);
  write(".gitignore", "ignored\n");
  commit("base");
  git("branch", "feature");
  write("main-only", "diverged");
  commit("main advances");
  git("switch", "feature");
  write("committed", "branch");
  commit("branch work");
  git("mv", "old", "renamed");
  write("renamed", "edited after staging");
  write("staged", "index");
  git("add", "staged");
  write(".gitignore", "ignored\nunstaged\n");
  write("unstaged", "still tracked");
  fs.rmSync(join(root, "deleted"));
  write("untracked\nfile", "new");
  write("ignored", "hidden");
  write(".tenet/index", "private");
  const rev = yield* S.capture(root, "main");
  expect(rev.baseSha).toBe(git("merge-base", "main", "HEAD"));
  expect(rev.changes).toEqual([
    { kind: "edit", path: ".gitignore" },
    { kind: "add", path: "committed" },
    { kind: "delete", path: "deleted" },
    { kind: "rename", from: "old", path: "renamed" },
    { kind: "edit", path: "staged" },
    { kind: "edit", path: "unstaged" },
    { kind: "add", path: "untracked\nfile" },
  ]);
  expect(yield* text(rev.base, "deleted")).toBe("deleted");
  expect(yield* text(rev.head, "staged")).toBe("index");
  const current = yield* S.capture(root, null);
  expect(yield* text(current.base, "committed")).toBe("branch");
  expect(current.head.id).toBe(rev.head.id);
  expect(yield* Effect.flip(S.capture(root, "missing-ref"))).toBeInstanceOf(
    S.SnapshotNotFoundError,
  );
});

check("virtual edits and retrieved bytes leave the original, host and base intact", function* () {
  write("edit", "before", 0o755);
  write("gone", "delete");
  fs.symlinkSync("edit", join(root, "link"));
  const rev = yield* S.capture(root, null);
  const next = yield* S.overlay(rev, [
    { path: "new//./future.ts", text: "" },
    { path: "edit", text: "after" },
    { path: "gone", text: null },
    { path: "missing", text: null },
  ]);
  expect(next.base.id).toBe(rev.base.id);
  expect(next.head.id).not.toBe(rev.head.id);
  expect(yield* text(next.head, "new/future.ts")).toBe("");
  expect(yield* text(next.head, "edit")).toBe("after");
  expect(yield* text(next.head, "gone")).toBeNull();
  const rt = yield* K.createRuntime(null, 1);
  expect((yield* rt.run(next.head.file, "edit")).value?.mode).toBe("executable");
  expect((yield* rt.run(next.head.file, "link")).value?.mode).toBe("symlink");
  expect((yield* rt.run(next.head.list, ".")).value).toEqual(["edit", "link", "new"]);
  expect((yield* rt.run(next.head.exists, "new")).value).toBe(true);
  yield* rt.close();
  expect(yield* Effect.flip(S.bind(next.head, rt))).toBeInstanceOf(S.SnapshotInvalidError);
  expect(yield* S.changedSince(root, rev.head)).toBe(false);
  expect(yield* S.changedSince(root, next.head)).toBe(false);
  write("edit", "host change");
  expect(yield* S.changedSince(root, next.head)).toBe(true);
  expect(yield* text(rev.head, "./edit")).toBe("before");
  expect(yield* text(rev.head, "edit")).toBe("before");
  expect(fs.existsSync(join(root, ".git"))).toBe(false);
  expect(yield* Effect.flip(S.capture(root, "HEAD"))).toBeInstanceOf(S.SnapshotNotFoundError);
});

function* inventory(view: S.Snapshot) {
  const rt = yield* K.createRuntime(null, 2);
  yield* S.bind(view, rt);
  const query: K.Query<null, readonly string[], S.SnapshotError | K.KernelError> = {
    name: "inventory",
    kind: "derived",
    version: 1,
    input: K.decodeSchema(Schema.Null),
    output: view.list.output,
    evaluate: (reader) =>
      Effect.gen(function* () {
        yield* reader.get(view.exists, "src/a.ts");
        yield* reader.get(view.list, "src");
        return yield* reader.get(view.glob, "**/*.ts");
      }),
  };
  return yield* rt.run(query, null);
}

check("absence, empty directories and empty globs are fingerprinted dependencies", function* () {
  const rev = yield* S.capture(root, null);
  const before = yield* inventory(rev.head);
  const { head } = yield* S.overlay(rev, [
    { path: "src/z.ts", text: "" },
    { path: "src/a.ts", text: "" },
  ]);
  const after = yield* inventory(head);
  expect(before.value).toEqual([]);
  expect(after.value).toEqual(["src/a.ts", "src/z.ts"]);
  expect(before.deps).toHaveLength(3);
  for (const { key, hash } of before.deps) {
    const current = after.deps.find((dep) => dep.key.name === key.name);
    expect(current).toBeDefined();
    expect(current?.hash).not.toBe(hash);
  }
});

check("paths cannot escape, alias another edit or traverse a symlink", function* () {
  const rev = yield* S.capture(root, null);
  for (const path of [".", "/absolute", "x/../y", "x\0bad", "C:\\x", ".git/config", ".tenet/run"]) {
    expect(yield* Effect.flip(rev.head.file.input(path))).toBeInstanceOf(K.QueryInvalidError);
    expect(yield* Effect.flip(S.overlay(rev, [{ path, text: "" }]))).toBeInstanceOf(
      S.SnapshotInvalidError,
    );
  }
  const edits = [
    { path: "x", text: "" },
    { path: "./x", text: null },
  ];
  expect(yield* Effect.flip(S.overlay(rev, edits))).toBeInstanceOf(S.SnapshotInvalidError);
  fs.symlinkSync("../outside", join(root, "escape"));
  expect(yield* Effect.flip(S.capture(root, null))).toBeInstanceOf(S.SnapshotInvalidError);
});

check("malformed entries, changes, overlays and cached memberships fail decoding", function* () {
  const head = yield* S.captureHead(root);
  for (const entry of [
    { hash: "bad", mode: "file" },
    { hash: head.id, mode: "invalid" },
  ]) {
    expect(Schema.is(S.Entry)(entry)).toBe(false);
    expect(yield* Effect.flip(head.file.output(entry))).toBeInstanceOf(K.QueryInvalidError);
  }
  expect(Schema.is(S.Change)({ kind: "rename", path: "new" })).toBe(false);
  expect(Schema.is(S.Change)({ kind: "add", path: "x", from: "y" })).toBe(false);
  expect(Schema.is(S.SnapshotOverlay)([{ path: "x", text: 1 }])).toBe(false);
  expect(yield* Effect.flip(head.list.output(["b", "a"]))).toBeInstanceOf(K.QueryInvalidError);
  expect(yield* Effect.flip(head.glob.output(["a", "a"]))).toBeInstanceOf(K.QueryInvalidError);
  expect(yield* Effect.flip(head.exists.output("true"))).toBeInstanceOf(K.QueryInvalidError);
  expect(yield* Effect.flip(head.bytes(head.id))).toBeInstanceOf(S.SnapshotMissingBlobError);
});

check("current capture keeps Git membership even with missing history", function* () {
  git("init", "-q");
  write("tracked", "committed");
  commit("base");
  write("tracked", "current");
  write(".gitignore", "tracked\nignored");
  write("ignored", "skip");
  write("new", "visible");
  write(".git/HEAD", "a".repeat(40) + "\n");
  const head = yield* S.captureHead(root);
  expect(yield* text(head, "tracked")).toBe("current");
  expect(yield* text(head, "new")).toBe("visible");
  expect(yield* text(head, "ignored")).toBeNull();
  write(".git/HEAD", "broken");
  expect(yield* Effect.flip(S.captureHead(root))).toBeInstanceOf(S.SnapshotGitError);
});

check("unversioned POSIX classes, escapes and negations agree with Git", function* () {
  write(
    ".gitignore",
    `[[:digit:]].ts
[[:alpha:]]-x.ts
a[[:alnum:]_].ts
b[[:space:]].ts
src/[![:digit:]].ts
!src/a.ts
\\!literal.ts
x{a,b}.ts
/only.ts`,
  );
  const names = "1|A-x|a3|a_|b |!literal|x{a,b}|only|src/z|src/a|src/only|2a|xa";
  for (const name of names.split("|")) write(name + ".ts", "");
  const before = (yield* inventory(yield* S.captureHead(root))).value;
  expect(before).toEqual(["2a.ts", "src/a.ts", "src/only.ts", "xa.ts"]);
  git("init", "-q");
  expect((yield* inventory(yield* S.captureHead(root))).value).toEqual(before);
});

check("invalid ignore rules and missing roots never yield empty snapshots", function* () {
  write(".gitignore", "[[:unknown:]].ts");
  expect(yield* Effect.flip(S.captureHead(root))).toBeInstanceOf(S.SnapshotInvalidError);
  expect(yield* Effect.flip(S.captureHead(join(root, "gone")))).toBeInstanceOf(
    S.SnapshotNotFoundError,
  );
  expect(yield* Effect.flip(S.captureHead("bad\0root"))).toBeInstanceOf(S.SnapshotIoError);
});

test("nested rules work without Git or temporary writes", () => {
  write(".gitignore", "# ignore\n*.log\n/out/\n**/tmp/*.js\n!keep.log\n\\#local\n");
  write("src/.gitignore", "!ok.log\n/keep.log\n");
  const files =
    "out/a.ts src/out/a.ts src/tmp/a.js src/ok.log src/keep.log src/debug.log keep.log #local src/.git/config src/node_modules/mod.ts .tenet/data";
  for (const file of files.split(" ")) write(file, "");
  const before = fs.readdirSync(root, { recursive: true });
  const time = fs.statSync(root, { bigint: true }).mtimeNs;
  const child = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      `
    import {Effect} from "effect";
    import {capture} from "./index.ts";
    const rev = await Effect.runPromise(capture(process.env.TMPDIR, null));
    console.log(JSON.stringify(rev.changes.map(c => c.path)))`,
    ],
    { cwd: join(import.meta.dir, "../src/snapshot"), env: { PATH: "", TMPDIR: root } },
  );
  expect(child.stderr.toString()).toBe("");
  expect(child.exitCode).toBe(0);
  const visible = [".gitignore", "keep.log", "src/.gitignore", "src/ok.log", "src/out/a.ts"];
  expect(child.stdout.toString().trim()).toBe(JSON.stringify(visible));
  expect(fs.readdirSync(root, { recursive: true }).sort()).toEqual(before.sort());
  expect(fs.statSync(root, { bigint: true }).mtimeNs).toBe(time);
});

check("interruption reaps the running Git child before returning", function* () {
  fs.mkdirSync(join(root, ".git"));
  write("git", "#!/bin/sh\necho $$ > temp && /bin/mv temp pid\nexec /bin/sleep 10\n", 0o755);
  const setPath = (PATH: string) => Effect.sync(() => Object.assign(process.env, { PATH }));
  const previous = process.env.PATH ?? "";
  yield* Effect.acquireRelease(setPath(root), () => setPath(previous));
  const fiber = yield* Effect.forkScoped(S.captureHead(root));
  const pidFile = Bun.file(join(root, "pid"));
  const pid = yield* Effect.tryPromise(() => pidFile.text()).pipe(
    Effect.retry(Schedule.spaced("10 millis")),
    Effect.timeout("2 seconds"),
  );
  yield* Fiber.interrupt(fiber);
  expect(Exit.hasInterrupts(yield* Fiber.await(fiber))).toBe(true);
  expect(() => process.kill(Number(pid), 0)).toThrow(/ESRCH|No such process/i);
});

check("injected snapshots trace repository, path, mode and failure", function* () {
  write("item", "captured");
  const spans: K.SpanRecord[] = [];
  yield* Effect.gen(function* () {
    const rev = yield* S.capture(root, null);
    const read = S.SnapshotService.use((view) => Effect.gen(() => text(view, "item")));
    expect(yield* read.pipe(Effect.provide(Layer.succeed(S.SnapshotService, rev.head)))).toBe(
      "captured",
    );
    yield* Effect.flip(rev.head.bytes(rev.head.id));
  }).pipe(Effect.provide(K.makeJsonlTracerLayer((span) => spans.push(span))));
  const span = (op: string) => spans.find((s) => s.name === "tenet.snapshot." + op);
  expect(span("capture")?.attributes.repo).toBe(root);
  expect(span("file")?.attributes).toMatchObject({ repo: root, path: "item", mode: "file" });
  expect(spans.some((s) => s.errorTag === "SnapshotMissingBlobError")).toBe(true);
});
