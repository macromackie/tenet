import { test, expect } from "bun:test";
import { Context, Effect, Latch, Layer, Option, Schema, Tracer } from "effect";
import * as C from "../../src/check/index.ts";
import { DependencyManifest } from "../../src/check/history/dependencies.ts";
import { Roots } from "../../src/check/history/sealed-run.ts";
import { ChecklistPlan } from "../../src/contracts/index.ts";
import { SandboxLive, SandboxService } from "../../src/sandbox/index.ts";
import { hashBytes } from "../../src/snapshot/index.ts";
import { openHistory, storageLayer } from "../../src/storage/index.ts";
import { defaults, ProbeService } from "../../src/tools/index.ts";
import { config, fake, output } from "../tools/probe.ts";
import { direct, reviewServices, script } from "../review/harness.ts";
import { scoped, write } from "../fixture.ts";
import { check, fixture, policy, policyPath, source } from "./driver.ts";

test.concurrent("installation workers start before generated history verification and planning", async () => {
  using repo = fixture((root) => {
    write(root, "tenet.toml", config("typescript@1") + '[roles]\ngenerated=["types.ts"]\n');
    write(root, ".gitignore", "node_modules/\ntypes.ts\n");
    for (let i = 0; i < 24; i++) write(root, "node_modules/.bun/pkg" + i + "/lib", "ok");
  });
  const script = { calls: 0, scope: "changed" as const };
  const first = await repo.run(script);
  const events: string[] = [];
  const tracer = Tracer.make({
    span(options) {
      events.push(options.name);
      return Tracer.nativeTracer.span(options);
    },
  });
  const second = await Effect.runPromise(check(repo.root, script).pipe(Effect.withTracer(tracer)));
  expect(second.replayedFrom).toBe(first.run);
  const launch = events.indexOf("tenet.sandbox.workerLaunch");
  expect(launch).toBeGreaterThanOrEqual(0);
  const baseline = events.indexOf("tenet.storage.baseline");
  const planning = events.indexOf("tenet.contracts.plan");
  expect(baseline).toBeGreaterThan(launch);
  expect(planning).toBeGreaterThan(baseline);
  expect(events.indexOf("tenet.storage.read")).toBeGreaterThan(planning);
  const beforePlan = events.slice(0, events.indexOf("tenet.contracts.plan"));
  expect(beforePlan.filter((name) => name === "tenet.snapshot.current")).toHaveLength(2);
});

test.concurrent("an installation edit during planning prevents review under a stale tool identity", async () => {
  using repo = fixture((root) => {
    write(root, "tenet.toml", config("typescript@1"));
    write(root, ".gitignore", "node_modules/\n");
    write(root, "tsconfig.json", "{}");
    write(root, "node_modules/.bin/tsc", "#!/bin/sh\nexit 0\n");
    write(root, "node_modules/helper", "original");
  });
  const sandbox = Layer.effect(
    SandboxService,
    Effect.gen(function* () {
      const live = Context.get(yield* Layer.build(SandboxLive), SandboxService);
      const prewarm = live.prewarm;
      if (!prewarm) return yield* Effect.die("Missing installation prewarm");
      const opening = yield* Latch.make();
      const edit = Effect.sync(() => repo.write("node_modules/helper", "edited"));
      return {
        prewarm: (...args) =>
          prewarm(...args).pipe(Effect.andThen(opening.await), Effect.andThen(edit)),
        prepare: (...args) => Effect.andThen(opening.open, live.prepare(...args)),
      };
    }),
  );
  const script = { calls: 0, sandbox };
  const error = await Effect.runPromise(
    check(repo.root, script).pipe(Effect.flip, Effect.timeout(3000)),
  );
  expect(error.message).toContain("node_modules/helper");
  expect(script.calls).toBe(0);
});

test.concurrent("isolated analysis warms open claims first and releases unfinished status work", async () => {
  using repo = fixture();
  const events: string[] = [];
  const engine: C.AnalysisEngineShape = {
    prewarmClaims: ({ openClaims }) => Effect.sync(() => events.push(...openClaims)),
    warmStatus: ({ fresh }) =>
      Effect.gen(function* () {
        events.push(fresh ? "fresh" : "warm");
        yield* Effect.never;
      }).pipe(Effect.ensuring(Effect.sync(() => events.push("released")))),
  };
  const run = check(repo.root, { calls: 0, fresh: true }).pipe(
    Effect.provideService(C.AnalysisEngine, engine),
    Effect.timeout(3000),
  );
  const report = await Effect.runPromise(run);
  expect(report.exit).toBe(0);
  expect(events).toEqual([...report.claims.map((c) => c.id), "fresh", "released"]);
});

function delayFirstManifest(root: string) {
  return Layer.effectContext(
    Effect.gen(function* () {
      const context = yield* Layer.build(storageLayer(root));
      const store = Context.get(context, C.RunStore);
      const manifest = Schema.decodeUnknownOption(Schema.fromJsonString(DependencyManifest));
      const written = yield* Latch.make();
      let first = true;
      const put = Effect.fnUntraced(function* (data: Uint8Array) {
        if (Option.isNone(manifest(new TextDecoder().decode(data)))) return yield* store.put(data);
        if (first) {
          first = false;
          yield* written.await.pipe(Effect.timeout(2000), Effect.interruptible, Effect.orDie);
        }
        const id = yield* store.put(data);
        yield* written.open;
        return id;
      });
      const fallback = { ...store, put };
      delete fallback.putMany;
      return Context.add(context, C.RunStore, fallback);
    }),
  );
}

function challengeBatch(session: C.Session, batches: number[]) {
  return Effect.fnUntraced(function* (ops: readonly C.Op[]) {
    const [first, second] = ops;
    if (!first || !second) return yield* C.problem("Expected a batch");
    const before = yield* session.snapshot();
    const conflict = { ...second, key: first.key };
    const rejected = yield* Effect.result(session.commitBatch([...ops, conflict]));
    expect(rejected._tag).toBe("Failure");
    expect(yield* session.snapshot()).toEqual(before);
    const replies = yield* session.commitBatch(ops);
    const retry = yield* session.commitBatch(ops.toReversed());
    expect(retry).toEqual(replies.toReversed());
    batches.push(ops.length);
    return replies;
  });
}

test.concurrent("provider loss drains one atomic receipt batch with independently retryable operations", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("typescript@1"));
  repo.write("tsconfig.json", "{}");
  const sandbox = fake(({ argv }) =>
    Effect.succeed(
      argv[0] === "tsc" ? output("src/mail.ts(1,1): error TS2322: Invalid type.\n", 2) : output(),
    ),
  );
  const batches: number[] = [];
  const root = repo.root;
  const run = Effect.gen(function* () {
    const coordinator = yield* C.Coordinator;
    const service = yield* ProbeService;
    const open = Effect.fnUntraced(function* (job: C.ReviewJob) {
      const session = yield* coordinator.open(job);
      return {
        ...session,
        coordinate: () => Effect.fail(C.problem("Lost provider", "provider")),
        commitBatch: challengeBatch(session, batches),
      };
    });
    return yield* C.driver({ root, scope: "all", base: null, fresh: true, limits: defaults }).pipe(
      Effect.provideService(C.Coordinator, { ...coordinator, open }),
      Effect.provideService(ProbeService, {
        open: (...args) =>
          service
            .open(...args)
            .pipe(Effect.map((probes) => ({ ...probes, await: () => Effect.never }))),
      }),
    );
  }).pipe(
    Effect.provide(reviewServices(root, script(direct).stream, undefined, sandbox)),
    Effect.provideService(C.Progress, { emit: () => Effect.void }),
  );
  const report = await Effect.runPromise(run);
  expect(report.findings.some((f) => f.code.includes("2322"))).toBeTrue();
  expect(batches).toEqual([report.probes.targets.length]);
});

function twoClaims() {
  return fixture((root) =>
    write(root, policyPath, policy + "\n## Cancellation {#cancel}\nStop on cancellation."),
  );
}

test.concurrent("rejecting the single batch of claim proofs leaves history unpublished", async () => {
  using repo = twoClaims();
  const batches: number[] = [];
  const rejected = Layer.effectContext(
    Effect.gen(function* () {
      const ctx = yield* Layer.build(storageLayer(repo.root));
      return Context.add(ctx, C.RunStore, {
        ...Context.get(ctx, C.RunStore),
        putMany(items) {
          batches.push(items.length);
          return Effect.fail(C.problem("Rejected claim proofs"));
        },
      });
    }),
  );
  const error = await Effect.runPromise(Effect.flip(check(repo.root, { calls: 0 }, rejected)));
  expect(error.message).toBe("Rejected claim proofs");
  expect(batches).toEqual([4]);
  await scoped(function* () {
    expect(yield* (yield* openHistory(repo.root)).latest()).toBeNull();
  });
});

test.concurrent("out-of-order manifest writes preserve sealed claim order and replay roots", async () => {
  using repo = twoClaims();
  const result = await Effect.runPromise(
    check(repo.root, { calls: 0 }, delayFirstManifest(repo.root)),
  );
  const replay = await repo.run();
  expect(replay.replayedFrom).toBe(result.run);
  expect(replay.diagnostics?.prePublication?.finalization?.packWrites).toBe(0);
  await scoped(function* () {
    const store = yield* openHistory(repo.root);
    const original = yield* store.read(result.run);
    const { dependencyRoots, plan } = original.seal;
    const expected = (yield* C.parse(ChecklistPlan, yield* original.get(plan))).claims.map(
      (c) => c.id,
    );
    const roots = yield* C.parse(Roots, yield* original.get(dependencyRoots));
    expect(expected.length).toBeGreaterThan(1);
    expect(result.claims.map((claim) => claim.id)).toEqual(expected);
    expect(roots.claims.map((entry) => entry.id)).toEqual(expected);
    const repeated = yield* store.read(replay.run);
    expect(repeated.seal.dependencyRoots).toBe(dependencyRoots);
    expect(yield* repeated.get(hashBytes(Buffer.from(source)))).toEqual(
      new TextEncoder().encode(source),
    );
  });
}, 10000);

test.concurrent("root loss after confirmation cannot erase a failure", async () => {
  using repo = fixture();
  const report = await Effect.runPromise(
    check(repo.root, { calls: 0, red: true, stop: C.problem("lost", "provider") }),
  );
  expect(report.exit).toBe(1);
  expect(report.complete).toBe(false);
  expect(report.gaps.length).toBeGreaterThan(0);
});
test.concurrent("provider outage, deadline and stale checkout", async () => {
  using repo = fixture();
  const { run } = repo;
  const interrupted = await run({ calls: 0, unavailable: true });
  expect(interrupted.exit).toBe(2);
  expect(interrupted.verification).toEqual({
    schema: "tenet.verification/1",
    expected: interrupted.claims.map(({ id }) => ({ id, binding: "semantic" })),
    deterministicComplete: true,
    semanticComplete: false,
  });
  expect((await run({ calls: 0, wall: 0 })).end).toBe("deadline");
  expect(await run({ calls: 0, edit: true })).toMatchObject({
    stale: true,
    verification: { deterministicComplete: false, semanticComplete: false },
  });
});
