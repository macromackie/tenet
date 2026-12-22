import { strict as assert } from "node:assert";
import type { Digest } from "../snapshot/index.ts";
import { bytes, records } from "../check/index.ts";
import { atomic, fence, type Store } from "./sqlite.ts";
import { get, pin } from "./objects.ts";
import { decode } from "./report.ts";

type Binding = { target: Digest; object: Digest };

export function indexable(receipt: typeof records.receipt.Type) {
  return !receipt.gaps.length || receipt.disposition === "deterministic-limitation";
}

export function canonicalReceipt({ store, id, raw }: { store: Store; id: Digest; raw: Buffer }) {
  const known = store.verified?.lookup(records.receipt, id, raw);
  if (known) return known;
  const receipt = decode({ schema: records.receipt, raw });
  assert(raw.equals(bytes(receipt)), "Noncanonical receipt");
  store.verified?.retain(records.receipt, id, raw, receipt);
  return receipt;
}

function register({ store, run, target, object }: { store: Store; run: string } & Binding) {
  const receipt = canonicalReceipt({ store, id: object, raw: get({ store, id: object }) });
  assert.equal(receipt.key, target);
  pin({ store, run, digest: object });
  for (const output of [receipt.stdout, receipt.stderr])
    if (output) {
      assert.equal(get({ store, id: output.digest }).length, output.kept);
      pin({ store, run, digest: output.digest });
    }
  if (!indexable(receipt)) return;
  store.db.query("INSERT OR IGNORE INTO run_probes VALUES(?,?,?)").run(run, target, object);
  assert(
    store.db
      .query("SELECT run FROM run_probes WHERE run=? AND key=? AND receipt=?")
      .get(run, target, object),
    "Conflicting receipt",
  );
}

export function remember({ store, bindings }: { store: Store; bindings: readonly Binding[] }) {
  const pending = bindings.filter((b) => store.verified?.registered.get(b.target) !== b.object);
  if (!pending.length) return;
  atomic(store, () => {
    const id = fence(store);
    for (const binding of pending) register({ store, run: id, ...binding });
  });
  for (const b of pending) store.verified?.registered.set(b.target, b.object);
}
