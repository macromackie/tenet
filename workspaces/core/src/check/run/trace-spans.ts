import type { Tracer } from "effect";
import type { TraceSpan } from "../checklist/diagnostics.ts";

const lifecycle = new Set([
  "tenet.snapshot.capture",
  "tenet.snapshot.captureGenerated",
  "tenet.snapshot.freezeGenerated",
  "tenet.contracts.openProject",
  "tenet.contracts.discover",
  "tenet.contracts.authorityPlan",
  "tenet.contracts.impact",
  "tenet.check.commitProbes",
  "tenet.sandbox.prewarm",
  "tenet.sandbox.workerLaunch",
  "tenet.sandbox.resolve",
  "tenet.sandbox.binaries",
  "tenet.storage.lookupProbes",
  "tenet.storage.packSources",
  "tenet.storage.priors",
  "tenet.snapshot.captureHistory",
  "tenet.snapshot.captureSeed",
  "tenet.contracts.plan",
  "tenet.tools.open",
  "tenet.tools.inventory",
  "tenet.tools.run",
  "tenet.tools.executeProbe",
  "tenet.tools.admission",
  "tenet.tools.remoteProbe",
  "tenet.tools.validationFence",
  "tenet.tools.validateReceipts",
  "tenet.sandbox.fingerprint",
  "tenet.sandbox.physicalValidation",
  "tenet.sandbox.installation",
  "tenet.sandbox.materialize",
  "tenet.sandbox.probe",
  "tenet.sandbox.execute",
  "tenet.storage.read",
  "tenet.storage.acquire",
  "tenet.check.seed",
  "tenet.check.validateReplay",
  "tenet.check.dependencies",
  "tenet.check.stage",
  "tenet.check.warmStatus",
  "tenet.check.coordinate",
  "tenet.check.stageClaims",
  "tenet.check.stageEvidence",
  "tenet.review.prepare",
  "tenet.review.execute",
  "tenet.review.delegate",
  "tenet.review.dispatch",
  "tenet.review.assignment",
  "tenet.review.settle",
  "tenet.review.stop",
  "tenet.review.close",
  "tenet.review.scanArchive",
]);

const secondary = new Set([
  "pi.durable.phase",
  "pi.durable.submit",
  "tenet.review.read",
  "tenet.review.submit",
  "tenet.review.consult",
  "tenet.review.report",
  "tenet.check.validate",
]);

function parentId(span: Tracer.Span, retained: Set<string>) {
  let parent = span.parent;
  while (parent._tag === "Some") {
    if (retained.has(parent.value.spanId)) return parent.value.spanId;
    if (parent.value._tag !== "Span") break;
    parent = parent.value.parent;
  }
  return null;
}

function field(span: Tracer.Span, ...names: string[]) {
  for (const name of names) {
    const value = span.attributes.get(name);
    if (typeof value === "string" && value.length && value.length <= 96) return value;
  }
  return undefined;
}

function scanCounts(span: Tracer.Span) {
  const counts = [];
  for (const key of [
    "files",
    "bytes",
    "shards",
    "reused",
    "concurrency",
    "workers",
    "workerStartMs",
    "workerEndMs",
    "longestWorkerMs",
  ]) {
    const n = span.attributes.get(key);
    if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) counts.push([key, n]);
  }
  return JSON.stringify(Object.fromEntries(counts));
}

function attributes(span: Tracer.Span) {
  const fields: { conversation?: number; label?: string; detail?: string; outcome?: string } = {};
  const conversation =
    span.attributes.get("conversation") ?? span.attributes.get("conversation.id");
  if (typeof conversation === "number" && Number.isSafeInteger(conversation) && conversation >= 0)
    fields.conversation = conversation;
  const parts = [
    field(span, "adapter", "tool.name", "tool", "name"),
    field(span, "task.name", "task"),
    field(span, "phase", "submission.type"),
  ].filter((v) => v !== undefined);
  const [label, ...detail] = new Set(parts);
  if (label) fields.label = label;
  if (detail.length) fields.detail = detail.join(" · ");
  const outcome = field(span, "result", "outcome", "status");
  if (outcome) fields.outcome = outcome;
  if (span.name === "tenet.sandbox.fingerprint") fields.detail = scanCounts(span);
  return fields;
}

const prior = "tenet.check.validatePrior";
const reserves = new Map([
  ["tenet.tools.executeProbe", 256],
  ["tenet.tools.run", 256],
  ["tenet.tools.remoteProbe", 128],
  ["tenet.check.commitProbes", 128],
  ["tenet.sandbox.execute", 128],
  ["tenet.sandbox.fingerprint", 64],
  ["tenet.sandbox.workerLaunch", 64],
  ["tenet.sandbox.resolve", 32],
  ["tenet.sandbox.binaries", 32],
]);

class PriorSamples {
  private readonly pending = new Set<Tracer.Span>();
  private readonly slowest: { span: Tracer.Span; ms: number }[] = [];
  private readonly boundsMs = [0.1, 1, 10, 100, 1000];
  private readonly buckets = Array.from({ length: this.boundsMs.length + 1 }, () => 0);
  private count = 0;
  private totalMs = 0;

  observe(span: Tracer.Span) {
    this.collect();
    this.pending.add(span);
  }

  collect() {
    for (const span of this.pending) {
      const status = span.status;
      if (status._tag !== "Ended") continue;
      this.pending.delete(span);
      const ms = Number(status.endTime - status.startTime) / 1e6;
      this.count++;
      this.totalMs += ms;
      const index = this.boundsMs.filter((bound) => ms > bound).length;
      this.buckets[index] = (this.buckets[index] ?? 0) + 1;
      this.slowest.push({ span, ms });
      this.slowest.sort((a, b) => b.ms - a.ms);
      if (this.slowest.length > 8) this.slowest.pop();
    }
  }

  samples() {
    this.collect();
    return this.slowest.map(({ span }) => span);
  }

  summary() {
    const { count, totalMs, boundsMs, buckets } = this;
    return { count, totalMs, boundsMs, buckets, maxMs: this.slowest[0]?.ms ?? 0 };
  }
}

export class TraceSpans {
  private readonly kept: Tracer.Span[] = [];
  private readonly counts = new Map<string, number>();
  private readonly dropped = new Map<string, number>();
  private readonly samples = new PriorSamples();
  private core = 0;
  private secondary = 0;

  observe(span: Tracer.Span) {
    const { name } = span;
    if (name === prior) return this.samples.observe(span);
    if (lifecycle.has(name)) {
      const count = this.counts.get(name) ?? 0;
      this.counts.set(name, count + 1);
      if (count < (reserves.get(name) ?? 4) || this.core++ < 512) return this.kept.push(span);
    } else if (secondary.has(name)) {
      if (this.secondary++ < 768) return this.kept.push(span);
    } else return;
    this.dropped.set(name, (this.dropped.get(name) ?? 0) + 1);
  }

  snapshot() {
    const samples = this.samples.samples();
    const completed = [...this.kept, ...samples].flatMap((span) => {
      const { status } = span;
      return status._tag === "Ended" ? [{ span, status }] : [];
    });
    const retained = new Set(completed.map(({ span }) => span.spanId));
    const spans: TraceSpan[] = completed.map(({ span, status }) => ({
      id: span.spanId,
      parent: parentId(span, retained),
      name: span.name,
      startedMs: Number(status.startTime / 1_000_000n),
      endedMs: Number(status.endTime / 1_000_000n),
      ...attributes(span),
    }));
    const summary = this.samples.summary();
    const last = Math.max(0, ...spans.map((s) => s.endedMs));
    if (summary.count || this.dropped.size) {
      const detail = JSON.stringify({
        validatePrior: summary,
        dropped: Object.fromEntries(this.dropped),
      });
      spans.push({
        name: "tenet.trace.summary",
        id: "summary",
        parent: null,
        startedMs: last,
        endedMs: last,
        detail,
      });
    }
    return spans.sort((a, b) => a.startedMs - b.startedMs || a.id.localeCompare(b.id));
  }
}
