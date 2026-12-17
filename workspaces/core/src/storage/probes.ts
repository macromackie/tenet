import { strict as assert } from "node:assert";
import type { Digest } from "../snapshot/index.ts";
import { records } from "../check/index.ts";
import { atomic, fence, type Store } from "./sqlite.ts";
import { get, pin } from "./objects.ts";
import { decode } from "./report.ts";

type Binding = { target: Digest; object: Digest };

export function indexable(receipt: typeof records.receipt.Type) {
  return !receipt.gaps.length || receipt.disposition === "deterministic-limitation";
}

function register(s: Store, id: string, { target, object }: Binding) {
  const r = s.verified?.receipts.get(object) ?? decode(records.receipt, get(s, object));
  assert.equal(r.key, target);
  pin(s, id, object);
  for (const a of [r.stdout, r.stderr])
    if (a) {
      assert.equal(get(s, a.digest).length, a.kept);
      pin(s, id, a.digest);
    }
  if (!indexable(r)) return;
  s.db.query("INSERT OR IGNORE INTO run_probes VALUES(?,?,?)").run(id, target, object);
  assert(
    s.db
      .query("SELECT run FROM run_probes WHERE run=? AND key=? AND receipt=?")
      .get(id, target, object),
    "Conflicting receipt",
  );
}

export function remember(s: Store, bindings: readonly Binding[]) {
  const pending = bindings.filter((b) => s.verified?.registered.get(b.target) !== b.object);
  if (!pending.length) return;
  atomic(s, () => {
    const id = fence(s);
    for (const binding of pending) register(s, id, binding);
  });
  for (const b of pending) s.verified?.registered.set(b.target, b.object);
}
