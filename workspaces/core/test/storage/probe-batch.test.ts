import { scoped, write } from "../fixture.ts";
import { expect, test } from "bun:test";
import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Tracer } from "effect";
import { SandboxLive, SandboxService } from "../../src/sandbox/index.ts";
import { config, output } from "../tools/probe.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { service } from "../../src/storage/runs.ts";
import { budget, check, fixture } from "../check/driver.ts";

test.concurrent("multiple hits share a producer proof but the index cannot substitute a different receipt", async () => {
  using repo = fixture((root) =>
    writeFileSync(
      join(root, "tenet.toml"),
      'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"\n',
    ),
  );
  const original = await repo.run({ calls: 0 });
  await scoped(function* () {
    const s = yield* open(repo.root);
    const store = service(s);
    yield* Effect.scoped(
      Effect.gen(function* () {
        assert(store.beginCheck, "Missing check reader");
        yield* store.beginCheck();
        yield* store.acquire(fingerprint("batch"), false, budget(30000));
        const archive = yield* store.read(original.run);
        const verified = yield* store.lookupProbes(original.probes.targets);
        expect(verified.size).toBeGreaterThan(2);
        const [a, b] = verified.entries();
        assert(a && b, "Missing indexed pair");
        const bytes = yield* store.get(b[1]);
        expect(yield* store.put(bytes)).toBe(b[1]);
        expect(s.log?.records.has(b[1])).toBeFalse();
        expect(s.db.query("SELECT run FROM run_objects WHERE digest=?").all(b[1])).toHaveLength(2);
        s.db.query("UPDATE probes SET receipt=? WHERE key=?").run(b[1], a[0]);
        expect(yield* store.lookupProbes([a[0], b[0]])).toEqual(new Map([b]));
        expect((yield* store.lookupProbes([a[0]])).size).toBe(0);
        expect(store.counters?.().decodes).toBe(1);
        writeFileSync(join(s.base, "runs", archive.report.id, "report.json"), "{}");
        expect((yield* store.lookupProbes([b[0]])).size).toBe(0);
      }),
    );
    expect(s.db.query("SELECT count(*) AS n FROM pins").get()).toEqual({ n: 0 });
  });
}, 30000);

const sandbox = Layer.effect(
  SandboxService,
  Effect.gen(function* () {
    const live = yield* Effect.provide(SandboxService, yield* Layer.build(SandboxLive));
    return {
      prepare: (...args) =>
        live.prepare(...args).pipe(
          Effect.map((prepared) => ({
            ...prepared,
            run: () =>
              Effect.succeed(
                output(
                  args[1].argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : "",
                ),
              ),
          })),
        ),
    };
  }),
);

test.concurrent("changing the installation after a warm settlement prevents publication", async () => {
  using repo = fixture((root) => {
    write(root, "tenet.toml", config("typescript@1"));
    write(root, "tsconfig.json", "{}");
    write(root, ".gitignore", "node_modules/\n");
    write(root, "node_modules/helper", "original");
    for (const tool of ["tsc", "oxlint", "oxfmt"])
      write(root, "node_modules/.bin/" + tool, "#!/bin/sh\nexit 0\n");
  });
  const options = { calls: 0, probesOnly: true, sandbox };
  const cold = await repo.run(options);
  const warm = await repo.run(options);
  expect(warm.probes.hits).toBeGreaterThanOrEqual(3);
  expect(warm.probes.launches).toBe(0);
  let changed = false;
  const tracer = Tracer.make({
    span(options) {
      if (options.name === "tenet.tools.validationFence") {
        write(repo.root, "node_modules/helper", "substituted");
        changed = true;
      }
      return Tracer.nativeTracer.span(options);
    },
  });
  const result = await Effect.runPromise(
    check(repo.root, options).pipe(Effect.withTracer(tracer), Effect.result),
  );
  expect(changed).toBeTrue();
  expect(result._tag).toBe("Failure");
  await scoped(function* () {
    const runs = service(yield* open(repo.root));
    expect(yield* runs.latest()).toBe(warm.run);
    expect((yield* runs.read(cold.run)).report).toEqual(cold);
  });
}, 30000);
