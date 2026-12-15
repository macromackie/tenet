import { Exit, type Tracer } from "effect";
import type { RunSpanSink } from "../storage/index.ts";

type Record = Parameters<RunSpanSink>[0];
type Convert = (span: Tracer.Span, end: bigint, exit: Exit.Exit<unknown, unknown>) => Record;
const phases = new Set([
  "tenet.cli.verify",
  "tenet.sandbox.fingerprint",
  "tenet.sandbox.materialize",
  "tenet.sandbox.probe",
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
  const totals = {
    errors: 0,
    dropped: 0,
    queries: 0,
    reused: 0,
    tools: 0,
    capabilities: 0,
    queryMs: 0,
  };
  const select = (span: Tracer.Span, time: bigint, exit: Exit.Exit<unknown, unknown>) => {
    const name = span.name;
    if (name === "tenet.kernel.query") {
      totals.queries++;
      if (span.attributes.get("query.reused")) totals.reused++;
      totals.queryMs += Number(time - span.status.startTime) / 1e6;
    }
    const command = name === "tenet.mechanical.command";
    if (command) totals.tools++;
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
  if (detailed || phases.has(name)) return true;
  if (remaining < 16384) return false;
  return error || name === "tenet.mechanical.command" || name === "tenet.sandbox.prepare";
}
