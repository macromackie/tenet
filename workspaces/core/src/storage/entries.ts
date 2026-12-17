import { Schema, Effect } from "effect";
import { strict as assert } from "node:assert";
import {
  type Archive,
  type RunManifest,
  consultationId,
  type ChecklistDoc,
  type Consultation,
  type Delivery,
  EntryLink,
  problem,
  type CheckError,
} from "../check/index.ts";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { decode, published } from "./report.ts";
import { atomic, type Store } from "./sqlite.ts";
export type Scanner = (dir: string) => Effect.Effect<readonly EntryLink[], CheckError>;
export const Links = Schema.Array(EntryLink);
export function index(s: Store, id: string, links: readonly EntryLink[]) {
  s.db.query("DELETE FROM entries WHERE run=?").run(id);
  const entry = s.db.query("INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,?,?,?)");
  const call = s.db.query("INSERT INTO entry_calls VALUES(?,?,?,?,?,?)");
  const claim = s.db.query("INSERT OR IGNORE INTO entry_claims VALUES(?,?,?,?,?)");
  const ordinals = new Map<string, number>();
  const pinned = new Set<string>();
  for (const l of links) {
    if (l.history && !pinned.has(l.history.run)) {
      const origin = published(s, l.history.run);
      assert.equal(origin.manifest, l.history.manifest);
      s.db.query("INSERT OR IGNORE INTO origins VALUES(?,?,?)").run(id, origin.seal.id, "history");
      pinned.add(l.history.run);
    }
    const key = [id, l.conversation, l.entry] as const;
    entry.run(...key, l.task, l.call, l.kind, l.worker, l.artifact);
    if (l.call !== null) {
      const n = ordinals.get(key.join("/")) ?? 0;
      call.run(...key, n, l.call, l.task);
      ordinals.set(key.join("/"), n + 1);
    }
    for (const row of l.rows) for (const c of l.claims) claim.run(...key, row, c);
  }
}
export const rebuild = Effect.fn("tenet.storage.rebuild")(function* (
  s: Store,
  a: Archive,
  scanner?: Scanner,
) {
  if (!scanner || !a.pi)
    return yield* problem("Offline rebuild requires a closed archive scanner", "scanner");
  const scanned = yield* scanner(a.pi);
  if (fingerprint(scanned) !== fingerprint(a.links))
    return yield* problem("Archive index disagrees with journal");
  yield* Effect.try({
    try: () =>
      atomic(s, () => {
        assert(
          s.db
            .query("SELECT id FROM runs WHERE id=? AND manifest=? AND state='published'")
            .get(a.report.id, a.manifest),
        );
        index(s, a.report.id, scanned);
      }),
    catch: () => problem("Cannot rebuild entry links"),
  });
});

export function verifyPage(doc: ChecklistDoc, l: EntryLink) {
  assert.equal(l.run, doc.run);
  const delivery = doc.deliveries?.find(
    (d) =>
      d.task === l.task &&
      d.call === l.call &&
      d.conversation === l.conversation &&
      d.text === l.delivery,
  );
  if (l.delivery) assert(delivery, "Unbound delivered text");
  const queries = doc.consultations?.filter((q) => l.consultations?.includes(q.id)) ?? [];
  assert.equal(queries.length, l.consultations?.length ?? 0);
  for (const q of queries) verifyQuery(l, q, delivery);
  verifyArtifacts(l, queries, delivery);
  if (l.observation) verifyReference(doc, l, delivery);
}
function verifyArtifacts(
  l: EntryLink,
  queries: readonly Consultation[],
  delivery: Delivery | undefined,
) {
  for (const id of delivery?.consultations ?? [])
    assert(l.consultations?.includes(id), "Missing delivered consultation");
  assert.deepEqual(
    l.nested ?? [],
    queries.flatMap((q) =>
      q.nestedTask !== null ? [{ task: q.nestedTask, call: q.innerCall, consultation: q.id }] : [],
    ),
  );
  assert.deepEqual(l.available ?? [], [...new Set(queries.map((q) => q.artifact))]);
  assert.deepEqual(l.history, queries.find((q) => q.history)?.history);
}
function verifyQuery(l: EntryLink, q: Consultation, delivery: Delivery | undefined) {
  const sameCall = q.task === l.task && q.call === l.call;
  assert(
    q.conversation === l.conversation && (sameCall || delivery?.consultations.includes(q.id)),
    "Unbound result",
  );
  if (q.nestedTask !== null) assert(sameCall && q.innerCall, "Unbound nested call");
}
function verifyReference(doc: ChecklistDoc, l: EntryLink, delivery: Delivery | undefined) {
  const e = doc.evidence.find((e) => e.id === l.observation);
  assert(
    e &&
      delivery &&
      (e.parent || e.task === delivery.owner) &&
      (!e.consultation || delivery.consultations.includes(e.consultation)) &&
      (delivery.refs.includes(e.parent ?? e.id) ||
        (e.receipt && delivery.refs.includes(e.receipt))),
    "Undelivered reference",
  );
}

type Read = (id: Digest) => Buffer;
const ResultObject = Schema.Struct({
  format: Schema.Literal("tenet.result/1"),
  size: Schema.Natural,
  chunks: Schema.Array(Digest),
});
export function verifyLinks(
  s: Store,
  read: Read,
  m: RunManifest,
  doc: ChecklistDoc,
  links: readonly EntryLink[],
) {
  const queries = new Map(doc.consultations?.map((q) => [q.id, q]));
  for (const { id, ...q } of queries.values()) {
    assert(
      id === consultationId(q) && q.run === doc.run && q.plan === doc.plan,
      "Unbound consultation",
    );
    const manifest = decode(ResultObject, read(q.artifact));
    assert.equal(
      manifest.chunks.reduce((size, d) => size + read(d).length, 0),
      manifest.size,
    );
    if (q.history) {
      const prior = published(s, q.history.run);
      assert.equal(prior.manifest, q.history.manifest);
      assert.equal(prior.seal.trust, m.trust);
      assert(Number(q.history.run.slice(1)) < Number(m.run.slice(1)));
    }
  }
  for (const d of doc.deliveries ?? []) {
    assert(
      d.run === doc.run && d.plan === doc.plan && d.consultations.every((id) => queries.has(id)),
    );
    read(d.text);
  }
  assert.equal(doc.run, m.run);
  observations(doc, read, links);
}
function observations(doc: ChecklistDoc, read: Read, links: readonly EntryLink[]) {
  const seen = new Set<string>();
  for (const l of links) {
    if (l.artifact) read(l.artifact);
    if (hasProvenance(doc, l)) verifyPage(doc, l);
    if (!l.observation) continue;
    verifyObservation(doc, l, seen);
  }
  if (!doc.consultations) return;
  const cited = new Set(doc.decisions.flatMap((d) => d.refs));
  for (const e of doc.evidence)
    if (!e.origin && e.conversation !== null && cited.has(e.id))
      assert(seen.has(e.id), "Missing committed delivery");
}
function hasProvenance(doc: ChecklistDoc, l: EntryLink) {
  return (
    l.run ||
    l.delivery ||
    l.consultations ||
    l.available ||
    l.history ||
    l.nested ||
    (doc.consultations && l.observation)
  );
}
function verifyObservation(doc: ChecklistDoc, l: EntryLink, seen: Set<string>) {
  const e = doc.evidence.find((e) => e.id === l.observation && !e.origin);
  assert(
    e &&
      e.call === l.call &&
      e.conversation === l.conversation &&
      e.excerpt === l.artifact &&
      l.claims.includes(e.claim) &&
      !seen.has(e.id),
    "Unbound observation link",
  );
  seen.add(e.id);
}
