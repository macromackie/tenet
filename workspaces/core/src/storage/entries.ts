import { Schema, Effect } from "effect";
import { strict as assert } from "node:assert";
import {
  type Archive,
  type ChecklistDoc,
  type Consultation,
  type Delivery,
  EntryLink,
  problem,
  type CheckError,
} from "../check/index.ts";
import { fingerprint } from "../snapshot/index.ts";
import { published } from "./report.ts";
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
