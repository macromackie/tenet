import { test, expect } from "bun:test";
import { Effect, Fiber, Layer } from "effect";
import { symlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fingerprint } from "../../src/snapshot/index.ts";
import { RunStore, type Publication, type Lease } from "../../src/check/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { service } from "../../src/storage/runs.ts";
import { fixture, check, budget } from "../check/driver.ts";
test("expired live owner stays exclusive and an abandoned lease is fenced", async () => {
  using repo = fixture();
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const s = yield* open(repo.root);
        const store = service(s);
        const identity = fingerprint("same");
        const old = yield* Effect.scoped(store.acquire(identity, false, budget(0)));
        if ("joined" in old) throw Error("unexpected join");
        const current = yield* store.acquire(identity, false, budget(200));
        if ("joined" in current) throw Error("unexpected join");
        expect(current.run).toBe(old.run);
        expect(current.epoch).toBeGreaterThan(old.epoch);
        expect(current.startedMs).toBe(old.startedMs);
        expect(current.deadlineMs).toBe(old.deadlineMs);
        expect((yield* Effect.result(store.stage(old, [])))._tag).toBe("Failure");
        s.db.exec("UPDATE writer SET heartbeat=1");
        const contender = service(yield* open(repo.root));
        const expired = yield* Effect.flip(contender.acquire(identity, false, budget(0)));
        expect(expired.code).toBe("deadline");
        expect(
          (yield* Effect.result(contender.acquire(fingerprint("different"), false, budget(100))))
            ._tag,
        ).toBe("Failure");
      }),
    ),
  );
});
test("matching waiter receives exactly the writer's verified report", async () => {
  using repo = fixture();
  const layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const owner = service(yield* open(repo.root)),
        contender = service(yield* open(repo.root));
      return {
        ...owner,
        publish: (l: Lease, p: Publication) =>
          Effect.scoped(
            Effect.gen(function* () {
              const follower = yield* Effect.forkScoped(contender.acquire(l.identity, false, l), {
                startImmediately: true,
              });
              yield* Effect.yieldNow;
              const result = yield* owner.publish(l, p);
              expect(yield* Fiber.join(follower)).toEqual({ joined: result });
              return result;
            }),
          ),
      };
    }),
  );
  const script = { calls: 0 };
  expect((await Effect.runPromise(check(repo.root, script, layer))).run).toBe("R1");
  expect(script.calls).toBe(1);
});
test("store rejects checkout-controlled symlinks", async () => {
  using repo = fixture();
  mkdirSync(join(repo.root, ".tenet"));
  symlinkSync(repo.root, join(repo.root, ".tenet/v2"));
  expect((await Effect.runPromise(Effect.result(Effect.scoped(open(repo.root)))))._tag).toBe(
    "Failure",
  );
});

import { objectPath } from "../../src/storage/objects.ts";
import { linkSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
test("CAS completes interrupted link installation and refuses an unrelated hard link", async () => {
  using repo = fixture();
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const state = yield* open(repo.root);
        const store = service(state);
        yield* store.acquire(fingerprint("owner"), false, budget(100));
        const data = Buffer.from("object");
        const digest = yield* store.put(data);
        const installed = objectPath(state, digest);
        const temp = installed + "." + randomUUID();
        linkSync(installed, temp);
        expect(yield* store.put(data)).toBe(digest);
        expect(existsSync(temp)).toBeFalse();
        linkSync(installed, join(repo.root, "other"));
        expect((yield* Effect.result(store.put(data)))._tag).toBe("Failure");
      }),
    ),
  );
});
