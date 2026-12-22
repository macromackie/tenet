import { strict as assert } from "node:assert";
import type { Schema } from "effect";
import { join } from "node:path";
import {
  verifyInputs,
  validateSpan,
  type ChecklistDoc,
  type RunManifest,
  records,
  StoredChecklist,
  verifyRecord,
} from "../check/index.ts";
import { Manifest, Digest } from "../snapshot/index.ts";
import type { Store } from "./sqlite.ts";
import { verifyPack, unpack } from "./pack.ts";
import { immutable, type Verification } from "./verified.ts";
import { tree, type Journal } from "./sessions.ts";
import { canonicalReceipt } from "./probes.ts";
import { decode, member, type RecordData, published } from "./report.ts";
import { Links, verifyLinks } from "./entries.ts";

type ArchiveFiles = { store: Store; data: RecordData; dir: string };
function reader({ store, dir, data: { seal }, staged }: ArchiveFiles & { staged: boolean }) {
  const path = join(dir, "objects.pack");
  const objects = verifyPack({ path, ids: seal.objects, registry: store.verified, staged });
  return (id: Digest) => {
    const data = objects.get(id);
    assert(data, "Unsealed object");
    return data;
  };
}
type Read = ReturnType<typeof reader>;
type ArchiveInputs = {
  store: Store;
  read: Read;
  data: RecordData;
  sources: Verification["sources"];
};
function inputs(input: ArchiveInputs & { menu: typeof records.menu.Type }) {
  const { store, read, data, sources, menu } = input;
  const members = new WeakMap<Uint8Array, Digest>();
  const verified = verifyInputs({
    ...data,
    menu,
    read(id) {
      const raw = read(id);
      members.set(raw, id);
      return raw;
    },
    decode<A>(schema: Schema.ConstraintDecoder<A>, raw: Uint8Array) {
      const id = members.get(raw);
      assert(id, "Unsealed input");
      return member({ store, schema, id, raw });
    },
  });
  for (const id of verified.sources) {
    if (store.verified) store.verified.reader.unpack(id, read(id), sources);
    else unpack({ packed: read(id), files: sources });
  }
  verifySides(input);
  return verified;
}
function evidence({ store, read, doc, sources }: ArchiveInputs & { doc: ChecklistDoc }) {
  const utf8 = new TextDecoder("utf8", { ignoreBOM: true });
  for (const [id, group] of Map.groupBy(doc.evidence, (observation) => observation.source)) {
    let source: ReturnType<typeof validateSpan.index> | undefined;
    for (const observation of group) {
      const excerpt = read(observation.excerpt);
      if (!observation.location) continue;
      source ??= validateSpan.index(sources.get(id) ?? read(id));
      assert(source.span(observation.location, utf8.decode(excerpt)), "Unverified observation");
    }
  }
  const receipts: Verification["receipts"] = new Map();
  for (const probe of doc.settledProbes) {
    const receipt = canonicalReceipt({ store, id: probe.object, raw: read(probe.object) });
    receipts.set(probe.target, { object: probe.object, receipt: immutable(receipt) });
    assert.equal(receipt.key, probe.target);
    for (const output of [receipt.stdout, receipt.stderr])
      if (output) assert.equal(read(output.digest).length, output.kept);
  }
  return receipts;
}
function proofKey(data: RecordData) {
  return data.seal.run + "/" + data.manifest;
}
function cachedProof({ store, dir, data }: ArchiveFiles) {
  const registry = store.verified;
  if (!registry) return;
  const known = registry.proofs.get(proofKey(data));
  const pack = join(dir, "objects.pack");
  if (known) registry.reader.observe(pack);
  return known;
}

function readPlan({
  store,
  id,
  raw,
  staged,
}: {
  store: Store;
  id: Digest;
  raw: Buffer;
  staged: boolean;
}) {
  const cached = staged && store.verified?.plan(id, raw);
  if (cached) return cached;
  const plan = decode({ schema: records.plan, raw });
  if (!staged) store.verified?.retain(records.plan, id, raw, plan);
  return plan;
}

function verifyJournal({
  store,
  pi,
  seal,
  journal,
}: {
  store: Store;
  pi: string;
  seal: RunManifest;
  journal?: Journal | undefined;
}) {
  if (journal) {
    journal.confirm(pi);
    assert.deepEqual(journal.files, seal.pi, "Archive session mismatch");
  } else {
    assert.deepEqual(tree(pi, false, store.verified?.reader), seal.pi, "Archive session mismatch");
  }
  return seal.pi.reduce((sum, file) => sum + file.size, 0);
}

type Verify = ArchiveFiles & { visited?: Set<string>; journal?: Journal | undefined };
export function verify(request: Verify): Verification {
  const { store, dir, data, visited = new Set<string>(), journal } = request;
  const { seal, report } = data;
  assert(!visited.has(seal.run), "Circular origin");
  const known = !journal && cachedProof(request);
  if (known) return known;
  visited.add(seal.run);
  const read = reader({ store, dir, data, staged: !!journal });
  const sources = new Map<Digest, Uint8Array>();
  const plan = readPlan({ store, id: seal.plan, raw: read(seal.plan), staged: !!journal });
  const menu = member({ store, schema: records.menu, id: seal.menu, raw: read(seal.menu) });
  const archive = { store, read, data, sources };
  const { roots } = inputs({ ...archive, menu });
  const doc = member({
    store,
    schema: StoredChecklist,
    id: seal.document,
    raw: read(seal.document),
  });
  assert(
    doc.identity === seal.identity && verifyRecord({ doc, report, plan, menu, roots }),
    "Invalid checklist proof",
  );
  const links = member({ store, schema: Links, id: seal.entries, raw: read(seal.entries) });
  verifyLinks({ store, read, seal, doc, links });
  const receipts = evidence({ ...archive, doc });
  const pi = join(dir, "pi");
  const piBytes = verifyJournal({ store, pi, seal, journal });
  origins({ store, seal, doc, visited });
  visited.delete(seal.run);
  const result = { links, pi, piBytes, doc, roots, sources, receipts };
  if (store.verified && !journal) retain({ registry: store.verified, data, read, result });
  return result;
}

function retain({
  registry,
  data,
  read,
  result,
}: {
  registry: NonNullable<Store["verified"]>;
  data: RecordData;
  read: Read;
  result: Verification;
}) {
  const { doc, roots, links, sources, receipts } = result;
  const { seal } = data;
  immutable(doc);
  immutable(roots);
  immutable(links);
  let size =
    read(seal.document).length + read(seal.entries).length + read(seal.dependencyRoots).length;
  for (const { object } of receipts.values()) size += read(object).length;
  for (const source of sources.values()) size += source.length + 4;
  if (registry.reserve(size)) registry.proofs.set(proofKey(data), result);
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
function origins({
  store,
  seal,
  doc,
  visited,
}: {
  store: Store;
  seal: RunManifest;
  doc: ChecklistDoc;
  visited: Set<string>;
}) {
  const groups = Map.groupBy(doc.claims, (claim) => claim.origin?.run);
  groups.delete(undefined);
  assert.deepEqual([...groups.keys()].sort(), seal.origins);
  for (const run of seal.origins) {
    if (store.verified) store.verified.originChecks++;
    const prior = published({ store, run });
    assert.equal(prior.seal.trust, seal.trust);
    const claims = new Map(prior.report.claims.map((claim) => [claim.id, claim]));
    for (const claim of groups.get(run) ?? []) {
      assert.equal(claim.origin?.manifest, prior.manifest);
      const original = claims.get(claim.id);
      assert(
        original &&
          eligibleOrigin({ original, current: claim }) &&
          original.origin === null &&
          original.dependencies === claim.dependencies,
        "Invalid evidence lineage",
      );
      assert.deepEqual(original.evidence, claim.origin.evidence, "Invalid evidence lineage");
    }
    verify({ store, dir: prior.dir, data: prior, visited });
  }
}

function verifySides({ store, read, data, sources }: ArchiveInputs) {
  const { seal, report } = data;
  function side({ digest, id }: { digest: Digest | null; id: Digest | null }) {
    if (!digest) {
      assert.equal(id, null);
      return;
    }
    const view = member({ store, schema: Manifest, id: digest, raw: read(digest) });
    assert.equal(view.id, id);
    for (const member of view.members)
      if (member.entry && !sources.has(member.entry.hash)) read(member.entry.hash);
  }
  side({ digest: seal.base, id: report.base });
  side({ digest: seal.head, id: report.head });
  side({ digest: seal.seed, id: report.seed });
}
