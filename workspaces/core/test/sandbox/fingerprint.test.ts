import { expect, test } from "bun:test";
import { symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { directory, scoped } from "../fixture.ts";
import { DerivedSummaryStore } from "../../src/snapshot/index.ts";
import { Binaries } from "../../src/sandbox/installation-inventory.ts";
import { freeze } from "../../src/sandbox/installation.ts";

test("Bun store shards retain sorted images and reject stale bytes and escaping links", async () => {
  using repo = directory();
  const target = join(repo.root, "node_modules");
  for (let i = 0; i < 32; i++) repo.write("node_modules/.bun/pkg" + i + "/index", "first");
  repo.write("node_modules/@scope/local/index", "local");
  const link = join(target, "@scope/alias");
  symlinkSync("../.bun/pkg0", link);
  let saved: Uint8Array | null = null;
  await scoped(function* () {
    const scope = yield* Effect.scope;
    const scan = (lanes: number) =>
      freeze(repo.root, target, true, scope, lanes, "binding").pipe(
        Effect.provideService(Binaries, [{ path: "tool", mode: 493, stamp: "1", digest: "d" }]),
        Effect.provideService(DerivedSummaryStore, {
          read: () => Effect.succeed(saved),
          write: (identity, data) =>
            Effect.sync(() => {
              saved = data;
              return identity.key;
            }),
        }),
      );
    const cold = yield* scan(1);
    repo.write("node_modules/.bun/pkg0/.cache/ignored", "ignored");
    const warm = yield* scan(4);
    expect(warm.digest).toBe(cold.digest);
    expect(warm.image.files).toEqual(cold.image.files);
    expect(warm.image.files).toHaveLength(33);
    expect(warm.image.destinations.get(link)).toBe(join(target, ".bun/pkg0"));
    repo.write("node_modules/.bun/pkg0/index", "other");
    expect((yield* Effect.flip(warm.validate))._tag).toBe("ChangedIdentityError");
    const edited = yield* scan(2);
    expect(edited.digest).not.toBe(cold.digest);
    expect(edited.digest).toBe((yield* freeze(repo.root, target, true, scope)).digest);
    unlinkSync(link);
    symlinkSync("../../..", link);
    expect(yield* Effect.flip(scan(4))).toMatchObject({
      _tag: "SandboxInvalidError",
      message: "Dependency link outside project: " + link,
    });
  });
});
