import { Schema } from "effect";
import { join } from "node:path";
import { readdirSync, rmSync } from "node:fs";
import { strict as assert } from "node:assert";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { type Store, one } from "./sqlite.ts";
import { locations, tree } from "./sessions.ts";
import { directory, stat, move, sync, create } from "./files.ts";
import { RunManifest } from "../check/index.ts";
import { load, decode } from "./report.ts";
import { installStage, visible } from "./publication.ts";
import { discardLog, ObjectLog } from "./objects.ts";
const Pending = Schema.Struct({
  run: Schema.String,
  epoch: Schema.Natural,
  stage: Schema.String,
  manifest: Digest,
  report: Digest,
  piDigest: Digest,
});
function cleanupLogs(store: Store) {
  // A writer can die after committing visibility but before unlinking its log.
  for (const name of readdirSync(directory(join(store.base, "sessions")))) {
    if (!name.endsWith(".objects.log")) continue;
    const id = name.slice(0, -".objects.log".length);
    if (
      store.db.query("SELECT id FROM runs WHERE id=? AND state IN ('published','retired')").get(id)
    )
      discardLog({ store, id });
  }
}

// A crash can lose unsynced directory entries. Only restore absent files while
// the writer is pending. Existing bytes must still match the original checkpoint.
function restoreJournal(root: string, active: string, digest: Digest) {
  if (stat(root) && fingerprint(tree(root)) === digest) return;
  using log = new ObjectLog(active + ".objects.log");
  log.replay();
  const raw = log.read({ digest, registry: null });
  assert(raw, "Missing journal checkpoint");
  const files = decode({ schema: RunManifest.fields.pi, raw });
  assert.equal(fingerprint(files), digest);
  directory(root, true);
  for (const file of files) {
    let parent = root;
    for (const segment of file.path.split("/").slice(0, -1))
      parent = directory(join(parent, segment), true);
    const path = join(root, file.path);
    if (stat(path)) continue;
    const data = log.read({ digest: file.digest, registry: null });
    assert(data && data.length === file.size, "Lost journal file");
    create(path, data);
    sync(parent);
  }
  assert.equal(fingerprint(tree(root)), digest, "Damaged journal");
}

export function recover(store: Store) {
  cleanupLogs(store);
  const pending = one(store, Pending, "SELECT * FROM pending");
  if (!pending) return;
  const { run: id, epoch, manifest, report } = pending;
  const { stage, active, final, runs } = locations(store, id);
  const record = (dir: string) => load({ dir, manifest, report });
  assert.equal(stage, pending.stage);
  if (stat(final)) {
    assert(!stat(stage) && !stat(active), "Contradictory publication");
    const data = record(final);
    restoreJournal(join(final, "pi"), active, pending.piDigest);
    sync(runs);
    return visible({ store, id, epoch, data });
  }
  if (stat(stage)) {
    directory(stage);
    const pi = join(stage, "pi");
    if (stat(pi)) {
      assert(!stat(active), "Contradictory publication");
      restoreJournal(pi, active, pending.piDigest);
      sync(stage);
      if (stat(join(stage, "manifest.json")) && stat(join(stage, "report.json"))) {
        const data = record(stage);
        const installed = installStage({ store, id, data });
        return visible({ store, id, epoch, data: record(final), installed });
      }
      move(pi, active);
    }
    restoreJournal(active, active, pending.piDigest);
    rmSync(stage, { recursive: true });
    sync(runs);
  } else restoreJournal(active, active, pending.piDigest);
  store.db.query("DELETE FROM pending WHERE run=?").run(id);
  store.db.query("UPDATE runs SET state='abandoned' WHERE id=?").run(id);
  return;
}
