import { join } from "node:path";
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { Schema } from "effect";
import { bytes, StoredChecklist, type Lease, Publication, Proofs } from "../check/index.ts";
import { type Digest, fingerprint } from "../snapshot/index.ts";
import { type Store, atomic, fence } from "./sqlite.ts";
import { stamp, directory, move, stat, sync } from "./files.ts";
import { verify } from "./manifest.ts";
import { batch, flushObjects, get, references, discardLog } from "./objects.ts";
import { writePack } from "./pack.ts";
import { indexable } from "./probes.ts";
import { Verified, type Verification } from "./verified.ts";
import {
  confirmIdentities,
  member,
  line,
  type RecordData,
  prepareReport,
  published,
} from "./report.ts";
import { locations, sealJournal } from "./sessions.ts";
import { index, Links } from "./entries.ts";

// Keep the compared evidence verifiable after the original run ages out of retention.
function storeComparison({
  store,
  report,
  put,
}: {
  store: Store;
  report: Publication["report"];
  put: (data: Uint8Array) => Digest;
}) {
  const trend = report.maintenance?.trend;
  if (!trend) return;
  const prior = published({ store, run: trend.run });
  assert.equal(prior.manifest, trend.seal);
  assert(prior.report.maintenance);
  assert.equal(put(line(prior.seal)), trend.seal);
  assert.equal(put(line(prior.report)), prior.seal.report);
  const receipt = prior.report.maintenance.receipt;
  assert.equal(put(get({ store, id: receipt })), receipt);
}

type Publish = { store: Store; lease: Lease; value: Publication };
type Staged = { store: Store; id: string; data: RecordData };
type Intent = ReturnType<typeof intent>;

function prepare({ store, lease, value }: Publish) {
  const publication = Schema.encodeSync(Publication, { onExcessProperty: "error" })(value);
  const id = fence(store, lease);
  const { run, previous, identity, startedMs: started, deadlineMs: deadline } = lease;
  const { plan, menu, dependencyRoots, proofs, packet, requestDigest, origins } = publication;
  const { base, head, seed, policy, trust } = member({
    store,
    schema: Proofs,
    id: proofs,
    raw: get({ store, id: proofs }),
  });
  assert(publication.doc.identity === identity, "Invalid publication");
  const { active, stage, final } = locations(store, id);
  assert(!stat(stage) && !stat(final), "Publication already exists");
  const journal = sealJournal(active);
  const fields = {
    schema: "tenet.run/2" as const,
    id,
    run,
    previous,
    identity,
    started,
    deadline,
    plan,
    menu,
    dependencyRoots,
    proofs,
    packet,
    requestDigest,
    replayedFrom: publication.report.replayedFrom,
    origins,
    base,
    head,
    seed,
    policy,
    trust,
    pi: journal.files,
  };
  return { fields, stage, journal, publication, sealReport: prepareReport(publication.report) };
}

export function intent(request: Publish) {
  const { store, lease } = request;
  const { fields, stage, journal, publication, sealReport } = prepare(request);
  const doc = bytes(publication.doc);
  const links = bytes(publication.entries);
  return batch({
    store,
    work: ({ put, run: id }) => {
      storeComparison({ store, report: publication.report, put });
      const document = put(doc);
      const entries = put(links);
      store.verified?.retain(StoredChecklist, document, doc, publication.doc);
      store.verified?.retain(Links, entries, links, publication.entries);
      const objects = references({ store, run: id });
      const members = new Set(objects);
      assert(
        publication.objects.every((key) => members.has(key)),
        "Unstaged evidence",
      );
      const files = sealReport({ ...fields, document, entries, objects });
      const { seal, manifest } = files.data;
      flushObjects(store);
      store.db
        .query("INSERT INTO pending VALUES(?,?,?,?,?,?)")
        .run(id, stage, lease.epoch, manifest, seal.report, journal.digest);
      const updated = store.db
        .query("UPDATE runs SET state='publishing' WHERE id=? AND state='running'")
        .run(id);
      assert.equal(updated.changes, 1, "Stale publisher");
      return { store, lease, files, journal };
    },
    lease,
  });
}
export function writeStage({ store, lease, files }: Intent) {
  const { stage, runs } = locations(store, fence(store, lease));
  mkdirSync(stage, { mode: 0o700 });
  writePack({
    dir: stage,
    objects: files.data.seal.objects,
    read: (digest) => store.verified?.reader.forPack(digest) ?? get({ store, id: digest }),
  });
  files.write(stage);
  sync(stage);
  sync(runs);
}
export function moveJournal({ store, lease, journal }: Intent) {
  const { stage, active } = locations(store, fence(store, lease));
  journal.beforeMove();
  move(active, join(stage, "pi"));
}
type Installed = {
  boundary: Store;
  proof: Verification;
  data: RecordData;
  live: Intent | undefined;
  piStamp: string;
  packStamp: string;
};
export function install(live: Intent): Installed {
  const { store, lease, files } = live;
  const id = fence(store, lease);
  files.confirm(locations(store, id).stage);
  return installStage({ store, id, data: files.data, live });
}

export function installStage({ store, id, data, live }: Staged & { live?: Intent }): Installed {
  assert.equal(data.seal.id, id);
  const { stage, final } = locations(store, id);
  const boundary = live && store.verified ? store : { ...store, verified: new Verified() };
  const packStamp = stamp({ path: join(stage, "objects.pack") });
  const proof = verify({ store: boundary, dir: stage, data, journal: live?.journal });
  const piStamp = stamp({ path: join(stage, "pi") });
  move(stage, final);
  return { boundary, proof, data, live, piStamp, packStamp };
}
function confirmMoved({
  final,
  data,
  installed,
}: {
  final: string;
  data: RecordData;
  installed: Installed;
}) {
  assert.deepEqual(installed.data, data, "Moved archive mismatch");
  if (installed.live) {
    installed.live.files.confirm(final);
    installed.boundary.verified?.reader.fence();
  }
  const pack = join(final, "objects.pack");
  assert.equal(stamp({ path: pack }), installed.packStamp, "Changed moved pack");
  const pi = join(final, "pi");
  directory(pi);
  assert.equal(stamp({ path: pi }), installed.piStamp, "Changed moved journal");
  installed.live?.journal.confirm(pi);
  return { ...installed.proof, pi };
}
type Published = { store: Store; data: RecordData };
function pointers({ store, data, proof }: Published & { proof: Verification }) {
  const { seal, report } = data;
  const head = store.db.query("INSERT OR REPLACE INTO heads VALUES(?,?)");
  head.run("latest", seal.id);
  if (!report.stale && report.end === "finished") head.run("fresh", seal.id);
  maintenancePointer({ store, data });
  if (report.spend.requests > 0 && seal.pi.length) head.run("latestTrajectory", seal.id);
  const origins = new Map(seal.origins.map((run) => [run, published({ store, run }).seal.id]));
  for (const claim of proof.doc.claims)
    if (claim.origin) {
      const source = origins.get(claim.origin.run);
      assert(source);
      store.db.query("INSERT OR IGNORE INTO origins VALUES(?,?,?)").run(seal.id, source, claim.id);
    }
  for (const [target, { object, receipt }] of proof.receipts) {
    if (indexable(receipt))
      store.db.query("INSERT OR REPLACE INTO probes VALUES(?,?,?)").run(target, object, seal.id);
  }
}
function commitRun({
  store,
  data,
  epoch,
  piDigest,
}: Published & { epoch: number; piDigest: Digest }) {
  const { seal, report, manifest } = data;
  const { id } = seal;
  assert(
    store.db
      .query(
        "SELECT run FROM pending WHERE run=? AND epoch=? AND manifest=? AND report=? AND piDigest=?",
      )
      .get(id, epoch, manifest, seal.report, piDigest),
  );
  const result = store.db
    .query(
      "UPDATE runs SET state='published',head=?,plan=?,manifest=?,report=?,stale=?,trust=? WHERE id=? AND epoch=? AND state='publishing' AND identity=? AND seq=?",
    )
    .run(
      report.head,
      seal.plan,
      manifest,
      seal.report,
      Number(report.stale),
      seal.trust,
      id,
      epoch,
      seal.identity,
      seal.run.slice(1),
    );
  assert.equal(result.changes, 1, "Stale publisher");
}

export function visible({
  store,
  id,
  epoch,
  data,
  installed,
}: Staged & { epoch: number; installed?: Installed }) {
  const { seal, report } = data;
  assert.equal(id, seal.id);
  const { final } = locations(store, id);
  const boundary = installed ? installed.boundary : { ...store, verified: new Verified() };
  const proof = installed
    ? confirmMoved({ final, data, installed })
    : verify({ store: boundary, dir: final, data });
  const piDigest = installed?.live?.journal.digest ?? fingerprint(seal.pi);
  atomic(store, () => {
    if (installed?.live) {
      assert.equal(fence(store), id);
      confirmIdentities(boundary);
    }
    commitRun({ store, data, epoch, piDigest });
    index({ store: boundary, id, links: proof.links });
    pointers({ store: boundary, data, proof });
    store.db.query("DELETE FROM pending WHERE run=?").run(id);
    store.db.query("DELETE FROM writer WHERE run=? AND epoch=?").run(id, epoch);
  });
  store.lease = null;
  discardLog({ store, id });
  return report;
}
export function publish(request: Publish) {
  const { store, lease } = request;
  const prepared = intent(request);
  writeStage(prepared);
  moveJournal(prepared);
  const installed = install(prepared);
  return visible({ store, id: lease.id, epoch: lease.epoch, data: installed.data, installed });
}

function maintenancePointer({ store, data: { seal, report } }: Published) {
  const head = store.db.query("INSERT OR REPLACE INTO heads VALUES(?,?)");
  if (!report.maintenance || report.stale || report.end !== "finished") return;
  head.run("maintenance", seal.id);
  const trend = report.maintenance.trend;
  if (trend) head.run("maintenanceBaseline", published({ store, run: trend.run }).seal.id);
  else store.db.query("DELETE FROM heads WHERE name='maintenanceBaseline'").run();
}
