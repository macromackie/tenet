import { join, relative } from "node:path";
import { mkdirSync, readdirSync, rmSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { strict as assert } from "node:assert";
import { Effect, Schema } from "effect";
import { hashBytes, fingerprint, jsonBytes, type Digest } from "../snapshot/index.ts";
import type { RunManifest, Archive } from "../check/index.ts";
import type { Store } from "./sqlite.ts";
import { stamp, stat, regular, directory, read } from "./files.ts";
import { io } from "./errors.ts";
export function locations(s: Store, id: string) {
  assert(Schema.is(Schema.String.check(Schema.isUUID()))(id), "Bad UUID");
  const runs = directory(join(s.base, "runs")),
    sessions = directory(join(s.base, "sessions"));
  return {
    runs,
    stage: join(runs, ".tmp-" + id),
    final: join(runs, id),
    active: join(sessions, id),
  };
}
type Observer = { observe(path: string): void };
type Save = (data: Uint8Array) => Digest;
type JournalFile = { path: string; size: number; ctimeMs: number };
export function visitJournal(
  root: string,
  file: (entry: JournalFile) => void,
  reader?: Observer,
  secure = false,
) {
  function visit(dir: string, prefix: string) {
    reader?.observe(dir);
    directory(dir);
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (stat(path)?.isDirectory()) visit(path, prefix + name + "/");
      else {
        const { size, ctimeMs } = regular(path, secure);
        reader?.observe(path);
        file({ path: prefix + name, size, ctimeMs });
      }
    }
  }
  visit(root, "");
}

export function tree(root: string, reader?: Observer, save?: Save) {
  const files: Array<RunManifest["pi"][number]> = [];
  visitJournal(
    root,
    ({ path, size }) => {
      const digest = (save ?? hashBytes)(read(join(root, path)));
      files.push({ path, size, digest });
    },
    reader,
    !!save,
  );
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function sealJournal(root: string, save: Save) {
  const versions = new Map<string, string>();
  const before = stamp({ path: root });
  const files = tree(
    root,
    {
      observe(path) {
        // Renaming changes the root's ctime. Descendants keep their full stamps.
        versions.set(relative(root, path), stamp({ path, renaming: path === root }));
      },
    },
    save,
  );
  const digest = save(jsonBytes(files));
  return {
    files,
    digest,
    objects: new Set([digest, ...files.map((file) => file.digest)]),
    beforeMove() {
      assert.equal(stamp({ path: root }), before, "Changed active journal");
      this.confirm(root);
    },
    confirm(dir: string) {
      directory(dir);
      for (const [name, version] of versions)
        assert.equal(
          stamp({ path: join(dir, name), renaming: !name }),
          version,
          "Changed moved journal",
        );
    },
  };
}
export type Journal = ReturnType<typeof sealJournal>;

export const copy = Effect.fn("tenet.storage.copy")(function* (a: Archive) {
  const source = a.pi;
  if (!source) return null;
  const dest = yield* Effect.acquireRelease(
    io(() => mkdtempSync(join(tmpdir(), "tenet-ask-"))),
    (d) => io(() => rmSync(d, { recursive: true })).pipe(Effect.orDie),
  );
  yield* io(() => {
    const files = tree(source);
    assert.equal(fingerprint(files), fingerprint(a.seal.pi));
    for (const file of files) {
      const path = join(dest, file.path);
      mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
      copyFileSync(join(source, file.path), path);
    }
    assert.equal(fingerprint(tree(dest)), fingerprint(files));
  });
  return dest;
});
