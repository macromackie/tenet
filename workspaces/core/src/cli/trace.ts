import { Exit, type Tracer } from "effect";
import type { RunSpanSink } from "../storage/index.ts";

type Record = Parameters<RunSpanSink>[0];
type Convert = (span: Tracer.Span, end: bigint, exit: Exit.Exit<unknown, unknown>) => Record;
const phases = new Set([
  "tenet.cli.verify",
  "tenet.contracts.preparePlan",
  "tenet.storage.chunk.read",
  "tenet.storage.chunk.write",
  "tenet.cli.cleanup",
  "tenet.kernel.loadBatch",
  "tenet.evidence.buildManifest",
  "tenet.cli.report",
  "tenet.storage.openStore",
  "tenet.storage.publishRun",
  "tenet.storage.collect",
  "tenet.contracts.compile",
  "tenet.evidence.partition",
  "tenet.storage.publish",
  "tenet.contracts.openProject",
  "tenet.mechanical.execute",
  "tenet.review.execute",
  "tenet.review.session",
  "tenet.review.answer",
  "tenet.evidence.seal",
]);

export function localTrace(sink: RunSpanSink, convert: Convert, detailed: boolean) {
  let remaining = (detailed ? 8 * 1024 : 64) * 1024;
  const totals = counters();
  const select = (span: Tracer.Span, time: bigint, exit: Exit.Exit<unknown, unknown>) => {
    const name = span.name;
    if (name === "tenet.kernel.query") {
      totals.queries++;
      if (span.attributes.get("query.persisted")) {
        if (span.attributes.get("query.name") === "mechanical.embedded") totals.persistedEmbedded++;
        else totals.persistedGraph++;
      }
      if (span.attributes.get("query.reused")) totals.reused++;
      totals.queryMs += Number(time - span.status.startTime) / 1e6;
    }
    activity(span, totals, time);
    const command = name === "tenet.mechanical.command";
    if (command) {
      totals.tools++;
      if (span.attributes.get("reused")) totals.nativeHits++;
    }
    if (name === "tenet.sandbox.prepare") totals.capabilities++;
    if (Exit.isFailure(exit)) totals.errors++;
    return capture(name, remaining, detailed, Exit.isFailure(exit) && totals.errors <= 12);
  };
  return (span: Tracer.Span, time: bigint, exit: Exit.Exit<unknown, unknown>) => {
    const root = span.name === "tenet.cli.check";
    if (!root && !select(span, time, exit)) {
      totals.dropped++;
      return;
    }
    const value = convert(span, time, exit);
    const output = root ? { ...value, attributes: { ...value.attributes, ...totals } } : value;
    const size = Buffer.byteLength(JSON.stringify(output)) + 1;
    if (size > remaining - (root ? 0 : 4096)) {
      totals.dropped++;
      return;
    }
    remaining -= size;
    sink(output);
  };
}

function capture(name: string, remaining: number, detailed: boolean, error: boolean) {
  if (remaining < 4500) return false;
  if (phases.has(name)) return true;
  if (remaining < 16384) return false;
  return (
    detailed || error || name === "tenet.mechanical.command" || name.startsWith("tenet.sandbox.")
  );
}

function counters() {
  return {
    errors: 0,
    dropped: 0,
    queries: 0,
    reused: 0,
    tools: 0,
    nativeHits: 0,
    persistedEmbedded: 0,
    persistedGraph: 0,
    capabilities: 0,
    queryMs: 0,
    sqlMs: 0,
    sqlCalls: 0,
    probes: 0,
    stages: 0,
    filesHashed: 0,
    bytesHashed: 0,
    preparationMs: 0,
  };
}

function activity(span: Tracer.Span, totals: ReturnType<typeof counters>, time: bigint) {
  switch (span.name) {
    case "tenet.storage.sql":
      totals.sqlMs += Number(time - span.status.startTime) / 1e6;
      totals.sqlCalls++;
      break;
    case "tenet.sandbox.prepare":
      totals.preparationMs += Number(time - span.status.startTime) / 1e6;
      break;
    case "tenet.sandbox.fingerprint":
      totals.filesHashed += Number(span.attributes.get("files") ?? 0);
      totals.bytesHashed += Number(span.attributes.get("bytes") ?? 0);
      break;
    case "tenet.sandbox.probe":
      totals.probes++;
      break;
    case "tenet.sandbox.materialize":
      if (span.attributes.get("stage")) totals.stages++;
  }
}
