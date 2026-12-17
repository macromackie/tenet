import { expect, test } from "bun:test";
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { fingerprint, hashBytes, type DerivedSummaryIdentity } from "../../src/snapshot/index.ts";
import { summaries } from "../../src/storage/summaries.ts";
import { service } from "../../src/storage/runs.ts";
import { open } from "../../src/storage/sqlite.ts";
import { budget, check, fixture } from "../check/driver.ts";

const identity: DerivedSummaryIdentity = {
  schema: "tenet.syntax/1",
  key: fingerprint("module"),
  producer: fingerprint("head"),
  extractor: fingerprint("extractor"),
};
const data = Buffer.from("immutable syntax".repeat(1000));

test("writer ownership, identity, byte integrity and eviction are independent of retained history", async () => {
  using repo = fixture();
  const original = await Effect.runPromise(check(repo.root, { calls: 0 }));
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const s = yield* open(repo.root);
        const buffer = summaries(s);
        const runs = service(s, undefined, buffer);
        const cache = buffer.store;
        const path = join(s.base, "summaries", fingerprint(identity).slice(3));
        expect(yield* cache.write(identity, data)).toBe(hashBytes(data));
        expect(existsSync(path)).toBeFalse();
        const lease = yield* runs.acquire(fingerprint("writer"), false, budget(30000));
        if ("joined" in lease) throw Error("Expected writer");
        const bytes = readFileSync(path);
        expect(bytes.length).toBeLessThan(data.length);
        const other = summaries(s, bytes.length + 100);
        expect(yield* other.store.read(identity)).toEqual(data);
        const substitute = { ...identity, producer: fingerprint("other") };
        const dest = join(s.base, "summaries", fingerprint(substitute).slice(3));
        writeFileSync(dest, bytes, { mode: 0o600 });
        expect(yield* other.store.read(substitute)).toBeNull();
        const damaged = Buffer.from(bytes);
        damaged[damaged.length - 1] = 1 + (damaged.at(-1) ?? 0);
        writeFileSync(path, damaged);
        utimesSync(path, 1, 1);
        expect(yield* other.store.read(identity)).toBeNull();
        yield* other.store.write(substitute, data);
        expect((yield* Effect.result(other.flush({ ...lease, token: "expired" })))._tag).toBe(
          "Failure",
        );
        yield* other.flush(lease);
        expect(existsSync(path)).toBeFalse();
        expect(yield* summaries(s).store.read(substitute)).toEqual(data);
        expect((yield* runs.read(original.run)).report).toEqual(original);
      }),
    ),
  );
}, 30000);
