import { expect, test } from "bun:test";
import { Effect } from "effect";
import { check, fixture } from "../check/driver.ts";
import { open } from "../../src/storage/sqlite.ts";
import { collect } from "../../src/storage/retention.ts";
import { service } from "../../src/storage/runs.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
test("tiny retention preserves latest trajectory, pins, and evidence after replay", async () => {
  using repo = fixture();
  await Effect.runPromise(check(repo.root, { calls: 0 }));
  await Effect.runPromise(check(repo.root, { calls: 0, fresh: true }));
  await Effect.runPromise(check(repo.root, { calls: 0 }));
  await Effect.runPromise(check(repo.root, { calls: 0 }));
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const state = yield* open(repo.root);
        const store = service(state);
        yield* store.acquire(fingerprint("gc"), false, 500);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const archived = yield* store.read("R1");
            const original = yield* archived.get(archived.seal.entries);
            expect(collect(state, 1, 1).warning).not.toBeNull();
            expect((yield* store.read("R1")).pi).not.toBeNull();
            expect(yield* archived.get(archived.seal.entries)).toEqual(original);
          }),
        );
        collect(state, 1, 1);
        expect((yield* Effect.result(store.read("R1")))._tag).toBe("Failure");
        expect((yield* store.read("R2")).pi).not.toBeNull();
        expect((yield* Effect.result(store.read("R3")))._tag).toBe("Failure");
        expect((yield* store.read("R4")).origins).toEqual(["R2"]);
        expect(
          state.db
            .query("SELECT seq FROM runs JOIN heads ON id=run WHERE name='latestTrajectory'")
            .get(),
        ).toEqual({ seq: 2 });
      }),
    ),
  );
});
