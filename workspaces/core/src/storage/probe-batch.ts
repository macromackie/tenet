import { randomUUID } from "node:crypto";
import { Effect, Schema } from "effect";
import { Digest } from "../snapshot/index.ts";
import { all, atomic, fence, type Store } from "./sqlite.ts";
import { locate, published } from "./report.ts";
import { indexable } from "./probes.ts";
import { verify } from "./manifest.ts";
import { io } from "./errors.ts";

const Receipt = Schema.Struct({ key: Digest, receipt: Digest });
const Candidate = Schema.Struct({ ...Receipt.fields, seq: Schema.Natural });
const selection = "key IN (SELECT value FROM json_each(?))";

function candidates(s: Store, keys: readonly Digest[], result: Map<Digest, Digest>) {
  const batch = JSON.stringify(keys);
  if (s.lease?.resumed) {
    const active = all(
      s,
      Receipt,
      "SELECT key,receipt FROM run_probes WHERE run=? AND " + selection,
      fence(s),
      batch,
    );
    for (const item of active) result.set(item.key, item.receipt);
  }
  const rows = all(
    s,
    Candidate,
    "SELECT key,receipt,seq FROM probes JOIN runs ON producer=id WHERE state='published' AND " +
      selection,
    batch,
  );
  return Map.groupBy(
    rows.filter((item) => !result.has(item.key)),
    (item) => "R" + item.seq,
  );
}

function producer(s: Store, run: string) {
  const registry = s.verified;
  if (registry && !registry.pins.has(run)) {
    const token = randomUUID();
    atomic(s, () => {
      const { id } = locate({ store: s, run });
      s.db.query("INSERT INTO pins VALUES(?,?,?,'probe')").run(token, id, String(process.pid));
    });
    registry.pins.set(run, token);
  }
  const data = published({ store: s, run });
  return verify({ store: s, dir: data.dir, data }).receipts;
}

export const lookupProbes = Effect.fn("tenet.storage.lookupProbes")(
  function* (s: Store, keys: readonly Digest[]) {
    const result = new Map<Digest, Digest>();
    if (!keys.length) return result;
    const groups = yield* io(() => candidates(s, keys, result));
    for (const [run, items] of groups) {
      const receipts = yield* io(() => producer(s, run)).pipe(
        Effect.catch(() => Effect.succeed(null)),
      );
      if (!receipts) continue;
      for (const { key, receipt } of items) {
        const verified = receipts.get(key);
        if (verified?.object !== receipt || !indexable(verified.receipt)) continue;
        s.verified?.receipts.set(receipt, verified.receipt);
        result.set(key, receipt);
      }
    }
    return result;
  },
  Effect.catch(() => Effect.succeed(new Map<Digest, Digest>())),
);
