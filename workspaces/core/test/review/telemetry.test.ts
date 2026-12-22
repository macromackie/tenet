import { expect, test } from "bun:test";
import { Effect, Metric, Tracer, Schema } from "effect";
import { reviewTelemetry } from "../../src/review/provider/telemetry.ts";
import { CheckDiagnostics } from "../../src/check/checklist/diagnostics.ts";

const secret = "private/path-and-token";
const phase = {
  name: "pi.durable.phase",
  attributes: {
    phase: "call",
    "task.name": "pi.tool",
    "task.id": 42,
    "conversation.id": 7,
    path: secret,
  },
};
function recorder(spans: Tracer.Span[]) {
  return Tracer.make({
    span(options) {
      const span = Tracer.nativeTracer.span(options);
      spans.push(span);
      return span;
    },
  });
}
test("Pi attributes, status, links and propagation preserve parentage without private values", async () => {
  const spans: Tracer.Span[] = [];
  const run = await Effect.runPromise(
    reviewTelemetry().pipe(Effect.withSpan("review"), Effect.withTracer(recorder(spans))),
  );
  const { telemetry } = run;
  const result = await telemetry.startSpan({ name: "pi.durable.submit" }, async (root) => {
    const carrier = root.propagation?.inject(root);
    expect(carrier).toBeDefined();
    expect(root.propagation?.extract({ ...carrier, path: secret })).toBe(telemetry);
    const child = root.propagation?.extract(carrier);
    return child?.startSpan(
      { ...phase, links: [{ context: root, attributes: { path: secret } }] },
      (span) => {
        expect(span.metrics).toBe(telemetry.metrics);
        span.addEvent("pi.durable.entry", { "entry.kind": "pi.compaction", payload: secret });
        span.setAttributes({ outcome: secret, arguments: secret });
        span.setStatus({ status: "error", error: { name: secret, message: secret } });
        return "verdict";
      },
    );
  });
  expect(result).toBe("verdict");
  expect(spans.map((s) => s.name)).toEqual(["review", "pi.durable.submit", "pi.durable.phase"]);
  const [review, submit, child] = spans;
  if (!review || !submit || !child) throw Error("Missing span");
  expect(child.traceId).toBe(review.traceId);
  expect(child.links[0]?.span.spanId).toBe(submit.spanId);
  expect(child.parent).toMatchObject({ _tag: "Some", value: { spanId: submit.spanId } });
  expect(child.status).toMatchObject({ _tag: "Ended", exit: { _tag: "Failure" } });
  expect(child.attributes.get("task.id")).toBeUndefined();
  expect(child.attributes.get("conversation.id")).toBe(7);
  expect(child.attributes.get("outcome")).toBe("other");
  expect(Bun.inspect(spans, { depth: 10 })).not.toContain(secret);
  expect(run.diagnostics().compactions).toBe(1);
});

test("metrics stay bounded and scoped, signed deltas balance and cache tokens never add costs", async () => {
  const run = await Effect.runPromise(reviewTelemetry());
  const metrics = run.telemetry.metrics;
  if (!metrics) throw Error("Missing metrics");
  const active = metrics.upDownCounter("pi.durable.tasks.active");
  active.add(2, { task: "pi.tool" });
  active.add(1, { task: secret });
  active.add(-2, { task: "pi.tool" });
  active.add(-1, { task: secret });
  const duration = metrics.histogram("pi.durable.phase.duration");
  duration.record(1.25, { task: "pi.tool", phase: "call", outcome: "done", path: secret });
  duration.record(2.25, { task: secret, phase: secret, outcome: secret });
  metrics.counter("pi.durable.reports").add(1, { type: secret });
  metrics.counter("pi.ai.tokens").add(23, { kind: "cache_read" });
  metrics.counter("pi.ai.tokens").add(5, { kind: "cache_write" });
  metrics.counter("pi.ai.cost").add(1000);
  run.delivery("spills");
  run.delivery("retrievals");
  expect(run.active()).toBe(0);
  const snapshot = run.diagnostics();
  expect(snapshot).toEqual({
    phaseCount: 2,
    phaseDurationMs: 4,
    peakTasks: 3,
    reports: 1,
    compactions: 0,
    spills: 1,
    retrievals: 1,
    cacheReadTokens: 23,
    cacheWriteTokens: 5,
    partial: false,
  });
  expect(Schema.is(CheckDiagnostics)(snapshot)).toBeTrue();
  const series = (await Effect.runPromise(Metric.snapshot)).filter((m) =>
    m.id.startsWith("pi.durable."),
  );
  expect(series.length).toBeGreaterThan(2);
  expect(Bun.inspect(series)).not.toContain(secret);
  duration.record(Infinity);
  expect(run.diagnostics().partial).toBeTrue();
  expect(snapshot.partial).toBeFalse();
  const resumed = await Effect.runPromise(reviewTelemetry(true));
  expect(resumed.diagnostics()).toMatchObject({ phaseCount: 0, partial: true });
});

test("sink failure cannot retry, swallow or replace a callback, including cancellation", async () => {
  for (const fail of ["start", "end"]) {
    const tracer = Tracer.make({
      span(options) {
        if (fail === "start") throw Error(secret);
        const span = Tracer.nativeTracer.span(options);
        span.end = () => {
          throw Error(secret);
        };
        return span;
      },
    });
    const run = await Effect.runPromise(reviewTelemetry().pipe(Effect.withTracer(tracer)));
    let count = 0;
    const reason = new DOMException(secret, "AbortError");
    expect(await run.telemetry.startSpan(phase, () => ++count)).toBe(1);
    await expect(
      run.telemetry.startSpan(phase, () => {
        count++;
        throw reason;
      }),
    ).rejects.toBe(reason);
    await expect(
      run.telemetry.startSpan(phase, () => {
        count++;
        return Promise.reject(reason);
      }),
    ).rejects.toBe(reason);
    expect(count).toBe(3);
    expect(run.diagnostics().partial).toBeTrue();
  }
});
