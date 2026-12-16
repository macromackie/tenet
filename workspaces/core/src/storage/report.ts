import { Schema } from "effect";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { bytes, CheckReport, RunManifest } from "../check/index.ts";
import { Digest, type Json } from "../snapshot/index.ts";
import { read, directory } from "./files.ts";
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
  const value = decode(CheckReport, raw);
  assert(line(seal).equals(data) && line(value).equals(raw), "Noncanonical archive");
  assert(
    seal.report === report &&
      seal.run === value.run &&
      seal.id === value.id &&
      seal.previous === value.previous &&
      seal.replayedFrom === value.replayedFrom,
    "Inconsistent archive",
  );
  return { seal, report: value, manifest };
}
const Published = Schema.Struct({
  id: Schema.String,
  manifest: Digest,
  report: Digest,
  identity: Digest,
});
export function published(s: Store, run: string) {
  assert(/^R[1-9][0-9]*$/u.test(run), "Invalid run handle");
  const row = one(
    s,
    Published,
    "SELECT id,manifest,report,identity FROM runs WHERE seq=? AND state='published'",
    run.slice(1),
  );
  assert(row, "Run unavailable");
  const dir = locations(s, row.id).final;
  const record = load(dir, row.manifest, row.report);
  assert(
    record.seal.run === run && record.seal.id === row.id && record.seal.identity === row.identity,
    "Run mismatch",
  );
  return { ...record, dir };
}
