import { join } from "node:path";
import { readdirSync, rmSync, unlinkSync } from "node:fs";
import { Schema } from "effect";
import { Digest } from "../snapshot/index.ts";
import { atomic, fence, all, type Store } from "./sqlite.ts";
import { stat } from "./files.ts";
import { locations } from "./sessions.ts";
import { objectPath } from "./objects.ts";
function size(path: string): number {
  const info = stat(path);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  return readdirSync(path).reduce((n, name) => n + size(join(path, name)), 0);
}
function retainedSize(s: Store) {
  return readdirSync(s.base).reduce(
    (sum, name) => (name === "summaries" ? sum : sum + size(join(s.base, name))),
    0,
  );
}
const Id = Schema.Struct({ id: Schema.String });
function protectedRuns(s: Store) {
  return new Set(
    all(
      s,
      Id,
      `WITH RECURSIVE keep(id) AS (
 SELECT run FROM heads UNION SELECT run FROM pins
 UNION SELECT id FROM runs WHERE state IN ('running','publishing','abandoned')
 UNION SELECT run FROM pending
 UNION SELECT prior.id FROM runs active JOIN runs prior ON active.previous='R'||prior.seq
 WHERE active.state IN ('running','publishing','abandoned')
 UNION SELECT source FROM origins JOIN keep ON origins.run=keep.id)
 SELECT id FROM keep`,
    ).map((r) => r.id),
  );
}
function released(s: Store, id: string) {
  const result = all(
    s,
    Schema.Struct({ bytes: Schema.Natural }),
    `SELECT coalesce(sum(size),0) bytes FROM objects JOIN run_objects r USING(digest)
WHERE r.run=? AND NOT EXISTS (SELECT 1 FROM run_objects o WHERE o.digest=r.digest AND o.run<>?)`,
    id,
    id,
  );
  return result[0]?.bytes ?? 0;
}
function retire(s: Store, id: string) {
  s.db.query("DELETE FROM probes WHERE producer=?").run(id);
  for (const name of ["entries", "run_probes", "run_objects", "origins"])
    s.db.query("DELETE FROM " + name + " WHERE run=?").run(id);
  s.db.query("UPDATE runs SET state='retired' WHERE id=?").run(id);
}
function sweep(s: Store) {
  const rows = all(
    s,
    Schema.Struct({ digest: Digest }),
    "SELECT digest FROM objects EXCEPT SELECT digest FROM run_objects",
  );
  for (const { digest } of rows) {
    s.db.query("DELETE FROM objects WHERE digest=?").run(digest);
    const file = objectPath(s, digest);
    if (stat(file)?.isFile()) unlinkSync(file);
  }
}
export function collect(s: Store, maxRuns = 50, maxBytes = 256 * 1024 ** 2) {
  const bytes = atomic(s, () => {
    fence(s);
    const keep = protectedRuns(s);
    const runs = all(s, Id, "SELECT id FROM runs WHERE state='published' ORDER BY seq");
    let count = runs.length;
    const total = retainedSize(s);
    let projected = total;
    for (const { id } of runs) {
      if (count <= maxRuns && projected <= maxBytes) break;
      if (keep.has(id) || s.db.query("SELECT run FROM origins WHERE source=?").get(id)) continue;
      projected -= size(locations(s, id).final) + released(s, id);
      retire(s, id);
      count--;
    }
    return total;
  });
  atomic(s, () => {
    fence(s);
    for (const { id } of all(s, Id, "SELECT id FROM runs WHERE state='retired'")) {
      const path = locations(s, id).final;
      if (stat(path)?.isDirectory()) rmSync(path, { recursive: true });
    }
    sweep(s);
  });
  const retained = retainedSize(s);
  return {
    before: bytes,
    bytes: retained,
    warning:
      retained > maxBytes ? "Protected history exceeds soft limit (" + retained + " bytes)" : null,
  };
}
