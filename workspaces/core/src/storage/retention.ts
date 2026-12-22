import { join } from "node:path";
import { readdirSync, rmSync, unlinkSync } from "node:fs";
import { Result, Schema } from "effect";
import { atomic, fence, all, type Store } from "./sqlite.ts";
import { directory, stat } from "./files.ts";
import { locations } from "./sessions.ts";
import { discardLog } from "./objects.ts";
function size({
  path,
  checked,
}: {
  path: string;
  checked?: ReadonlyMap<string, number> | undefined;
}): number {
  const known = checked?.get(path);
  if (known !== undefined) return known;
  const info = stat(path);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  return readdirSync(path).reduce(
    (sum, name) => sum + size({ path: join(path, name), checked }),
    0,
  );
}
function retainedSize({
  store,
  checked,
}: {
  store: Store;
  checked?: ReadonlyMap<string, number> | undefined;
}) {
  return readdirSync(store.base).reduce(
    (sum, name) =>
      ["summaries", "traces", "objects"].includes(name)
        ? sum
        : sum + size({ path: join(store.base, name), checked }),
    0,
  );
}
const Id = Schema.Struct({ id: Schema.String });
function protectedRuns(store: Store) {
  return new Set(
    all(
      store,
      Id,
      `WITH RECURSIVE keep(id) AS (
 SELECT run FROM heads UNION SELECT run FROM pins
 UNION SELECT id FROM runs WHERE state IN ('running','publishing','abandoned')
 UNION SELECT run FROM pending
 UNION SELECT prior.id FROM runs active JOIN runs prior ON active.previous='R'||prior.seq
 WHERE active.state IN ('running','publishing','abandoned')
 UNION SELECT (
   SELECT prior.id FROM runs prior CROSS JOIN run_objects copy ON copy.run=prior.id
   WHERE prior.state='published' AND copy.digest=needed.digest ORDER BY prior.seq DESC LIMIT 1
 ) FROM runs active JOIN run_objects needed ON active.id=needed.run
 WHERE active.state IN ('running','publishing','abandoned')
 UNION SELECT source FROM origins JOIN keep ON origins.run=keep.id)
 SELECT id FROM keep WHERE id IS NOT NULL`,
    ).map(({ id }) => id),
  );
}
function retire({ store, id }: { store: Store; id: string }) {
  store.db.query("DELETE FROM probes WHERE producer=?").run(id);
  for (const name of ["entries", "run_probes", "run_objects", "origins"])
    store.db.query("DELETE FROM " + name + " WHERE run=?").run(id);
  store.db.query("UPDATE runs SET state='retired' WHERE id=?").run(id);
}
function removeRetired({ store, id }: { store: Store; id: string }) {
  discardLog({ store, id });
  const path = locations(store, id).final;
  if (!stat(path)?.isDirectory()) return;
  // A pack can back cached objects even when the whole archive was never opened.
  const reader = store.verified?.reader;
  if (reader?.observed(path) || reader?.observed(join(path, "objects.pack")))
    store.verified?.release(store);
  rmSync(path, { recursive: true });
}
const Retired = Schema.Struct({ id: Schema.String, seq: Schema.Natural });
function sweepTraces({
  store,
  retired,
}: {
  store: Store;
  retired: readonly (typeof Retired.Type)[];
}) {
  const dir = join(store.base, "traces");
  if (!retired.length || !stat(dir)?.isDirectory()) return;
  const runs = new Set(retired.map(({ seq }) => "R" + seq));
  for (const file of readdirSync(directory(dir))) {
    const run = /^(R[1-9]\d*)\.json(?:\.[0-9a-f-]{36}\.tmp)?$/u.exec(file)?.[1];
    if (run && runs.has(run)) Result.try(() => unlinkSync(join(dir, file)));
  }
}
export function collect({
  store,
  maxRuns = 50,
  maxBytes = 256 * 1024 ** 2,
}: {
  store: Store;
  maxRuns?: number;
  maxBytes?: number;
}) {
  const { bytes, clean } = atomic(store, () => {
    fence(store);
    const total = retainedSize({ store, checked: store.verified?.checkedJournals() });
    const runs = all(store, Id, "SELECT id FROM runs WHERE state='published' ORDER BY seq");
    if (
      runs.length <= maxRuns &&
      total <= maxBytes &&
      !store.db.query("SELECT 1 FROM runs WHERE state='retired' LIMIT 1").get()
    )
      return { bytes: total, clean: true };
    prune({ store, runs, total, maxRuns, maxBytes });
    return { bytes: total, clean: false };
  });
  if (clean) return { before: bytes, bytes, warning: null };
  atomic(store, () => {
    fence(store);
    const retired = all(store, Retired, "SELECT id, seq FROM runs WHERE state='retired'");
    for (const { id } of retired) removeRetired({ store, id });
    store.db.exec("DELETE FROM objects WHERE digest NOT IN (SELECT digest FROM run_objects)");
    Result.try(() => sweepTraces({ store, retired }));
  });
  const retained = retainedSize({ store });
  return {
    before: bytes,
    bytes: retained,
    warning:
      retained > maxBytes ? "Protected history exceeds soft limit (" + retained + " bytes)" : null,
  };
}

function prune({
  store,
  runs,
  total,
  maxRuns,
  maxBytes,
}: {
  store: Store;
  runs: readonly (typeof Id.Type)[];
  total: number;
  maxRuns: number;
  maxBytes: number;
}) {
  let count = runs.length;
  let projected = total;
  if (count <= maxRuns && projected <= maxBytes) return;
  const keep = protectedRuns(store);
  for (const { id } of runs) {
    if (count <= maxRuns && projected <= maxBytes) break;
    if (keep.has(id) || store.db.query("SELECT run FROM origins WHERE source=?").get(id)) continue;
    projected -= size({ path: locations(store, id).final });
    retire({ store, id });
    count--;
  }
}
