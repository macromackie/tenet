import type { Tracer } from "effect";
import type { TraceSpan } from "../checklist/diagnostics.ts";

const lifecycle = new Set([
  "tenet.snapshot.capture",
  "tenet.snapshot.captureHistory",
  "tenet.snapshot.captureSeed",
  "tenet.contracts.plan",
  "tenet.tools.open",
  "tenet.tools.inventory",
  "tenet.tools.run",
  "tenet.tools.executeProbe",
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
  "tenet.check.validatePrior",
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
  return fields;
}

export class TraceSpans {
  private readonly core: Tracer.Span[] = [];
  private readonly secondary: Tracer.Span[] = [];

  observe(span: Tracer.Span) {
    if (this.core.length < 512 && lifecycle.has(span.name)) this.core.push(span);
    else if (this.secondary.length < 768 && secondary.has(span.name)) this.secondary.push(span);
  }

  snapshot() {
    const completed = [...this.core, ...this.secondary].flatMap((span) => {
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
    return spans.sort((a, b) => a.startedMs - b.startedMs || a.id.localeCompare(b.id));
  }
}
