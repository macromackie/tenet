import { Function, Schema } from "effect";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { bytes, CheckReport, type Publication, RunManifest } from "../check/index.ts";
import { Digest, hashBytes, type Json } from "../snapshot/index.ts";
import { immutable } from "./verified.ts";
import { create, read, directory, regular } from "./files.ts";
import { one, type Store } from "./sqlite.ts";
import { locations } from "./sessions.ts";
export function line(value: Json) {
  return Buffer.concat([bytes(value), Buffer.from("\n")]);
}
const decoder = Function.memoize(<A>(schema: Schema.ConstraintDecoder<A>) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(schema), { onExcessProperty: "error" }),
);
const utf8 = new TextDecoder("utf8", { fatal: true });
type Payload<A> = { schema: Schema.ConstraintDecoder<A>; raw: Uint8Array };
export function decode<A>({ schema, raw }: Payload<A>): A {
  return decoder(schema)(utf8.decode(raw));
}
type Member<A> = Payload<A> & { store: Store; id: Digest };
export function member<A>({ store, schema, id, raw }: Member<A>) {
  const cached = store.verified?.lookup(schema, id, raw);
  if (cached !== undefined) return cached;
  const value = decode({ schema, raw });
  store.verified?.retain(schema, id, raw, value);
  return value;
}

export function load({ dir, manifest, report }: { dir: string; manifest: Digest; report: Digest }) {
  directory(dir);
  const data = read(join(dir, "manifest.json"), manifest);
  const seal = decode({ schema: RunManifest, raw: data });
  const raw = read(join(dir, "report.json"), report);
  const value = decode({ schema: CheckReport, raw });
  assert(line(seal).equals(data) && line(value).equals(raw), "Noncanonical archive");
  return checked({ seal, report: value, manifest, digest: report });
}

// The two schemas share these arrays. Check equality before using one encoding for both.
export function prepareReport(
  { report, doc }: Pick<Publication, "report" | "doc">,
  encoded?: ReadonlyMap<string, Uint8Array>,
) {
  const shared = new Map<string, Uint8Array>();
  for (const key of ["claims", "rows", "findings"] as const) {
    assert.deepEqual(report[key], doc[key], "Invalid checklist proof");
    shared.set(key, encoded?.get(key) ?? bytes(doc[key]));
  }
  const value = { ...report, claims: doc.claims, rows: doc.rows, findings: doc.findings };
  return {
    document: encodeFields(doc, encoded ?? shared, "}"),
    sealReport: prepareSeal(value, encodeFields(value, shared, "}\n")),
  };
}

function encodeFields(
  record: Record<string, Json>,
  shared: ReadonlyMap<string, Uint8Array>,
  end: "}" | "}\n",
) {
  const chunks: Uint8Array[] = [];
  let separator = "{";
  for (const key of Object.keys(record).sort()) {
    const value = record[key];
    assert(value !== undefined);
    chunks.push(
      Buffer.from(separator + JSON.stringify(key) + ":"),
      shared.get(key) ?? bytes(value),
    );
    separator = ",";
  }
  chunks.push(Buffer.from(end));
  return Buffer.concat(chunks);
}

function prepareSeal(value: CheckReport, report: Buffer) {
  const digest = hashBytes(report);
  return (fields: Omit<RunManifest, "report">) => {
    const seal = Schema.encodeSync(RunManifest)({ ...fields, report: digest });
    const encoded = line(seal);
    const manifest = hashBytes(encoded);
    const data = immutable(checked({ seal, report: value, manifest, digest }));
    return {
      data,
      write(dir: string) {
        create(join(dir, "report.json"), report);
        create(join(dir, "manifest.json"), encoded);
      },
      confirm(dir: string) {
        directory(dir);
        assert(read(join(dir, "manifest.json")).equals(encoded), "Corrupted record");
        assert(read(join(dir, "report.json")).equals(report), "Corrupted record");
      },
    };
  };
}

export type RecordData = { seal: RunManifest; report: CheckReport; manifest: Digest };
function checked({ seal, report, manifest, digest }: RecordData & { digest: Digest }) {
  assert(
    seal.report === digest &&
      seal.run === report.run &&
      seal.id === report.id &&
      seal.previous === report.previous &&
      seal.replayedFrom === report.replayedFrom,
    "Inconsistent archive",
  );
  return { seal, report, manifest };
}
const Published = Schema.Struct({
  head: Digest,
  trust: Digest,
  id: Schema.String,
  manifest: Digest,
  report: Digest,
  identity: Digest,
});
export function locate({ store, run }: { store: Store; run: string }) {
  assert(/^R[1-9][0-9]*$/u.test(run), "Invalid run handle");
  const row = one(
    store,
    Published,
    "SELECT id,manifest,report,identity,head,trust FROM runs WHERE seq=? AND state='published'",
    run.slice(1),
  );
  assert(row, "Run unavailable");
  return row;
}

export function confirmSeal(run: string, row: typeof Published.Type, seal: RunManifest) {
  assert(
    seal.run === run &&
      seal.id === row.id &&
      seal.identity === row.identity &&
      seal.report === row.report &&
      seal.trust === row.trust,
    "Run mismatch",
  );
}

export function confirmIdentities(store: Store) {
  if (!store.verified) return;
  for (const [run, row] of store.verified.identities)
    assert.deepEqual(locate({ store, run }), row, "Run mismatch");
}

export function published({ store, run }: { store: Store; run: string }) {
  const row = locate({ store, run });
  const dir = locations(store, row.id).final;
  const registry = store.verified;
  const key = [run, row.id, row.manifest, row.report].join("/");
  const files = [join(dir, "manifest.json"), join(dir, "report.json")];
  if (registry) {
    for (const path of [dir, ...files]) registry.reader.observe(path);
    assert.deepEqual(registry.identities.getOrInsert(run, row), row, "Run mismatch");
  }
  let record = registry?.reports.get(key);
  if (!record) {
    record = load({ dir, manifest: row.manifest, report: row.report });
    if (registry) {
      const size = files.reduce((sum, path) => sum + regular(path).size, 0);
      for (const path of files) registry.reader.observe(path);
      registry.archiveLoads++;
      registry.decodes++;
      registry.reader.blake3Bytes += size;
      immutable(record);
      if (registry.reserve(size)) registry.reports.set(key, record);
    }
  }
  confirmSeal(run, row, record.seal);
  assert.equal(record.report.head, row.head, "Head mismatch");
  return { ...record, dir };
}
