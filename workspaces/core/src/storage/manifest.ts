import { strict as assert } from "node:assert";
import { Schema } from "effect";
import { join } from "node:path";
import {
  bytes,
  Verifier,
  frozenDigest,
  identity,
  validateSpan,
  ChecklistDoc,
  DependencyManifest,
  Proofs,
  Roots,
  RunManifest,
  consultationId,
  type EntryLink,
  claimRoot,
  records,
  verifyRecord,
  type Publication,
  type Lease,
} from "../check/index.ts";
import { Manifest, Digest, fingerprint, hashBytes } from "../snapshot/index.ts";
import { fence, atomic, type Store } from "./sqlite.ts";
import { unpack } from "./pack.ts";
import { get, pin, put, references } from "./objects.ts";
import { locations, tree } from "./sessions.ts";
import { decode, line, load, published } from "./report.ts";
import { storeComparison, verifyAudit } from "./maintenance.ts";
import { Links, verifyPage } from "./entries.ts";
export function build(s: Store, lease: Lease, p: Publication) {
  const id = fence(s, lease);
  const { run, previous, identity, startedMs: started, deadlineMs: deadline } = lease;
  const { plan, menu, dependencyRoots, proofs, packet, requestDigest, origins } = p;
  const { base, head, seed, policy, trust } = decode(Proofs, get(s, proofs));
  assert(
    p.report.id === id &&
      p.report.run === run &&
      p.doc.identity === identity &&
      p.report.previous === previous,
    "Invalid publication",
  );
  storeComparison(s, p.report);
  const document = put(s, bytes(p.doc));
  const entries = put(s, bytes(p.entries));
  const pi = tree(locations(s, id).active, true);
  const report = hashBytes(line(p.report));
  atomic(s, () => {
    fence(s, lease);
    for (const d of p.objects) pin(s, id, d);
  });
  const value: RunManifest = {
    schema: "tenet.run/2",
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
    replayedFrom: p.report.replayedFrom,
    origins,
    base,
    head,
    seed,
    policy,
    trust,
    document,
    entries,
    pi,
    report,
    objects: references(s, id),
  };
  return Schema.encodeSync(RunManifest)(value);
}
type RecordData = ReturnType<typeof load>;
function reader(s: Store, m: RunManifest) {
  const objects = new Set(m.objects);
  assert.deepEqual([...objects].sort(), m.objects, "Invalid object set");
  const cache = new Map<Digest, Buffer>();
  return (d: Digest) => {
    assert(objects.has(d), "Unsealed object");
    return cache.getOrInsertComputed(d, () => get(s, d));
  };
}
type Read = ReturnType<typeof reader>;
function inputs(read: Read, data: RecordData, sources: Map<Digest, Uint8Array>) {
  const { seal: m, report: r } = data;
  const proofs = decode(Proofs, read(m.proofs));
  assert.deepEqual(proofs.policy, m.policy);
  assert(
    proofs.base === m.base &&
      proofs.head === m.head &&
      proofs.seed === m.seed &&
      proofs.trust === m.trust,
  );
  const verifier = decode(Verifier, read(proofs.verifier));
  assert.equal(verifier.trust, m.trust);
  const audit = verifyAudit(read, r, proofs.verifier);
  const menu = decode(records.menu, read(m.menu));
  const request = frozenDigest(r, menu, verifier, proofs.limits, audit);
  assert.equal(request, m.requestDigest);
  assert(
    [identity(request, true), identity(request, false)].includes(m.identity),
    "Unbound request",
  );
  if (r.spend.requests) assert(m.pi.length, "Missing trajectory");
  if (m.packet) read(m.packet);
  for (const id of proofs.sources ?? []) unpack(read(id), sources);
  function side(d: Digest | null, id: Digest | null) {
    if (!d) {
      assert.equal(id, null);
      return;
    }
    const view = decode(Manifest, read(d));
    assert.equal(view.id, id);
    for (const member of view.members)
      if (member.entry && !sources.has(member.entry.hash)) read(member.entry.hash);
  }
  side(m.base, r.base);
  side(m.head, r.head);
  side(m.seed, r.seed);
  assert.equal(decode(records.policy, read(m.policy.base)).digest, r.policy.base);
  assert.equal(decode(records.policy, read(m.policy.head)).digest, r.policy.head);
  const roots = decode(Roots, read(m.dependencyRoots));
  for (const ref of roots.claims) {
    const record = decode(DependencyManifest, read(ref.record));
    read(ref.observations);
    assert.equal(claimRoot(record), ref.root);
    assert.equal(record.claim, ref.id);
  }
  return roots;
}
function evidence(read: Read, doc: ChecklistDoc, sources: Map<Digest, Uint8Array>) {
  for (const e of doc.evidence) {
    const excerpt = read(e.excerpt);
    if (e.location)
      assert(
        validateSpan(
          sources.get(e.source) ?? read(e.source),
          e.location,
          new TextDecoder("utf8", { ignoreBOM: true }).decode(excerpt),
        ),
        "Unverified observation",
      );
  }
  for (const p of doc.settledProbes) {
    const r = decode(records.receipt, read(p.object));
    assert.equal(r.key, p.target);
    for (const a of [r.stdout, r.stderr]) if (a) assert.equal(read(a.digest).length, a.kept);
  }
}
export function verify(s: Store, dir: string, data: RecordData, visited = new Set<string>()) {
  const { seal: m, report: r } = data;
  assert(!visited.has(m.run), "Circular origin");
  visited.add(m.run);
  const read = reader(s, m);
  const sources = new Map<Digest, Uint8Array>();
  const doc = decode(ChecklistDoc, read(m.document));
  const plan = decode(records.plan, read(m.plan));
  const menu = decode(records.menu, read(m.menu));
  assert(
    doc.identity === m.identity && verifyRecord(doc, r, plan, menu, inputs(read, data, sources)),
    "Invalid checklist proof",
  );
  const links = decode(Links, read(m.entries));
  verifyLinks(s, read, m, doc, links);
  evidence(read, doc, sources);
  for (const digest of m.objects) read(digest);
  const pi = join(dir, "pi");
  assert.equal(fingerprint(tree(pi)), fingerprint(m.pi), "Archive session mismatch");
  origins(s, m, doc, visited);
  visited.delete(m.run);
  return { links, pi, doc, sources };
}

function origins(s: Store, m: RunManifest, doc: ChecklistDoc, visited: Set<string>) {
  const sources = new Set(doc.claims.flatMap((c) => c.origin?.run ?? []));
  assert.deepEqual([...sources].sort(), m.origins);
  for (const run of sources) {
    const prior = published(s, run);
    assert.equal(prior.seal.trust, m.trust);
    for (const c of doc.claims)
      if (c.origin?.run === run) {
        assert.equal(c.origin.manifest, prior.manifest);
        const original = prior.report.claims.find((x) => x.id === c.id);
        assert(
          original?.complete &&
            original.origin === null &&
            original.dependencies === c.dependencies &&
            fingerprint(original.evidence) === fingerprint(c.origin.evidence),
          "Invalid evidence lineage",
        );
      }
    verify(s, prior.dir, prior, visited);
  }
}

const ResultObject = Schema.Struct({
  format: Schema.Literal("tenet.result/1"),
  size: Schema.Natural,
  chunks: Schema.Array(Digest),
});
function verifyLinks(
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
