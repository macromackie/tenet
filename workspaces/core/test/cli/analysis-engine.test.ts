import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Deferred, Effect, Fiber, Layer, Option } from "effect";
import { verifier } from "../check/driver.ts";
import { dependencies } from "../../src/check/history/dependencies.ts";
import { AnalysisEngine } from "../../src/check/index.ts";
import { connect, isolatedAnalysisLayer } from "../../src/cli/analysis-client.ts";
import { frozen, type Init } from "../../src/cli/analysis-protocol.ts";
import {
  DerivedSummaryStore,
  fingerprint,
  hashBytes,
  type DerivedSummaryIdentity,
  type Digest,
} from "../../src/snapshot/index.ts";
import { analysisSummaries } from "../../src/storage/index.ts";
import { acquire } from "../../src/storage/lease.ts";
import { open as database } from "../../src/storage/sqlite.ts";
import { summaries } from "../../src/storage/summaries.ts";
import { defaults, ProbeService } from "../../src/tools/index.ts";
import { committed, fixture, functionBody, scoped, write, effectTest } from "../fixture.ts";
import * as P from "../tools/probe.ts";

const rule = "universal@1#function-ceiling";
const files = { "tenet.toml": P.config("universal@2"), "a.ts": functionBody(51) };

function init({ project, plan }: P.Inventory): Init {
  return {
    type: "init",
    root: project.revision.root,
    ...frozen(project),
    plan,
    fresh: false,
    limits: defaults,
    deadlineMs: Date.now() + 15000,
  };
}

type Relations = { root: string; frames: Map<Digest, Uint8Array> };
const verifyRelations = Effect.fnUntraced(function* ({ root, frames }: Relations) {
  const { store } = summaries(yield* database(root));
  for (const [key, data] of frames) yield* store.ingest(key, data);
  let hits = 0;
  const input = yield* P.inventory(root, "changed").pipe(
    Effect.provideService(DerivedSummaryStore, {
      read: store.read,
      observe(family, outcome) {
        if (family === "relations" && outcome === "hit") hits++;
      },
    }),
  );
  const probes = yield* P.open(input);
  const claim = input.plan.claims.find((c) => c.clause === "test#one");
  if (!claim) return yield* Effect.die("Missing test claim");
  const ctx = { ...input, verifier, probes, menu: probes.menu };
  const refs = { workers: [], evidence: [], consultations: [], deliveries: [] };
  const warm = yield* dependencies(ctx, claim, refs);
  expect(hits).toBe(2);
  expect(warm).toEqual(yield* dependencies({ ...ctx, fresh: true }, claim, refs));
});

function timer() {
  let prior = performance.now();
  let lag = 0;
  let ticks = 0;
  const interval = setInterval(() => {
    const now = performance.now();
    lag = Math.max(lag, now - prior - 10);
    prior = now;
    ticks++;
  }, 10);
  return {
    [Symbol.dispose]() {
      clearInterval(interval);
    },
    check() {
      expect(ticks).toBeGreaterThan(2);
      expect(Math.max(lag, performance.now() - prior - 10)).toBeLessThan(80);
    },
  };
}

function reaped(pid: number) {
  expect(pid).not.toBe(process.pid);
  expect(() => process.kill(pid, 0)).toThrow(/ESRCH|no such process/iu);
}

function parentSecrets() {
  const keys = ["OPENROUTER_API_KEY", "GH_TOKEN", "GITHUB_TOKEN", "TENET_PUBLIC_RELEASE_TOKEN"];
  const old = keys.map((k) => [k, process.env[k]] as const);
  for (const key of keys) process.env[key] = "only-in-parent";
  return {
    [Symbol.dispose]() {
      for (const [key, value] of old) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

test("one credential-free child runs probes and warming without stalling host timers or writing history", async () => {
  using secrets = parentSecrets();
  void secrets;
  const pid = await scoped(function* () {
    const root = yield* committed({
      ...files,
      ".contracts/test/CONTRACT.md":
        '---\nid: test\nkind: package\nowner: test\ngoverns: ["**/*.ts"]\n---\n## One {#one}\nKeep it short.\n',
    });
    for (let n = 0; n < 80; n++) write(root, "f" + n + ".ts", 'import "./a";\n' + functionBody(40));
    const input = yield* P.inventory(root, "changed");
    const probes = yield* P.open(input);
    const id = P.target(probes, "universal@2#zero-junk");
    const expected = yield* probes.await(id);
    const frames = new Map<Digest, Uint8Array>();
    using clock = timer();
    const child = yield* connect({
      init: init(input),
      ingest: (key, data) =>
        Effect.sync(() => {
          frames.set(key, data);
        }),
    });
    const openClaims = input.plan.claims.map((c) => c.id);
    const [status, claims, probe] = yield* Effect.all(
      [
        child.rpc({ type: "warmStatus", fresh: false }),
        child.rpc({ type: "prewarmClaims", openClaims }),
        child.rpc({ type: "runProbe", target: id, prior: [] }),
      ],
      { concurrency: 3 },
    );
    clock.check();
    expect(status.type).toBe("complete");
    expect(claims.type).toBe("complete");
    expect(probe.type).toBe("probeResult");
    if (probe.type !== "probeResult") return yield* Effect.die("Missing probe");
    expect(hashBytes(probe.receiptBytes)).toBe(expected.object);
    expect(existsSync(join(root, ".tenet"))).toBeFalse();
    yield* verifyRelations({ root, frames });
    return child.pid;
  });
  reaped(pid);
}, 30000);

effectTest(
  "the host joins embedded misses once, publishes identical bytes and serves verified cache hits",
  function* () {
    const root = yield* fixture(files);
    const cache = summaries(yield* database(root));
    const input = yield* P.inventory(root);
    const local = P.memory(),
      host = P.memory();
    const original = yield* P.open(input, undefined, local.store);
    const id = P.target(original, rule);
    const expected = yield* original.await(id);
    let ingested = 0,
      puts = 0;
    const store = {
      ...host.store,
      put: (data: Uint8Array) => {
        puts++;
        return host.store.put(data);
      },
    };
    const layer = yield* Layer.build(isolatedAnalysisLayer(root, {}));
    const service = yield* Effect.provide(ProbeService, layer);
    const engine = yield* Effect.provide(AnalysisEngine, layer);
    const start = service.open(input.project, input.plan, store, false, defaults).pipe(
      Effect.provideService(DerivedSummaryStore, {
        ...cache.store,
        ingest(key, data) {
          ingested++;
          return cache.store.ingest(key, data);
        },
      }),
    );
    const probes = yield* start;
    yield* probes.start(id);
    const [a, b] = yield* Effect.all([probes.await(id), probes.await(id)], { concurrency: 2 });
    expect(a).toEqual(expected);
    expect(b).toEqual(a);
    expect(puts).toBe(1);
    expect(host.bytes.get(a.object)).toEqual(local.bytes.get(a.object));
    expect(host.index.get(id)).toBe(a.object);
    yield* engine.prewarmClaims({ ...input, openClaims: input.plan.claims.map((c) => c.id) });
    yield* engine.warmStatus({ ...input, fresh: false });
    expect(ingested).toBeGreaterThan(0);
    const repeat = yield* start;
    yield* repeat.validate?.() ?? Effect.void;
    expect(yield* repeat.peek(id)).toMatchObject({ state: "settled", hit: true });
    expect((yield* repeat.await(id)).hit).toBeTrue();
    expect(puts).toBe(1);
    expect(existsSync(join(root, ".tenet/v2/summaries"))).toBeFalse();
  },
);

effectTest("snapshot drift rejects init and the host uses its original dirty bytes", function* () {
  const root = yield* fixture(files);
  const input = yield* P.inventory(root);
  const original = yield* P.open(input);
  const id = P.target(original, rule);
  write(root, "a.ts", functionBody(10));
  const rejected = yield* Effect.result(Effect.scoped(connect({ init: init(input) })));
  expect(rejected._tag).toBe("Failure");
  const service = yield* Effect.provide(ProbeService, isolatedAnalysisLayer(root, {}));
  const { project, plan } = input;
  const probes = yield* service.open(project, plan, P.memory().store, false, defaults);
  expect(yield* probes.await(id)).toEqual(yield* original.await(id));
  expect((yield* probes.await(id)).receipt.diagnostics).toHaveLength(1);
});

effectTest(
  "scope interruption reaps a busy child and child death releases pending calls",
  function* () {
    const root = yield* fixture(files);
    const input = yield* P.inventory(root);
    const request = init(input);
    const started = yield* Deferred.make<number>();
    const task = Effect.gen(function* () {
      const child = yield* connect({ init: request });
      yield* Deferred.succeed(started, child.pid);
      yield* child.rpc({ type: "prewarmClaims", openClaims: input.plan.claims.map((c) => c.id) });
      yield* Effect.never;
    });
    const fiber = yield* Effect.forkScoped(Effect.scoped(task));
    const pid = yield* Deferred.await(started);
    // A stopped process cannot respond to IPC or SIGTERM.
    process.kill(pid, "SIGSTOP");
    yield* Fiber.interrupt(fiber);
    reaped(pid);
    const child = yield* connect({ init: request });
    const call = yield* child
      .rpc({ type: "warmStatus", fresh: false })
      .pipe(Effect.result, Effect.forkScoped({ startImmediately: true }));
    process.kill(child.pid, "SIGKILL");
    const outcome = yield* Fiber.join(call).pipe(Effect.timeoutOption(2000));
    expect(Option.getOrUndefined(outcome)?._tag).toBe("Failure");
  },
);

test("ingest copies compressed frames, enforces capacity and publishes only under a lease", () =>
  scoped(function* () {
    const root = yield* fixture(files);
    const s = yield* database(root);
    const hash = fingerprint("test");
    const id: DerivedSummaryIdentity = {
      schema: "tenet.analysis/1",
      key: hash,
      producer: hash,
      extractor: hash,
    };
    const bytes = Buffer.from("analysis".repeat(1000));
    const frames = new Map<Digest, Buffer>();
    const reader = yield* analysisSummaries(root, (key, data) => frames.set(key, data));
    yield* reader.write(id, bytes);
    const key = fingerprint(id);
    const compressed = frames.get(key);
    if (!compressed) return yield* Effect.die("No summary frame");
    const host = summaries(s, compressed.length + 36);
    yield* host.store.ingest(key, compressed);
    yield* host.store.ingest(key, compressed);
    expect((yield* Effect.result(host.store.ingest(fingerprint("second"), compressed)))._tag).toBe(
      "Failure",
    );
    compressed.fill(0);
    expect(yield* host.store.read(id)).toEqual(bytes);
    expect(yield* summaries(s).store.read(id)).toBeNull();
    const startedMs = Date.now();
    const lease = yield* acquire(s, fingerprint("lease"), false, {
      startedMs,
      deadlineMs: startedMs + 30000,
    });
    if (!("token" in lease)) return yield* Effect.die("No lease");
    yield* host.flush(lease);
    const next = yield* analysisSummaries(root, () => {});
    expect(yield* next.read(id)).toEqual(bytes);
  }));

test("native tools still use the supplied sandbox and never require a child", () =>
  scoped(function* () {
    const root = yield* fixture({
      "tenet.toml": P.config("typescript@1"),
      "tsconfig.json": "{}",
      "index.ts": "export {}",
    });
    const { project, plan } = yield* P.inventory(root);
    let calls = 0;
    const sandbox = P.fake(() => {
      calls++;
      return Effect.succeed(P.output());
    });
    const service = yield* Effect.provide(ProbeService, isolatedAnalysisLayer(root, { sandbox }));
    const probes = yield* service.open(project, plan, P.memory().store, false, defaults);
    const result = yield* probes.await(P.target(probes, "tsc"));
    expect(result.receipt.exit).toBe(0);
    expect(calls).toBe(1);
  }));
