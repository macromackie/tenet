import * as S from "../../src/snapshot/index.ts";
import { test, expect, afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { Effect, type Scope } from "effect";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-foundation-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function write(path: string, text: string | Uint8Array) {
  const name = join(root, path);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, text);
}
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}
function git(...args: string[]) {
  const cmd = Bun.spawnSync(
    [
      "git",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd: root },
  );
  expect(cmd.exitCode, cmd.stderr.toString()).toBe(0);
  return cmd.stdout.toString().trim();
}
function commit() {
  git("add", "-A");
  git("commit", "--no-gpg-sign", "-qm", "fixture");
  return git("rev-parse", "HEAD");
}

import { chmodSync, renameSync } from "node:fs";
function apply(before: S.Manifest, changes: readonly S.Change[], inverse = false) {
  const entries = new Map(before.members.map((m) => [m.path, m]));
  for (const c of changes) {
    const old = inverse ? c.after : c.before;
    if (!old) continue;
    expect(entries.get(old.path)).toEqual(old);
    entries.delete(old.path);
  }
  for (const c of changes) {
    const next = inverse ? c.before : c.after;
    if (!next) continue;
    expect(entries.has(next.path)).toBe(false);
    entries.set(next.path, next);
  }
  return [...entries.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
}
function verify(before: S.Snapshot, after: S.Snapshot, hints: S.RenameHint[] = []) {
  const changes = S.diff(before.manifest, after.manifest, hints);
  expect(apply(before.manifest, changes)).toEqual([...after.manifest.members]);
  expect(apply(after.manifest, changes, true)).toEqual([...before.manifest.members]);
  return changes;
}
function reader(a: S.Snapshot, b: S.Snapshot): S.SideBytes {
  return (hash) => a.bytes(hash).pipe(Effect.catch(() => b.bytes(hash)));
}
scenario(
  "two dirty runs at the same HEAD preserve their original line endings after a third edit",
  function* () {
    git("init", "-q");
    write("x", "committed");
    commit();
    write("x", "one\r\ntwo");
    const a = yield* S.capture(root, null);
    write("x", "one\r\nthree\rfour\n");
    const b = yield* S.capture(root, null);
    write("x", "live text");
    expect(a.headSha).toBe(b.headSha);
    const [edit] = verify(a.head, b.head);
    if (!edit) return yield* Effect.die("No change");
    expect(edit.kind).toBe("edit");
    const read = reader(a.head, b.head);
    const page = yield* S.hunks(edit, read, null);
    expect(page.lines.map((l) => [l.op, l.text, l.eol, l.old, l.new])).toEqual([
      [" ", "one", "crlf", 1, 1],
      ["-", "two", "none", 2, null],
      ["+", "three", "cr", null, 2],
      ["+", "four", "lf", null, 3],
    ]);
    const missing = yield* S.hunks(edit, a.head.bytes, null);
    expect(missing.kind).toBe("missing");
    expect(missing.gaps).not.toHaveLength(0);
    expect((yield* S.hunks(edit, () => Effect.succeed(new Uint8Array()), null)).kind).toBe(
      "missing",
    );
  },
);
scenario(
  "mode-only edits, case moves, ambiguous copies and edited provenance are reversible",
  function* () {
    for (const path of ["a", "b"]) write(path, "duplicate");
    write("case", "unique");
    write("old", "old");
    write("mode", "mode");
    const before = (yield* S.capture(root, null)).head;
    for (const path of ["a", "b", "old"]) rmSync(join(root, path));
    renameSync(join(root, "case"), join(root, "CASE"));
    chmodSync(join(root, "mode"), 0o755);
    write("copy", "duplicate");
    write("next", "edited");
    const after = (yield* S.capture(root, null)).head;
    const plain = verify(before, after);
    expect(plain.map((c) => c.kind)).toEqual([
      "rename",
      "delete",
      "delete",
      "add",
      "edit",
      "add",
      "delete",
    ]);
    expect(plain[0]?.match).toBe("exact");
    const hints = [{ from: "old", to: "next" }];
    expect(verify(before, after, hints).find((c) => c.after?.path === "next")?.match).toBe("hint");
    expect(verify(before, after, [...hints, ...hints])).toEqual(plain);
  },
);
scenario("binary files, paging and declared absent members survive diff and inverse", function* () {
  const before = (yield* S.capture(root, null)).head;
  write("a", new Uint8Array([0, 255]));
  write("b", "line\n".repeat(1041));
  const after = (yield* S.captureGenerated(yield* S.capture(root, null), ["out.ts"])).head;
  const [binary, large] = verify(before, after);
  if (!binary || !large) return yield* Effect.die("Missing changes");
  expect((yield* S.hunks(binary, after.bytes, null)).kind).toBe("binary");
  let page = yield* S.hunks(large, after.bytes, null);
  let count = page.lines.length;
  expect(page.next).toBeTruthy();
  expect(yield* Effect.flip(S.hunks(binary, after.bytes, page.next))).toBeInstanceOf(
    S.SnapshotInvalidError,
  );
  while (page.next) {
    page = yield* S.hunks(large, after.bytes, page.next);
    count += page.lines.length;
  }
  expect(count).toBe(1041);
});

scenario("mode markers and lane transitions leave file provenance visible", function* () {
  git("init", "-q");
  write("worker.ts", "export const n=1");
  const ordinary = yield* S.capture(root, null);
  const aux = yield* S.captureGenerated(ordinary, ["worker.ts"]);
  expect(
    verify(ordinary.head, aux.head)
      .map((change) => change.kind)
      .sort(),
  ).toEqual(["add", "delete"]);
  chmodSync(join(root, "worker.ts"), 0o755);
  const next = yield* S.capture(root, null);
  const [mode] = verify(ordinary.head, next.head);
  if (!mode) return yield* Effect.die("Missing mode change");
  const page = yield* S.hunks(mode, next.head.bytes, null);
  expect(page.lines[0]).toMatchObject({ old: null, new: null });
  expect(page.lines[0]?.text).toContain("executable");
});
