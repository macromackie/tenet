import { expect, test } from "bun:test";
import { strict as assert } from "node:assert";
import { Proofs } from "../../src/check/index.ts";
import { hashBytes, fingerprint, type Digest } from "../../src/snapshot/index.ts";
import { references } from "../../src/storage/objects.ts";
import { pack, unpack } from "../../src/storage/pack.ts";
import { decode } from "../../src/storage/report.ts";
import { service } from "../../src/storage/runs.ts";
import { open } from "../../src/storage/sqlite.ts";
import { fixture, budget } from "../check/driver.ts";
import { scoped } from "../fixture.ts";

test("only a byte-identical ordered source batch can reuse a verified pack", async () => {
  using repo = fixture();
  const report = await repo.run();
  await scoped(function* () {
    const store = yield* open(repo.root);
    const runs = service(store);
    assert(runs.beginCheck && runs.counters);
    yield* runs.beginCheck();
    const archive = yield* runs.read(report.run);
    const proofs = decode({ schema: Proofs, raw: yield* archive.get(archive.seal.proofs) });
    const [id] = proofs.sources;
    assert(id);
    const files = new Map<Digest, Uint8Array>();
    unpack({ packed: yield* archive.get(id), files });
    assert(files.size > 1);
    const lease = yield* runs.acquire(fingerprint("next"), false, budget(30000));
    assert(!("joined" in lease));
    expect(yield* runs.putSources(files)).toBe(id);
    expect(references({ store, run: lease.id })).toContain(id);
    expect(runs.counters().packWrites).toBe(0);

    const reordered = new Map([...files].reverse());
    expect(yield* runs.putSources(reordered)).toBe(hashBytes(pack(reordered)));
    const [first] = files.keys();
    assert(first);
    files.set(first, Buffer.from("different bytes"));
    expect(yield* runs.putSources(files)).not.toBe(id);
    expect(runs.counters().packWrites).toBe(2);
  });
});
