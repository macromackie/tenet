import { Schema } from "effect";
import { strict as assert } from "node:assert";
import { Digest } from "../snapshot/index.ts";
import { records } from "../check/index.ts";
import { one, atomic, fence, type Store } from "./sqlite.ts";
import { get, pin } from "./objects.ts";
import { decode, published } from "./report.ts";
import { verify } from "./manifest.ts";
export function lookup(s: Store, key: Digest) {
  if (s.lease?.resumed) {
    const active = one(
      s,
      Schema.Struct({ receipt: Digest }),
      "SELECT receipt FROM run_probes WHERE run=? AND key=?",
      fence(s),
      key,
    );
    if (active) return active.receipt;
  }
  const item = one(
    s,
    Schema.Struct({ receipt: Digest, seq: Schema.Natural }),
    "SELECT receipt,seq FROM probes JOIN runs ON producer=id WHERE key=? AND state='published'",
    key,
  );
  if (!item) return null;
  const data = published(s, "R" + item.seq);
  const receipts = s.verified.getOrInsertComputed(
    data.manifest,
    () => new Map(verify(s, data.dir, data).doc.settledProbes.map((p) => [p.target, p.object])),
  );
  return receipts.get(key) === item.receipt ? item.receipt : null;
}
export function remember(s: Store, key: Digest, object: Digest) {
  atomic(s, () => {
    const id = fence(s);
    const r = decode(records.receipt, get(s, object));
    assert.equal(r.key, key);
    pin(s, id, object);
    for (const a of [r.stdout, r.stderr])
      if (a) {
        assert.equal(get(s, a.digest).length, a.kept);
        pin(s, id, a.digest);
      }
    s.db.query("INSERT OR IGNORE INTO run_probes VALUES(?,?,?)").run(id, key, object);
    assert(
      s.db
        .query("SELECT run FROM run_probes WHERE run=? AND key=? AND receipt=?")
        .get(id, key, object),
      "Conflicting receipt",
    );
  });
}
