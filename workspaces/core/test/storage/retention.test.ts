import { scoped } from "../fixture.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, budget } from "../check/driver.ts";
import { open } from "../../src/storage/sqlite.ts";
import { publishedHistory } from "../../src/storage/index.ts";
import { collect } from "../../src/storage/retention.ts";
import { service } from "../../src/storage/runs.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
test("tiny retention preserves latest trajectory, pins, and evidence after replay", async () => {
  using repo = fixture();
  await repo.run();
  await repo.run({ calls: 0, fresh: true });
  await repo.run();
  await repo.run();
  await scoped(function* () {
    const state = yield* open(repo.root);
    const store = service(state);
    yield* store.acquire(fingerprint("gc"), false, budget(500));
    const observer = yield* publishedHistory(repo.root);
    if (!observer) return yield* Effect.die("Missing history");
    expect((yield* observer.latest())?.report.run).toBe("R4");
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
    // Retention can remove an archive between a status lookup and its read.
    const before = state.db.serialize();
    expect((yield* Effect.result(observer.read("R1")))._tag).toBe("Failure");
    expect((yield* observer.latest())?.report.run).toBe("R4");
    expect(state.db.serialize()).toEqual(before);
    expect((yield* Effect.result(store.read("R1")))._tag).toBe("Failure");
    expect((yield* store.read("R2")).pi).not.toBeNull();
    expect((yield* Effect.result(store.read("R3")))._tag).toBe("Failure");
    expect((yield* store.read("R4")).origins).toEqual(["R2"]);
    expect(
      state.db
        .query("SELECT seq FROM runs JOIN heads ON id=run WHERE name='latestTrajectory'")
        .get(),
    ).toEqual({ seq: 2 });
  });
});

test("an audit retains its comparison without pinning every ancestor", async () => {
  using repo = fixture((root) =>
    writeFileSync(
      join(root, "src/price.ts"),
      "export function price(ok:boolean){if(ok)return 1;return 0}",
    ),
  );
  const audit = () => repo.run({ calls: 0, fresh: true });
  const first = await audit();
  const second = await audit();
  const third = await audit();
  expect(second.maintenance?.trend?.run).toBe(first.run);
  expect(third.maintenance?.trend?.run).toBe(second.run);
  await scoped(function* () {
    const state = yield* open(repo.root);
    const store = service(state);
    yield* store.acquire(fingerprint("gc"), false, budget(500));
    collect(state, 1, 1);
    expect((yield* Effect.result(store.read(first.run)))._tag).toBe("Failure");
    for (const report of [second, third]) {
      const archive = yield* store.read(report.run);
      expect(archive.report.maintenance?.trend).toEqual(report.maintenance?.trend);
    }
  });
}, 30000);
