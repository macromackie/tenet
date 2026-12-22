import { gitScenario, scenario, write } from "../fixture.ts";
import * as S from "../../src/snapshot/index.ts";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { Effect, Tracer } from "effect";

import { chmodSync, symlinkSync, truncateSync } from "node:fs";

scenario("capture retries one concurrent edit and rejects continued changes", function* (repo) {
  yield* repo.write("a.ts", "initial");
  function capture(continuous: boolean) {
    let scans = 0;
    const tracer = Tracer.make({
      span(options) {
        if (options.name === "tenet.snapshot.current") {
          scans++;
          if (scans === 2 || (continuous && scans === 4)) write(repo.root, "a.ts", "edit " + scans);
        }
        return Tracer.nativeTracer.span(options);
      },
    });
    return S.capture(repo.root, null).pipe(Effect.withTracer(tracer));
  }
  const stable = yield* capture(false);
  expect(yield* S.changedSince(stable)).toBeFalse();
  yield* repo.write("a.ts", "reset");
  expect(yield* Effect.flip(capture(true))).toBeInstanceOf(S.SnapshotInvalidError);
});

gitScenario("a generated edit between working views retries the entire capture", function* (repo) {
  yield* repo.write(".gitignore", "out/\n");
  yield* repo.write("tenet.toml", '[roles]\ngenerated=["out/code.ts"]');
  yield* repo.commit();
  let views = 0;
  const tracer = Tracer.make({
    span(options) {
      if (options.name === "tenet.snapshot.current" && ++views === 2)
        write(repo.root, "out/code.ts", "new");
      return Tracer.nativeTracer.span(options);
    },
  });
  const revision = yield* S.capture(repo.root, null).pipe(
    S.capture.withGenerated(() => Effect.succeed(["out/code.ts"])),
    Effect.withTracer(tracer),
  );
  expect(views).toBe(4);
  expect(revision.head.projectedFile("out/code.ts")?.hash).toBe(S.hashBytes(Buffer.from("new")));
  expect(yield* S.changedSince(revision)).toBeFalse();
  yield* repo.write("out/code.ts", "edit");
  expect(yield* S.changedSince(revision)).toBeTrue();
});

gitScenario(
  "Git captures the working bytes over staged changes and defends the frozen objects",
  function* ({ git, root, write, commit }) {
    yield* write("dir/a.ts", "first");
    const unborn = yield* S.capture(root, null);
    expect(unborn.changes.map((c) => c.kind)).toEqual(["add"]);
    const seed = yield* commit();
    yield* write("dir/a.ts", "second");
    yield* git("add", ".");
    yield* write("dir/a.ts", "third");
    yield* write("untracked", "fourth");
    yield* write(".tenet/v2/private", "excluded");
    const r = yield* S.capture(root, null);
    expect(r.headSha).toBe(seed);
    expect(r.head.list(".")).toEqual(["dir", "untracked"]);
    expect(r.head.list("dir")).toEqual(["dir/a.ts"]);
    expect(r.changes.map((c) => c.kind)).toEqual(["edit", "add"]);
    const hash = r.head.file("dir/a.ts")?.hash;
    if (!hash) return yield* Effect.die("Missing source");
    const bytes = yield* r.head.bytes(hash);
    bytes.fill(0);
    expect(new TextDecoder().decode(yield* r.head.bytes(hash))).toBe("third");
    expect(yield* S.changedSince(r)).toBe(false);
    yield* write("untracked", "fifth");
    expect(yield* S.changedSince(r)).toBe(true);
    const later = yield* commit();
    expect((yield* S.capture(root, seed)).baseSha).toBe(seed);
    expect((yield* S.captureSeed(root, seed, later))?.id).toBe(r.base.id);
    expect((yield* Effect.flip(S.captureSeed(root, later, seed))).message).toContain("ancestor");
    expect(yield* S.captureSeed(root, "a".repeat(40), seed)).toBeNull();
    expect(yield* Effect.flip(S.capture(root, "--help"))).toBeInstanceOf(S.SnapshotNotFoundError);
  },
);

gitScenario(
  "a seed retains its own path and mode when the base shares its bytes",
  function* ({ root, write, git, commit }) {
    const bytes = new Uint8Array([0, 255, 10, 13]);
    yield* write("old", bytes);
    const seed = yield* commit();
    const original = yield* S.capture(root, null);
    yield* git("mv", "old", "new");
    chmodSync(join(root, "new"), 0o755);
    const base = yield* commit();
    const revision = yield* S.capture(root, "HEAD");
    expect(revision.base.file("new")?.mode).toBe("executable");
    const read = yield* S.capture.reader(revision.base);
    read("new")?.fill(1);
    const history = yield* S.captureSeed(root, seed, base);
    expect(history?.manifest).toEqual(original.base.manifest);
    if (!history) return yield* Effect.die("Missing seed");
    expect((yield* S.capture.reader(history))("old")).toEqual(bytes);
  },
);

gitScenario(
  "declared absence, ignored bytes and tracked deletions retain independent provenance",
  function* ({ git, root, write, commit }) {
    yield* write(".gitignore", "out/\n");
    yield* write("tracked.ts", "tracked");
    yield* write("removed.ts", "removed");
    yield* commit();
    yield* git("rm", "-q", "removed.ts");
    const paths = ["out/code.ts", "tracked.ts", "removed.ts"];
    const r = yield* S.captureGenerated(yield* S.capture(root, null), paths);
    expect(r.head.id).toBe(S.fingerprint(["tenet.tree/2", r.head.manifest.members]));
    expect(r.head.manifest.members.filter((m) => m.lane === "generated")).toEqual([
      { path: "out/code.ts", entry: null, lane: "generated" },
    ]);
    expect(r.changes.some((c) => c.kind === "delete" && c.before?.path === "removed.ts")).toBe(
      true,
    );
    expect(r.head.file("tracked.ts")).toBeTruthy();
    yield* write("out/code.ts", "export const a=1");
    expect(yield* S.changedSince(r)).toBe(true);
    const next = yield* S.captureGenerated(yield* S.capture(root, null), paths);
    expect(next.base.projectedFile("out/code.ts")).toBeNull();
    expect(next.head.glob("**/*.ts")).toEqual(["tracked.ts"]);
    expect(next.head.projectedGlob("**/*.ts")).toEqual(["out/code.ts", "tracked.ts"]);
    expect(yield* S.changedSince(next)).toBe(false);
    yield* write("out/code.ts", "export const a=2");
    expect(yield* S.changedSince(next)).toBe(true);
  },
);

scenario(
  "a generated declaration cannot grant traversal, alias, symlink or oversized reads",
  function* ({ root, write }) {
    yield* write(".gitignore", "out/\n");
    yield* write("out/big.ts", "");
    truncateSync(join(root, "out/big.ts"), 16 * 1024 ** 2 + 1);
    symlinkSync(root, join(root, "out/link"));
    const r = yield* S.capture(root, null);
    for (const path of [
      "../x.ts",
      "out/./x.ts",
      "out/*.ts",
      "out/big.ts",
      "out/link/x.ts",
      "out/x.txt",
      ".tenet/a.ts",
      "scripts/p.ts",
    ]) {
      expect(yield* Effect.flip(S.captureGenerated(r, [path]))).toBeInstanceOf(
        S.SnapshotInvalidError,
      );
    }
    expect(yield* Effect.flip(S.capture(root, "missing"))).toBeInstanceOf(S.SnapshotNotFoundError);
  },
);

test("canonical hashes distinguish array order and reject non-finite numbers", () => {
  expect(S.fingerprint({ z: 1, a: { b: 2, a: 0 } })).toBe(
    S.fingerprint({ a: { a: 0, b: 2 }, z: 1 }),
  );
  expect(S.fingerprint([1, 2])).not.toBe(S.fingerprint([2, 1]));
  expect(() => S.fingerprint([NaN])).toThrow();
  expect(() => S.fingerprint({ nested: { [Symbol()]: true } })).toThrow();
  expect(S.hashBytes(new Uint8Array())).toBe(
    "b3:af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262",
  );
});

scenario(
  "a frozen checker substitution verifies the source and leaves both snapshots intact",
  function* ({ root, write }) {
    yield* write("checker.ts", "before");
    const a = (yield* S.capture(root, null)).head;
    yield* write("checker.ts", "after");
    yield* write("input.ts", "new");
    const b = (yield* S.capture(root, null)).head;
    const path = "checker.ts";
    const c = yield* S.project(b, [{ path, entry: a.file(path), from: a }]);
    expect(c.file(path)).toEqual(a.file(path));
    expect(c.file("input.ts")).toEqual(b.file("input.ts"));
    expect(c.id).not.toBe(b.id);
    expect(
      yield* Effect.flip(S.project(b, [{ path, entry: b.file(path), from: a }])),
    ).toBeInstanceOf(S.SnapshotInvalidError);
  },
);
gitScenario(
  "publication notices a moved Git ref even when working bytes match",
  function* ({ git, root, write, commit }) {
    yield* write("main.ts", "export const main=1");
    yield* commit();
    const prior = yield* S.capture(root, null);
    yield* git("commit", "--allow-empty", "--no-gpg-sign", "-qm", "move");
    expect(yield* S.changedSince(prior)).toBe(true);
  },
);
scenario(
  "a generated declaration cannot be combined with a newer working tree",
  function* ({ root, write }) {
    yield* write(".gitignore", "output/\n");
    yield* write("tenet.toml", '[roles]\ngenerated=["output/code.ts"]');
    const revision = yield* S.capture(root, null);
    yield* write("tenet.toml", "[roles]\ngenerated=[]");
    yield* write("output/code.ts", "export const value=2");
    expect(yield* Effect.flip(S.captureGenerated(revision, ["output/code.ts"]))).toBeInstanceOf(
      S.SnapshotInvalidError,
    );
  },
);
gitScenario(
  "index rename provenance expires even when the unstaged working bytes remain identical",
  function* ({ git, root, write, commit }) {
    yield* write("previous.ts", "export const before=1\n");
    yield* commit();
    yield* git("mv", "previous.ts", "next.ts");
    yield* write("next.ts", "export const edited=true\n");
    const revision = yield* S.capture(root, null);
    expect(revision.changes).toHaveLength(1);
    expect(revision.changes[0]).toMatchObject({ kind: "rename", match: "hint" });
    yield* git("add", "next.ts");
    expect(yield* S.changedSince(revision)).toBe(true);
    const next = yield* S.capture(root, null);
    expect(next.head.id).toBe(revision.head.id);
    expect(next.changes.map((c) => c.kind)).toEqual(["add", "delete"]);
    expect(S.diff(revision.base.manifest, revision.head.manifest)).toEqual(next.changes);
  },
);

scenario(
  "history follows the captured first parent and omits synthetic shallow churn",
  function* ({ root, write, git, commit }) {
    const empty = yield* S.captureHistory(yield* S.capture(root, null));
    expect(empty.partial).toBeTrue();
    yield* git("init", "-q", "-b", "main");
    expect((yield* S.captureHistory(yield* S.capture(root, null))).commits).toEqual([]);
    yield* write("old\tname", "data\n");
    const seed = yield* commit();
    yield* git("switch", "-qc", "topic");
    yield* git("mv", "old\tname", "new\nname");
    yield* write("binary", new Uint8Array([0, 1]));
    yield* commit();
    yield* git("switch", "-q", "main");
    yield* git("merge", "--no-gpg-sign", "--no-ff", "-qm", "merge", "topic");
    const revision = yield* S.capture(root, null);
    if (!revision.headSha) return yield* Effect.die("Missing merge commit");
    yield* write("later", "excluded");
    yield* commit();
    const history = yield* S.captureHistory(revision);
    expect(history.partial).toBeFalse();
    expect(history.commits.map((c) => c.oid)).toEqual([revision.headSha, seed]);
    expect(history.commits[0]?.changes).toEqual([
      { path: "binary", added: null, deleted: null },
      { path: "new\nname", from: "old\tname", added: 0, deleted: 0 },
    ]);
    yield* git("clone", "-q", "--depth=2", "--no-local", ".", "shallow");
    const shallow = yield* S.captureHistory(yield* S.capture(join(root, "shallow"), null));
    expect(shallow.partial).toBeTrue();
    expect(shallow.commits.map((c) => c.parent)).toEqual([revision.headSha]);
    expect((yield* S.captureHistory(revision)).digest).toBe(history.digest);
  },
);

gitScenario(
  "the recent history boundary preserves earlier changes and empty commits",
  function* ({ root, write, git, commit }) {
    yield* write("a.ts", "one\n");
    const seed = yield* commit();
    yield* write("a.ts", "one\ntwo\n");
    const edit = yield* commit();
    let headSha = edit;
    for (let i = 0; i < 20; i++)
      headSha = yield* git("commit-tree", edit + "^{tree}", "-p", headSha, "-m", "empty");
    const { commits, partial } = yield* S.captureHistory({ root, headSha });
    expect(partial).toBeFalse();
    expect(commits.slice(0, 20).flatMap((c) => c.changes)).toEqual([]);
    expect(commits[20]).toMatchObject({
      oid: edit,
      parent: seed,
      changes: [{ path: "a.ts", added: 1, deleted: 0 }],
    });
    expect(commits[21]?.oid).toBe(seed);
  },
);
