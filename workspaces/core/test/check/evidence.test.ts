import { scoped } from "../fixture.ts";
import { expect, test } from "bun:test";
import { validateSpan } from "../../src/check/index.ts";
import { validateCommand } from "../../src/check/checklist/commands.ts";
import { probeStore } from "../../src/check/history/run-store.ts";
import { Effect } from "effect";
import { fingerprint } from "../../src/snapshot/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { service } from "../../src/storage/runs.ts";
import { fixture, budget } from "./driver.ts";
test("UTF-16 exclusive columns reject split scalars, forged bytes and wrong anchors", () => {
  const bytes = Buffer.from("a😀b\r\nπ");
  const loc = { path: "a.ts", line: 1, column: 2, endLine: 1, endColumn: 4 };
  expect(validateSpan(bytes, loc, "😀", 1, 5)).toBeTrue();
  expect(validateSpan(bytes, { ...loc, column: 3 }, "\ude00")).toBeFalse();
  expect(validateSpan(bytes, loc, "😀", 1, 3)).toBeFalse();
  expect(validateSpan(bytes, loc, "b")).toBeFalse();
  expect(validateSpan(bytes, { ...loc, endLine: 2, endColumn: 2 }, "😀b\r\nπ")).toBeTrue();
});
test("strict commands and corrupt receipt objects grant no proof", async () => {
  using repo = fixture();
  await scoped(function* () {
    const store = service(yield* open(repo.root));
    const key = fingerprint("key");
    yield* store.acquire(key, false, budget(500));
    const object = yield* store.put(Buffer.from("{}"));
    const cache = probeStore({
      ...store,
      lookupProbes: () => Effect.succeed(new Map([[key, object]])),
    });
    expect(yield* cache.get(key)).toBeNull();
    expect(
      (yield* Effect.result(validateCommand({ kind: "begin", parts: [], forged: true })))._tag,
    ).toBe("Failure");
  });
});
