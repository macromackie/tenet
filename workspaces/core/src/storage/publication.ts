import { join } from "node:path";
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { Schema } from "effect";
import { type Lease, Publication, type RunManifest } from "../check/index.ts";
import { hashBytes, fingerprint } from "../snapshot/index.ts";
import { type Store, atomic, fence } from "./sqlite.ts";
import { create, move, stat, sync } from "./files.ts";
import { build, verify } from "./manifest.ts";
import { indexable } from "./probes.ts";
import { Verified } from "./verified.ts";
import { line, load, published } from "./report.ts";
import { locations } from "./sessions.ts";
import { index } from "./entries.ts";
export function intent(s: Store, lease: Lease, value: Publication) {
  const p = Schema.encodeSync(Publication, { onExcessProperty: "error" })(value);
  const m = build(s, lease, p);
  const manifest = hashBytes(line(m));
  const { stage, final } = locations(s, m.id);
  assert(!stat(stage) && !stat(final), "Publication already exists");
  atomic(s, () => {
    fence(s, lease);
    s.db
      .query("INSERT INTO pending VALUES(?,?,?,?,?,?)")
      .run(m.id, stage, lease.epoch, manifest, m.report, fingerprint(m.pi));
    s.db.query("UPDATE runs SET state='publishing' WHERE id=?").run(m.id);
  });
  return { m, manifest, report: p.report };
}
export function writeStage(s: Store, lease: Lease, item: ReturnType<typeof intent>) {
  const { stage, runs } = locations(s, fence(s, lease));
  mkdirSync(stage, { mode: 0o700 });
  create(join(stage, "report.json"), line(item.report));
  create(join(stage, "manifest.json"), line(item.m));
  sync(stage);
  sync(runs);
}
export function moveJournal(s: Store, lease: Lease) {
  const { stage, active } = locations(s, fence(s, lease));
  move(active, join(stage, "pi"));
}
export function install(s: Store, lease: Lease, item: ReturnType<typeof intent>) {
  const { stage, final } = locations(s, fence(s, lease));
  verify({ ...s, verified: new Verified() }, stage, load(stage, item.manifest, item.m.report));
  move(stage, final);
}
function pointers(
  s: Store,
  m: RunManifest,
  item: ReturnType<typeof verify>,
  p: Publication["report"],
) {
  const head = s.db.query("INSERT OR REPLACE INTO heads VALUES(?,?)");
  head.run("latest", m.id);
  if (!p.stale && p.end === "finished") head.run("fresh", m.id);
  maintenancePointer(s, m, p);
  if (p.spend.requests > 0 && m.pi.length) head.run("latestTrajectory", m.id);
  const origins = new Map(m.origins.map((run) => [run, published(s, run).seal.id]));
  for (const c of item.doc.claims)
    if (c.origin) {
      const source = origins.get(c.origin.run);
      assert(source);
      s.db.query("INSERT OR IGNORE INTO origins VALUES(?,?,?)").run(m.id, source, c.id);
    }
  for (const [target, { object, receipt }] of item.receipts) {
    if (indexable(receipt))
      s.db.query("INSERT OR REPLACE INTO probes VALUES(?,?,?)").run(target, object, m.id);
  }
}
export function visible(s: Store, id: string, epoch: number, data: ReturnType<typeof load>) {
  const { seal: m, report: r, manifest } = data;
  assert.equal(id, m.id);
  const { final } = locations(s, id);
  const boundary = { ...s, verified: new Verified() };
  const item = verify(boundary, final, data);
  atomic(s, () => {
    assert(
      s.db
        .query(
          "SELECT run FROM pending WHERE run=? AND epoch=? AND manifest=? AND report=? AND piDigest=?",
        )
        .get(id, epoch, manifest, m.report, fingerprint(m.pi)),
    );
    const result = s.db
      .query(
        "UPDATE runs SET state='published',head=?,plan=?,manifest=?,report=?,stale=?,trust=? WHERE id=? AND epoch=? AND state='publishing' AND identity=? AND seq=?",
      )
      .run(
        r.head,
        m.plan,
        manifest,
        m.report,
        Number(r.stale),
        m.trust,
        id,
        epoch,
        m.identity,
        m.run.slice(1),
      );
    assert.equal(result.changes, 1, "Stale publisher");
    index(boundary, id, item.links);
    pointers(boundary, m, item, r);
    s.db.query("DELETE FROM pending WHERE run=?").run(id);
    s.db.query("DELETE FROM writer WHERE run=? AND epoch=?").run(id, epoch);
  });
  s.lease = null;
  return r;
}
export function publish(s: Store, lease: Lease, value: Publication) {
  const item = intent(s, lease, value);
  writeStage(s, lease, item);
  moveJournal(s, lease);
  install(s, lease, item);
  const id = fence(s, lease);
  return visible(s, id, lease.epoch, load(locations(s, id).final, item.manifest, item.m.report));
}

function maintenancePointer(s: Store, m: RunManifest, p: Publication["report"]) {
  const head = s.db.query("INSERT OR REPLACE INTO heads VALUES(?,?)");
  if (!p.maintenance || p.stale || p.end !== "finished") return;
  head.run("maintenance", m.id);
  const trend = p.maintenance.trend;
  if (trend) head.run("maintenanceBaseline", published(s, trend.run).seal.id);
  else s.db.query("DELETE FROM heads WHERE name='maintenanceBaseline'").run();
}
