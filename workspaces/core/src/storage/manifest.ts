import { strict as assert } from "node:assert";
import { Schema } from "effect";
import { join } from "node:path";
import {
  bytes,
  verifyInputs,
  validateSpan,
  ChecklistDoc,
  StoredChecklist,
  archivedChecklist,
  Proofs,
  RunManifest,
  records,
  verifyRecord,
  type Publication,
  type Lease,
} from "../check/index.ts";
import { Manifest, Digest, fingerprint, hashBytes } from "../snapshot/index.ts";
import { fence, atomic, type Store } from "./sqlite.ts";
import { unpack } from "./pack.ts";
import { immutable, type Verification } from "./verified.ts";
import { get, pin, put, references } from "./objects.ts";
import { locations, tree } from "./sessions.ts";
import { decode, line, load, published } from "./report.ts";
// Keep the compared evidence verifiable after the original run ages out of retention.
function storeComparison({ s, report }: { s: Store; report: Publication["report"] }) {
  const trend = report.maintenance?.trend;
  if (!trend) return;
  const prior = published(s, trend.run);
  assert.equal(prior.manifest, trend.seal);
  assert(prior.report.maintenance);
  assert.equal(put(s, line(prior.seal)), trend.seal);
  assert.equal(put(s, line(prior.report)), prior.seal.report);
  const receipt = prior.report.maintenance.receipt;
  assert.equal(put(s, get(s, receipt)), receipt);
}

import { Links, verifyLinks } from "./entries.ts";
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
  storeComparison({ s, report: p.report });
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
function inputs(
  s: Store,
  read: Read,
  data: RecordData,
  sources: Map<Digest, Uint8Array>,
  menu: typeof records.menu.Type,
) {
  const verified = verifyInputs({ ...data, read, decode, menu });
  for (const id of verified.sources) {
    if (s.verified) s.verified.reader.unpack(id, read(id), sources);
    else unpack(read(id), sources);
  }
  verifySides(read, data, sources);
  return verified;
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
  const receipts: Verification["receipts"] = new Map();
  for (const p of doc.settledProbes) {
    const raw = read(p.object);
    const r = decode(records.receipt, raw);
    assert(raw.equals(bytes(r)), "Noncanonical receipt");
    receipts.set(p.target, { object: p.object, receipt: immutable(r) });
    assert.equal(r.key, p.target);
    for (const a of [r.stdout, r.stderr]) if (a) assert.equal(read(a.digest).length, a.kept);
  }
  return receipts;
}
export function verify(
  s: Store,
  dir: string,
  data: RecordData,
  visited = new Set<string>(),
): Verification {
  const { seal: m, report: r } = data;
  assert(!visited.has(m.run), "Circular origin");
  const known = s.verified?.proofs.get(data.manifest);
  if (known) return known;
  visited.add(m.run);
  const read = reader(s, m);
  const sources = new Map<Digest, Uint8Array>();
  const plan = decode(records.plan, read(m.plan));
  const menu = decode(records.menu, read(m.menu));
  const { roots, historical } = inputs(s, read, data, sources, menu);
  const doc = historical
    ? archivedChecklist(decode(StoredChecklist, read(m.document)))
    : decode(ChecklistDoc, read(m.document));
  if (!historical)
    assert(
      doc.proposals.every((p) => p.locus?.code),
      "Missing causal code",
    );
  assert(
    doc.identity === m.identity && verifyRecord(doc, r, plan, menu, roots),
    "Invalid checklist proof",
  );
  const links = decode(Links, read(m.entries));
  verifyLinks(s, read, m, doc, links);
  const receipts = evidence(read, doc, sources);
  for (const digest of m.objects) read(digest);
  const pi = join(dir, "pi");
  assert.equal(
    fingerprint(tree(pi, false, s.verified?.reader)),
    fingerprint(m.pi),
    "Archive session mismatch",
  );
  origins(s, m, doc, visited);
  visited.delete(m.run);
  const result = { links, pi, doc, roots, sources, receipts };
  if (s.verified) retain(s.verified, data, read, result);
  return result;
}

function retain(
  registry: NonNullable<Store["verified"]>,
  data: RecordData,
  read: Read,
  result: Verification,
) {
  const { doc, roots, links, sources, receipts } = result;
  const m = data.seal;
  immutable(doc);
  immutable(roots);
  immutable(links);
  let size = read(m.document).length + read(m.entries).length + read(m.dependencyRoots).length;
  for (const { object } of receipts.values()) size += read(object).length;
  for (const source of sources.values()) size += source.length + 4;
  if (registry.reserve(size)) registry.proofs.set(data.manifest, result);
}

type Claim = ChecklistDoc["claims"][number];
function eligibleOrigin({ original, current }: { original: Claim; current: Claim }) {
  return (
    original.complete ||
    (original.state === current.state &&
      ["fail", "inconclusive"].includes(current.state) &&
      !current.complete)
  );
}
function origins(s: Store, m: RunManifest, doc: ChecklistDoc, visited: Set<string>) {
  const sources = new Set(doc.claims.flatMap((c) => c.origin?.run ?? []));
  assert.deepEqual([...sources].sort(), m.origins);
  for (const run of sources) {
    if (s.verified) s.verified.originChecks++;
    const prior = published(s, run);
    assert.equal(prior.seal.trust, m.trust);
    for (const c of doc.claims)
      if (c.origin?.run === run) {
        assert.equal(c.origin.manifest, prior.manifest);
        const original = prior.report.claims.find((x) => x.id === c.id);
        assert(
          original &&
            eligibleOrigin({ original, current: c }) &&
            original.origin === null &&
            original.dependencies === c.dependencies &&
            fingerprint(original.evidence) === fingerprint(c.origin.evidence),
          "Invalid evidence lineage",
        );
      }
    verify(s, prior.dir, prior, visited);
  }
}

function verifySides(
  read: Read,
  { seal: m, report: r }: RecordData,
  sources: Map<Digest, Uint8Array>,
) {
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
}
