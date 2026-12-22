import { Schema, Effect } from "effect";
import { strict as assert } from "node:assert";
import {
  type Archive,
  type RunManifest,
  consultationId,
  type ChecklistDoc,
  Consultation,
  type Evidence,
  EntryLink,
  problem,
  type CheckError,
} from "../check/index.ts";
import { type Digest, fingerprint } from "../snapshot/index.ts";
import { decode, published } from "./report.ts";
import { atomic, type Store } from "./sqlite.ts";
export type Scanner = (dir: string) => Effect.Effect<readonly EntryLink[], CheckError>;
export const Links = Schema.Array(EntryLink);
type IndexRequest = { store: Store; id: string; links: readonly EntryLink[] };
export function index({ store, id, links }: IndexRequest) {
  store.db.query("DELETE FROM entries WHERE run=?").run(id);
  const insertEntry = store.db.query("INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,?,?,?)");
  const call = store.db.query("INSERT INTO entry_calls VALUES(?,?,?,?,?,?)");
  const insertRow = store.db.query("INSERT OR IGNORE INTO entry_rows VALUES(?,?,?,?)");
  const insertClaim = store.db.query("INSERT OR IGNORE INTO entry_claims VALUES(?,?,?,?)");
  const ordinals = new Map<string, number>();
  const pinned = new Set<string>();
  for (const entry of links) {
    if (entry.history && !pinned.has(entry.history.run)) {
      const origin = published({ store, run: entry.history.run });
      assert.equal(origin.manifest, entry.history.manifest);
      store.db
        .query("INSERT OR IGNORE INTO origins VALUES(?,?,?)")
        .run(id, origin.seal.id, "history");
      pinned.add(entry.history.run);
    }
    const key = [id, entry.conversation, entry.entry] as const;
    insertEntry.run(...key, entry.task, entry.call, entry.kind, entry.worker, entry.artifact);
    if (entry.call !== null) {
      const ordinal = ordinals.get(key.join("/")) ?? 0;
      call.run(...key, ordinal, entry.call, entry.task);
      ordinals.set(key.join("/"), ordinal + 1);
    }
    for (const row of entry.rows) insertRow.run(...key, row);
    for (const claim of entry.claims) insertClaim.run(...key, claim);
  }
}
export const rebuild = Effect.fn("tenet.storage.rebuild")(function* ({
  store,
  archive,
  scanner,
}: {
  store: Store;
  archive: Archive;
  scanner?: Scanner | undefined;
}) {
  if (!scanner || !archive.pi)
    return yield* problem("Offline rebuild requires a closed archive scanner", "scanner");
  const scanned = yield* scanner(archive.pi);
  if (fingerprint(scanned) !== fingerprint(archive.links))
    return yield* problem("Archive index disagrees with journal");
  yield* Effect.try({
    try: () =>
      atomic(store, () => {
        assert(
          store.db
            .query("SELECT id FROM runs WHERE id=? AND manifest=? AND state='published'")
            .get(archive.report.id, archive.manifest),
        );
        index({ store, id: archive.report.id, links: scanned });
      }),
    catch: () => problem("Cannot rebuild entry links"),
  });
});

type PageDelivery = {
  owner: number;
  consultations: Set<Digest>;
  refs: Set<string>;
};
type Invocation = Pick<EntryLink, "conversation" | "task" | "call">;
function deliveryKey({ entry, text }: { entry: Invocation; text: Digest }) {
  return JSON.stringify([entry.conversation, entry.task, entry.call, text]);
}
function entryIndex(doc: ChecklistDoc) {
  const evidence = new Map<string, Evidence>();
  const observations = new Map<string, Evidence>();
  for (const observation of doc.evidence) {
    evidence.getOrInsert(observation.id, observation);
    if (!observation.origin) observations.getOrInsert(observation.id, observation);
  }
  const consultations = new Map<Digest, { query: Consultation; ordinal: number }>();
  for (const [ordinal, query] of (doc.consultations ?? []).entries()) {
    assert(!consultations.has(query.id), "Duplicate consultation");
    consultations.set(query.id, { query, ordinal });
  }
  const deliveries = new Map<string, PageDelivery>();
  for (const delivery of doc.deliveries ?? []) {
    deliveries.getOrInsert(deliveryKey({ entry: delivery, text: delivery.text }), {
      owner: delivery.owner,
      consultations: new Set(delivery.consultations),
      refs: new Set(delivery.refs),
    });
  }
  return { run: doc.run, evidence, observations, consultations, deliveries };
}
type EntryIndex = ReturnType<typeof entryIndex>;
type Page = { entry: EntryLink; delivery: PageDelivery | undefined };
function pageQueries({ index, entry, delivery }: Page & { index: EntryIndex }) {
  const ids = new Set(entry.consultations);
  assert.equal(ids.size, entry.consultations?.length ?? 0, "Duplicate consultation link");
  for (const id of delivery?.consultations ?? [])
    assert(ids.has(id), "Missing delivered consultation");
  const selected = [];
  for (const id of ids) {
    const item = index.consultations.get(id);
    assert(item, "Unknown consultation");
    selected.push(item);
  }
  selected.sort((left, right) => left.ordinal - right.ordinal);
  return selected.map(({ query }) => query);
}
function verifyPage({ index, entry }: { index: EntryIndex; entry: EntryLink }) {
  assert.equal(entry.run, index.run);
  const delivery = entry.delivery
    ? index.deliveries.get(deliveryKey({ entry, text: entry.delivery }))
    : undefined;
  if (entry.delivery) assert(delivery, "Unbound delivered text");
  const queries = pageQueries({ index, entry, delivery });
  for (const consultation of queries) verifyQuery({ entry, consultation, delivery });
  verifyArtifacts({ entry, queries });
  if (entry.observation)
    verifyReference({ observation: index.evidence.get(entry.observation), delivery });
}
function verifyArtifacts({
  entry,
  queries,
}: {
  entry: EntryLink;
  queries: readonly Consultation[];
}) {
  const nested = [];
  const available = new Set<Digest>();
  for (const { id, nestedTask, innerCall, artifact } of queries) {
    available.add(artifact);
    if (nestedTask !== null) nested.push({ task: nestedTask, call: innerCall, consultation: id });
  }
  assert.deepEqual(entry.nested ?? [], nested);
  assert.deepEqual(entry.available ?? [], [...available]);
  assert.deepEqual(entry.history, queries.find((query) => query.history)?.history);
}
function verifyQuery({ entry, consultation, delivery }: Page & { consultation: Consultation }) {
  const sameCall = consultation.task === entry.task && consultation.call === entry.call;
  assert(
    consultation.conversation === entry.conversation &&
      (sameCall || delivery?.consultations.has(consultation.id)),
    "Unbound result",
  );
  if (consultation.nestedTask !== null)
    assert(sameCall && consultation.innerCall, "Unbound nested call");
}
function verifyReference({
  observation,
  delivery,
}: {
  observation: Evidence | undefined;
  delivery: PageDelivery | undefined;
}) {
  assert(
    observation &&
      delivery &&
      (observation.parent || observation.task === delivery.owner) &&
      (!observation.consultation || delivery.consultations.has(observation.consultation)) &&
      (delivery.refs.has(observation.parent ?? observation.id) ||
        (observation.receipt && delivery.refs.has(observation.receipt))),
    "Undelivered reference",
  );
}

type LinkProof = {
  store: Store;
  read: (id: Digest) => Buffer;
  seal: RunManifest;
  doc: ChecklistDoc;
  links: readonly EntryLink[];
};
function verifyConsultations({ store, read, seal, doc }: LinkProof) {
  const results = new Set<Digest>();
  const history = new Map<string, { manifest: Digest; trust: Digest }>();
  for (const { id, ...consultation } of doc.consultations ?? []) {
    assert(
      id === consultationId(consultation) &&
        consultation.run === doc.run &&
        consultation.plan === doc.plan,
      "Unbound consultation",
    );
    if (!results.has(consultation.artifact)) {
      const result = decode({
        schema: Consultation.ResultManifest,
        raw: read(consultation.artifact),
      });
      assert.equal(
        result.chunks.reduce((size, digest) => size + read(digest).length, 0),
        result.size,
      );
      results.add(consultation.artifact);
    }
    if (consultation.history) {
      const prior = history.getOrInsertComputed(consultation.history.run, (run) => {
        const { manifest, seal } = published({ store, run });
        return { manifest, trust: seal.trust };
      });
      assert.equal(prior.manifest, consultation.history.manifest);
      assert.equal(prior.trust, seal.trust);
      assert(Number(consultation.history.run.slice(1)) < Number(seal.run.slice(1)));
    }
  }
}
export function verifyLinks(proof: LinkProof) {
  const { doc, seal, read } = proof;
  assert.equal(doc.run, seal.run);
  const index = entryIndex(doc);
  verifyConsultations(proof);
  for (const delivery of doc.deliveries ?? []) {
    assert(
      delivery.run === doc.run &&
        delivery.plan === doc.plan &&
        delivery.consultations.every((id) => index.consultations.has(id)),
    );
    read(delivery.text);
  }
  observations({ ...proof, index });
}
function observations({ doc, read, links, index }: LinkProof & { index: EntryIndex }) {
  const seen = new Set<string>();
  for (const entry of links) {
    if (entry.artifact) read(entry.artifact);
    if (hasProvenance({ doc, entry })) verifyPage({ index, entry });
    if (!entry.observation) continue;
    verifyObservation({ observation: index.observations.get(entry.observation), entry, seen });
  }
  if (!doc.consultations) return;
  const cited = new Set(doc.decisions.flatMap((decision) => decision.refs));
  for (const observation of doc.evidence)
    if (!observation.origin && observation.conversation !== null && cited.has(observation.id))
      assert(seen.has(observation.id), "Missing committed delivery");
}
function hasProvenance({ doc, entry }: { doc: ChecklistDoc; entry: EntryLink }) {
  return (
    entry.run ||
    entry.delivery ||
    entry.consultations ||
    entry.available ||
    entry.history ||
    entry.nested ||
    (doc.consultations && entry.observation)
  );
}
function verifyObservation({
  observation,
  entry,
  seen,
}: {
  observation: Evidence | undefined;
  entry: EntryLink;
  seen: Set<string>;
}) {
  assert(
    observation &&
      observation.call === entry.call &&
      observation.conversation === entry.conversation &&
      observation.excerpt === entry.artifact &&
      entry.claims.includes(observation.claim) &&
      !seen.has(observation.id),
    "Unbound observation link",
  );
  seen.add(observation.id);
}
