import { expect, test } from "bun:test";
import { lstatSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Effect, Tracer } from "effect";
import { SummaryFiles } from "../graph/summary-store.ts";
import { directory, scoped, write } from "../fixture.ts";
import { capture, DerivedSummaryStore, fingerprint } from "../../src/snapshot/index.ts";
import { defaults, type Command } from "../../src/sandbox/index.ts";
import { runner } from "../../src/sandbox/runner.ts";
import { header } from "../../src/tools/key.ts";
import { freeze } from "../../src/sandbox/installation.ts";

test("Bun store shards retain sorted images and reject stale bytes and escaping links", async () => {
  using repo = directory();
  const target = join(repo.root, "node_modules");
  for (let i = 0; i < 32; i++) repo.write("node_modules/.bun/pkg" + i + "/index", "first");
  repo.write("node_modules/@scope/local/index", "local");
  const link = join(target, "@scope/alias");
  symlinkSync("../.bun/pkg0", link);
  const saved = new SummaryFiles(repo.root);
  await scoped(function* () {
    const scope = yield* Effect.scope;
    const scan = (lanes: number) =>
      freeze(repo.root, target, true, scope, lanes, "binding").pipe(
        Effect.provideService(DerivedSummaryStore, saved),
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

test("runtime bytes invalidate probe keys while unchanged physical shards stay warm", async () => {
  using repo = directory();
  const { root } = repo;
  const target = join(root, "node_modules");
  for (let i = 0; i < 24; i++) repo.write("node_modules/pkg" + i + "/index", "before");
  const command: Command = {
    projectRoot: root,
    cwd: ".",
    files: [],
    limits: defaults,
    argv: [join(root, "node")],
    readOnlyLinks: [{ path: "node_modules", target }],
  };
  const store = new SummaryFiles(root);
  const id = fingerprint("inputs");
  const prepare = () =>
    scoped(function* () {
      const view = (yield* capture(root, null)).head;
      const service = yield* runner;
      const scans: Tracer.Span[] = [];
      const tracer = Tracer.make({
        span(options) {
          const span = Tracer.nativeTracer.span(options);
          if (span.name === "tenet.sandbox.fingerprint") scans.push(span);
          return span;
        },
      });
      const prepared = yield* service
        .prepare(view, command)
        .pipe(Effect.provideService(DerivedSummaryStore, store), Effect.withTracer(tracer));
      const { key } = header("tsc", id, defaults, { command, prepared, checker: null, config: id });
      return { key, reused: scans[0]?.attributes.get("reused") };
    });
  write(root, "node", "runtime 26");
  const cold = await prepare();
  write(root, "node", "runtime 24");
  const warm = await prepare();
  expect(warm.key).not.toBe(cold.key);
  const eligible = Array.from(
    { length: 24 },
    (...[, i]) =>
      lstatSync(join(target, "pkg" + i, "index"), { bigint: true }).ctimeNs % 1000000n !== 0n,
  );
  expect(warm.reused).toBe(eligible.filter(Boolean).length);
  repo.write("node_modules/pkg0/index", "edited");
  const edited = await prepare();
  expect(edited.key).not.toBe(warm.key);
  expect(edited.reused).toBe(eligible.slice(1).filter(Boolean).length);
});
