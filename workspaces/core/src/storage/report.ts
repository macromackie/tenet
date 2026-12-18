import { Schema } from "effect";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { bytes, StoredReport, archivedReport, RunManifest } from "../check/index.ts";
import { Digest, type Json } from "../snapshot/index.ts";
import { immutable } from "./verified.ts";
import { read, directory, regular } from "./files.ts";
import { one, type Store } from "./sqlite.ts";
import { locations } from "./sessions.ts";
export function line(value: Json) {
  return Buffer.concat([bytes(value), Buffer.from("\n")]);
}
export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: Uint8Array) {
  return Schema.decodeUnknownSync(Schema.fromJsonString(schema), { onExcessProperty: "error" })(
    new TextDecoder("utf8", { fatal: true }).decode(raw),
  );
}
export function load(dir: string, manifest: Digest, report: Digest) {
  directory(dir);
  const data = read(join(dir, "manifest.json"), manifest);
  const seal = decode(RunManifest, data);
  const raw = read(join(dir, "report.json"), report);
  const value = decode(StoredReport, raw);
  assert(line(seal).equals(data) && line(value).equals(raw), "Noncanonical archive");
  assert(
    seal.report === report &&
      seal.run === value.run &&
      seal.id === value.id &&
      seal.previous === value.previous &&
      seal.replayedFrom === value.replayedFrom,
    "Inconsistent archive",
  );
  return { seal, ...archivedReport(value), manifest };
}
const Published = Schema.Struct({
  id: Schema.String,
  manifest: Digest,
  report: Digest,
  identity: Digest,
});
export function locate(s: Store, run: string) {
  assert(/^R[1-9][0-9]*$/u.test(run), "Invalid run handle");
  const row = one(
    s,
    Published,
    "SELECT id,manifest,report,identity FROM runs WHERE seq=? AND state='published'",
    run.slice(1),
  );
  assert(row, "Run unavailable");
  return row;
}

export function published(s: Store, run: string) {
  const row = locate(s, run);
  const dir = locations(s, row.id).final;
  const registry = s.verified;
  const key = [run, row.id, row.manifest, row.report].join("/");
  const files = [join(dir, "manifest.json"), join(dir, "report.json")];
  if (registry) for (const path of files) registry.reader.observe(path);
  let record = registry?.reports.get(key);
  if (!record) {
    record = load(dir, row.manifest, row.report);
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
  assert(
    record.seal.run === run && record.seal.id === row.id && record.seal.identity === row.identity,
    "Run mismatch",
  );
  return { ...record, dir };
}
