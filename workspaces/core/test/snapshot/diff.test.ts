import { gitScenario, scenario } from "../fixture.ts";
import * as S from "../../src/snapshot/index.ts";
import { expect } from "bun:test";
import { rmSync, chmodSync, renameSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";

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
gitScenario(
  "two dirty runs at the same HEAD preserve their original line endings after a third edit",
  function* ({ root, write, commit }) {
    yield* write("x", "committed");
    yield* commit();
    yield* write("x", "one\r\ntwo");
    const a = yield* S.capture(root, null);
    yield* write("x", "one\r\nthree\rfour\n");
    const b = yield* S.capture(root, null);
    yield* write("x", "live text");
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
    expect((yield* S.hunks.compute(edit, a.head.bytes)).counts).toEqual({
      added: null,
      deleted: null,
    });
    expect(missing.gaps).not.toHaveLength(0);
    expect((yield* S.hunks(edit, () => Effect.succeed(new Uint8Array()), null)).kind).toBe(
      "missing",
    );
  },
);
scenario(
  "mode-only edits, case moves, ambiguous copies and edited provenance are reversible",
  function* ({ root, write }) {
    for (const path of ["a", "b"]) yield* write(path, "duplicate");
    yield* write("case", "unique");
    yield* write("old", "old");
    yield* write("mode", "mode");
    const before = (yield* S.capture(root, null)).head;
    for (const path of ["a", "b", "old"]) rmSync(join(root, path));
    renameSync(join(root, "case"), join(root, "CASE"));
    chmodSync(join(root, "mode"), 0o755);
    yield* write("copy", "duplicate");
    yield* write("next", "edited");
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
scenario(
  "binary files, paging and declared absent members survive diff and inverse",
  function* ({ root, write }) {
    const before = (yield* S.capture(root, null)).head;
    yield* write("a", new Uint8Array([0, 255]));
    yield* write("b", "line\n".repeat(1041));
    const after = (yield* S.captureGenerated(yield* S.capture(root, null), ["out.ts"])).head;
    const [binary, large] = verify(before, after);
    if (!binary || !large) return yield* Effect.die("Missing changes");
    expect((yield* S.hunks(binary, after.bytes, null)).kind).toBe("binary");
    expect((yield* S.hunks.compute(binary, after.bytes)).counts).toEqual({
      added: null,
      deleted: null,
    });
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
  },
);

gitScenario(
  "mode markers and lane transitions leave file provenance visible",
  function* ({ root, write }) {
    yield* write("worker.ts", "export const n=1");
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
  },
);

scenario(
  "large replacements share one verified diff across pages and consumers",
  function* ({ root, write }) {
    const path = "large.txt";
    const count = 6000;
    yield* write(path, "old\n".repeat(count));
    const before = (yield* S.capture(root, null)).head;
    yield* write(path, "new\n".repeat(count));
    const after = (yield* S.capture(root, null)).head;
    const [edit] = verify(before, after);
    if (!edit) return yield* Effect.die("Missing edit");
    let reads = 0;
    const read: S.SideBytes = (id) => {
      reads++;
      return id === edit.before?.entry?.hash ? before.bytes(id) : after.bytes(id);
    };
    let page = yield* S.hunks(edit, read, null);
    const lines = [...page.lines];
    expect(page.next).toBe("200." + S.fingerprint(["hunks/2", edit, 200]));
    while (page.next) {
      page = yield* S.hunks(edit, read, page.next);
      lines.push(...page.lines);
    }
    const full = yield* S.hunks.compute(edit, read);
    expect(full.lines).toHaveLength(count * 2);
    expect(full.lines).toEqual(lines);
    expect(full.counts).toEqual({ added: count, deleted: count });
    expect(full.digest).toBe("b3:588f3edcfae56a0b10926388515b29348ab3b3bcb27791c36e5636e1b91cddaf");
    expect(S.fingerprint(lines)).toBe(full.digest);
    const expired = 2 * count;
    const token = expired + "." + S.fingerprint(["hunks/2", edit, expired]);
    expect(yield* Effect.flip(S.hunks(edit, read, token))).toBeInstanceOf(S.SnapshotInvalidError);
    expect(yield* S.hunks.compute(edit, read)).toBe(full);
    expect(reads).toBe(2);
  },
);

scenario(
  "replacement counts include repeated lines but annotations exclude old text",
  function* ({ root, write }) {
    yield* write("x", "old\n" + "shared\n".repeat(1100));
    const before = (yield* S.capture(root, null)).head;
    yield* write("x", "new start\n" + "shared\n".repeat(1099) + "new\r\n");
    const after = (yield* S.capture(root, null)).head;
    const [change] = verify(before, after);
    if (!change) return yield* Effect.die("Missing edit");
    const read = reader(before, after);
    const [a, b] = yield* Effect.all(
      [S.hunks.compute(change, read), S.hunks.compute(change, read)],
      { concurrency: 2 },
    );
    expect(a).toBe(b);
    expect(a.counts).toEqual({ added: 1101, deleted: 1101 });
    expect((yield* S.hunks(change, read, { added: true })).lines).toEqual([
      { op: "+", old: null, new: 1, text: "new start", eol: "lf" },
      { op: "+", old: null, new: 1101, text: "new", eol: "crlf" },
    ]);
  },
);
