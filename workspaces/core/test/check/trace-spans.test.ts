import { expect, test } from "bun:test";
import { chmodSync, lstatSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Clock, Effect, Tracer } from "effect";
import { ChecklistDoc, decode, parse } from "../../src/check/index.ts";
import { Timings } from "../../src/check/checklist/diagnostics.ts";
import { Phases } from "../../src/check/run/phases.ts";
import { readTraceSidecar, tracePublication } from "../../src/cli/trace-sidecar.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { openHistory } from "../../src/storage/index.ts";
import { collect } from "../../src/storage/retention.ts";
import { service } from "../../src/storage/runs.ts";
import { open } from "../../src/storage/sqlite.ts";
import { ProbeReceipt } from "../../src/tools/index.ts";
import { effectTest, scoped } from "../fixture.ts";
import { config } from "../tools/probe.ts";
import { budget, check, fixture } from "./driver.ts";

test.concurrent("the sealed checklist retains startup and labeled probe intervals", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("universal@1"));
  const before = Date.now();
  const result = await repo.run();
  const after = Date.now();
  const { doc, receipt } = await scoped(function* () {
    const history = yield* openHistory(repo.root);
    const archive = yield* history.read(result.run);
    const doc = yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document));
    const probe = doc.settledProbes[0];
    if (!probe) throw Error("Missing settled probe");
    const receipt = yield* parse(ProbeReceipt, yield* archive.get(probe.object));
    return { doc, receipt };
  });
  const spans = doc.timings?.spans ?? [];
  const names = spans.map((span) => span.name);
  expect(names).toContain("tenet.snapshot.capture");
  expect(names).toContain("tenet.contracts.plan");
  expect(names).toContain("tenet.storage.acquire");
  expect(names).toContain("tenet.tools.validateReceipts");
  expect(names).toContain("tenet.check.stage");
  expect(names).toContain("tenet.check.dependencies");
  expect(names).not.toContain("tenet.graph.parse");
  expect(spans).toContainEqual(
    expect.objectContaining({
      name: "tenet.tools.run",
      label: receipt.adapter,
      outcome: receipt.result,
    }),
  );
  for (const span of spans) {
    expect(span.startedMs).toBeGreaterThanOrEqual(before - 1);
    expect(span.endedMs).toBeGreaterThanOrEqual(span.startedMs);
    expect(span.endedMs).toBeLessThanOrEqual(after + 1);
  }
});

test.concurrent("a mode change after replay reopens before reconstructing dependencies", async () => {
  using repo = fixture();
  const first = await repo.run();
  expect((await repo.run()).replayedFrom).toBe(first.run);
  chmodSync(join(repo.root, "src/mail.ts"), 0o755);
  const edited = await repo.run();
  expect(edited.claims[0]?.why).toContainEqual(
    expect.objectContaining({ kind: "file", key: "head/src/mail.ts" }),
  );
  const spans = await scoped(function* () {
    const history = yield* openHistory(repo.root);
    const archive = yield* history.read(edited.run);
    const doc = yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document));
    return doc.timings?.spans ?? [];
  });
  const prior = spans.find((s) => s.name === "tenet.check.validatePrior");
  expect(prior).toBeDefined();
  expect(spans.some((s) => s.name === "tenet.check.validateReplay")).toBeTrue();
  expect(spans.some((s) => s.name === "tenet.storage.read")).toBeTrue();
  const dependencies = spans.filter((s) => s.name === "tenet.check.dependencies");
  expect(dependencies.length).toBeGreaterThan(0);
  expect(dependencies.some((s) => s.parent === prior?.id)).toBeFalse();
});

effectTest("legacy timings decode without a span list", function* () {
  const legacy = {
    reviewMs: 10,
    llmMs: 8,
    maintenanceMs: 0,
    probesMs: 3,
    finalizationMs: 2,
    requests: [],
  };
  expect(yield* decode(Timings, legacy)).toEqual(legacy);
});

effectTest("spans share the request clock and link across omitted ancestors", function* () {
  const phases = new Phases(0);
  const work = Effect.gen(function* () {
    const parent = yield* Effect.currentSpan;
    const startedMs = yield* Clock.currentTimeMillis;
    const child = yield* Effect.currentSpan.pipe(
      Effect.withSpan("tenet.review.delegate"),
      Effect.withSpan("tenet.graph.operations"),
    );
    const endedMs = yield* Clock.currentTimeMillis;
    return { parent, child, startedMs, endedMs };
  });
  const { parent, child, startedMs, endedMs } = yield* work.pipe(
    Effect.withSpan("tenet.check.coordinate"),
    Effect.withTracer(phases.trace(Tracer.nativeTracer)),
  );
  const timings = phases.timings([
    { role: "root", startedMs, endedMs, status: "settled", conversation: 1, entry: 1 },
  ]);
  const request = timings.requests[0];
  if (!request || request.endedMs === null) throw Error("Missing completed request");
  expect(timings.spans).toHaveLength(2);
  expect(timings.spans.find((span) => span.id === parent.spanId)?.parent).toBeNull();
  const nested = timings.spans.find((span) => span.id === child.spanId);
  expect(nested?.parent).toBe(parent.spanId);
  expect(nested?.startedMs).toBeGreaterThanOrEqual(request.startedMs - 1);
  expect(nested?.endedMs).toBeLessThanOrEqual(request.endedMs + 1);
});

effectTest(
  "Pi overflow preserves lifecycle capacity and links through a dropped parent",
  function* () {
    const phases = new Phases(0);
    const work = Effect.gen(function* () {
      for (let i = 0; i < 780; i++) {
        yield* Effect.void.pipe(Effect.withSpan("tenet.graph.parse"));
        yield* Effect.void.pipe(Effect.withSpan("pi.durable.phase"));
      }
      const child = yield* Effect.currentSpan.pipe(
        Effect.withSpan("tenet.review.assignment"),
        Effect.withSpan("tenet.review.read"),
      );
      for (let i = 0; i < 800; i++) {
        yield* Effect.void.pipe(Effect.withSpan("tenet.check.validatePrior"));
        yield* Effect.void.pipe(Effect.withSpan("tenet.check.dependencies"));
      }
      for (const name of [
        "tenet.snapshot.captureGenerated",
        "tenet.sandbox.prewarm",
        "tenet.tools.executeProbe",
      ])
        yield* Effect.void.pipe(Effect.withSpan(name));
      yield* Effect.annotateCurrentSpan({ shards: 2366, reused: 2366 }).pipe(
        Effect.withSpan("tenet.sandbox.fingerprint"),
      );
      for (let i = 0; i < 520; i++)
        yield* Effect.void.pipe(Effect.withSpan("tenet.sandbox.execute"));
      return { child, parent: yield* Effect.currentSpan };
    });
    const { child, parent } = yield* work.pipe(
      Effect.withSpan("tenet.check.coordinate"),
      Effect.withTracer(phases.trace(Tracer.nativeTracer)),
    );
    const { spans } = phases.timings([]);
    const names = spans.map((s) => s.name);
    expect(names).toContain("tenet.snapshot.captureGenerated");
    expect(names).toContain("tenet.sandbox.prewarm");
    expect(names).toContain("tenet.tools.executeProbe");
    expect(names.filter((name) => name === "tenet.check.validatePrior")).toHaveLength(8);
    expect(spans.find((s) => s.name === "tenet.sandbox.fingerprint")?.detail).toContain(
      '"reused":2366',
    );
    const summary = spans.find((s) => s.name === "tenet.trace.summary")?.detail;
    expect(summary).toContain('"count":800');
    expect(summary).toContain('"pi.durable.phase":12');
    expect(spans.filter((s) => s.name === "pi.durable.phase")).toHaveLength(768);
    expect(spans.find((s) => s.id === child.spanId)?.parent).toBe(parent.spanId);
    expect(spans).toEqual(
      spans.toSorted((a, b) => a.startedMs - b.startedMs || a.id.localeCompare(b.id)),
    );
  },
);

effectTest(
  "Pi phases retain tool attribution and end attributes without arbitrary data",
  function* () {
    const phases = new Phases(0);
    const attributes = {
      "task.name": "pi.tool",
      phase: "execute",
      conversation: 3,
      payload: "confidential",
    };
    yield* Effect.annotateCurrentSpan({ "tool.name": "report", outcome: "done" }).pipe(
      Effect.withSpan("pi.durable.phase", { attributes }),
      Effect.withTracer(phases.trace(Tracer.nativeTracer)),
    );
    const { spans } = yield* decode(Timings, phases.timings([]));
    expect(spans?.[0]).toMatchObject({
      label: "report",
      detail: "pi.tool · execute",
      conversation: 3,
      outcome: "done",
    });
    expect(JSON.stringify(spans)).not.toContain("confidential");
  },
);

effectTest("only publication spans go into private traces and retire with their run", function* () {
  using repo = fixture();
  const startedMs = Date.now();
  const run = () =>
    check(repo.root, { calls: 0, fresh: true }).pipe(tracePublication(repo.root, startedMs));
  const first = yield* run();
  const trace = yield* readTraceSidecar(repo.root, first.run);
  if (!trace) throw Error("Missing publication trace");
  expect(trace.startedMs).toBe(startedMs);
  expect(trace.eventLoopLag?.samples).toBeGreaterThan(0);
  expect(trace.droppedPublicationSpans).toBe(0);
  yield* Effect.succeed(first).pipe(tracePublication(repo.root, Date.now()));
  expect(yield* readTraceSidecar(repo.root, first.run)).toEqual(trace);
  expect(trace.finishedMs).toBeLessThanOrEqual(Date.now());
  expect(trace.spans.map((s) => s.name)).toEqual([
    "tenet.check.publish",
    "tenet.storage.preparePublication",
    "tenet.storage.publishArchive",
  ]);
  const [publish, ...children] = trace.spans;
  expect(publish.parent).toBeNull();
  for (const span of children) expect(span.parent).toBe(publish.id);
  const dir = join(repo.root, ".tenet/v2/traces");
  expect(lstatSync(join(dir, first.run + ".json")).mode & 0o777).toBe(0o600);
  yield* run();
  const last = yield* run();
  yield* Effect.scoped(
    Effect.gen(function* () {
      const state = yield* open(repo.root);
      yield* service(state).acquire(fingerprint("cleanup"), false, budget(30000));
      collect({ store: state, maxRuns: 1, maxBytes: 1 });
    }),
  );
  expect(yield* readTraceSidecar(repo.root, first.run)).toBeNull();
  expect(yield* readTraceSidecar(repo.root, last.run)).not.toBeNull();
  writeFileSync(join(dir, last.run + ".json"), JSON.stringify(trace));
  expect(yield* readTraceSidecar(repo.root, last.run)).toBeNull();
});

effectTest("a redirected trace directory cannot write into a seal or fail the check", function* () {
  using repo = fixture();
  const original = yield* check(repo.root, { calls: 0 });
  const base = join(repo.root, ".tenet/v2");
  const archive = join(base, "runs", original.id);
  const before = readdirSync(archive);
  symlinkSync(archive, join(base, "traces"));
  const report = yield* check(repo.root, { calls: 0, fresh: true }).pipe(
    tracePublication(repo.root, Date.now()),
  );
  expect(report.exit).toBe(original.exit);
  expect(readdirSync(archive)).toEqual(before);
  expect(yield* readTraceSidecar(repo.root, report.run)).toBeNull();
});
