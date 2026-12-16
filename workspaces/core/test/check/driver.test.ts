import { test, expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/check/index.ts";
import { check, fixture, type Script } from "./driver.ts";

test("root loss after confirmation cannot erase a failure", async () => {
  using repo = fixture();
  const report = await Effect.runPromise(
    check(repo.root, { calls: 0, red: true, stop: C.problem("lost", "provider") }),
  );
  expect(report.exit).toBe(1);
  expect(report.complete).toBe(false);
  expect(report.gaps.length).toBeGreaterThan(0);
});
test("missing authorization, deadline and stale checkout", async () => {
  using repo = fixture();
  const run = (s: Script) => Effect.runPromise(check(repo.root, s));
  expect((await run({ calls: 0, authorized: false })).exit).toBe(2);
  expect((await run({ calls: 0, wall: 0 })).end).toBe("deadline");
  expect((await run({ calls: 0, edit: true })).stale).toBe(true);
});
