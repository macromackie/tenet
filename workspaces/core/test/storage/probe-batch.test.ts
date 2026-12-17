import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Tracer } from "effect";
import { config, write } from "../tools/probe.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { service } from "../../src/storage/runs.ts";
import { budget, check, fixture } from "../check/driver.ts";

test("multiple hits share a producer proof but the index cannot substitute a different receipt", async () => {
  using repo = fixture((root) =>
    writeFileSync(
      join(root, "tenet.toml"),
      'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"\n',
    ),
  );
  const original = await Effect.runPromise(check(repo.root, { calls: 0, authorized: false }));
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const s = yield* open(repo.root);
        const store = service(s);
        yield* Effect.scoped(
          Effect.gen(function* () {
            if (!store.lookupProbes || !store.beginCheck) throw Error("Missing batch lookup");
            yield* store.beginCheck();
            yield* store.acquire(fingerprint("batch"), false, budget(30000));
            const archive = yield* store.read(original.run);
            const verified = yield* store.lookupProbes(original.probes.targets);
            expect(verified.size).toBeGreaterThan(2);
            const [a, b] = verified.entries();
            if (!a || !b) throw Error("Missing indexed pair");
            s.db.query("UPDATE probes SET receipt=? WHERE key=?").run(b[1], a[0]);
            expect(yield* store.lookupProbes([a[0], b[0]])).toEqual(new Map([b]));
            expect(yield* store.lookupProbe(a[0])).toBeNull();
            expect(store.counters?.().decodes).toBe(1);
            writeFileSync(join(s.base, "runs", archive.report.id, "report.json"), "{}");
            expect(yield* store.lookupProbe(b[0])).toBeNull();
          }),
        );
        expect(s.db.query("SELECT count(*) AS n FROM pins").get()).toEqual({ n: 0 });
      }),
    ),
  );
}, 30000);

test("changing the installation after a warm settlement prevents publication", async () => {
  using repo = fixture((root) => {
    write(root, "tenet.toml", config("typescript@1"));
    write(root, "tsconfig.json", "{}");
    write(root, ".gitignore", "node_modules/\n");
    write(root, "node_modules/helper", "original");
    for (const tool of ["tsc", "oxfmt", "oxlint"]) {
      const body = tool === "oxlint" ? 'echo \'{"diagnostics":[],"number_of_files":1}\'' : "exit 0";
      write(root, "node_modules/.bin/" + tool, "#!/bin/sh\n" + body + "\n");
    }
  });
  const options = { calls: 0, authorized: false };
  const cold = await Effect.runPromise(check(repo.root, options));
  const warm = await Effect.runPromise(check(repo.root, options));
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
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const runs = service(yield* open(repo.root));
        expect(yield* runs.latest()).toBe(warm.run);
        expect((yield* runs.read(cold.run)).report).toEqual(cold);
      }),
    ),
  );
}, 30000);
