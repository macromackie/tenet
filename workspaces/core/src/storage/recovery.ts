import { Schema } from "effect";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { strict as assert } from "node:assert";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { type Store, one } from "./sqlite.ts";
import { locations, tree } from "./sessions.ts";
import { directory, stat, move, sync } from "./files.ts";
import { load } from "./report.ts";
import { visible } from "./publication.ts";
import { verify } from "./manifest.ts";
const Pending = Schema.Struct({
  run: Schema.String,
  epoch: Schema.Natural,
  stage: Schema.String,
  manifest: Digest,
  report: Digest,
  piDigest: Digest,
});
export function recover(s: Store) {
  const p = one(s, Pending, "SELECT * FROM pending");
  if (!p) return;
  const { stage, active, final, runs } = locations(s, p.run);
  assert.equal(stage, p.stage);
  if (stat(final)) {
    assert(!stat(stage) && !stat(active), "Contradictory publication");
    return visible(s, p.run, p.epoch, load(final, p.manifest, p.report));
  }
  if (stat(stage)) {
    directory(stage);
    const pi = join(stage, "pi");
    if (stat(pi)) {
      assert(!stat(active) && fingerprint(tree(pi)) === p.piDigest, "Damaged journal");
      if (stat(join(stage, "manifest.json")) && stat(join(stage, "report.json"))) {
        const data = load(stage, p.manifest, p.report);
        verify({ ...s, verified: null }, stage, data);
        move(stage, final);
        return visible(s, p.run, p.epoch, data);
      }
      move(pi, active);
    }
    assert.equal(fingerprint(tree(active)), p.piDigest);
    rmSync(stage, { recursive: true });
    sync(runs);
  }
  assert.equal(fingerprint(tree(active)), p.piDigest);
  s.db.query("DELETE FROM pending WHERE run=?").run(p.run);
  s.db.query("UPDATE runs SET state='abandoned' WHERE id=?").run(p.run);
  return;
}
