import { Tracer } from "effect";
import { emptyCounters, type RunStoreShape } from "../history/run-store.ts";
import type { Project } from "../../contracts/index.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import { TraceSpans } from "./trace-spans.ts";
import type {
  CheckDiagnostics,
  PrePublicationDiagnostics,
  Timings,
} from "../checklist/diagnostics.ts";

type Phase = keyof PrePublicationDiagnostics;
type Counters = ReturnType<NonNullable<RunStoreShape["counters"]>>;
const captureSpans = [
  "tenet.snapshot.capture",
  "tenet.snapshot.captureGenerated",
  "tenet.snapshot.captureSeed",
];
const validation = "tenet.tools.validateReceipts";
const lookup = "tenet.storage.lookupProbes";
const sealing = "tenet.tools.validationFence";
const warmup = "tenet.check.warmStatus";
const review = "tenet.check.coordinate";
const maintenance = "tenet.review.assess";
const measured = new Set([
  ...captureSpans,
  validation,
  lookup,
  sealing,
  review,
  maintenance,
  warmup,
]);

export class Phases {
  private readonly elapsed = {
    capture: 0,
    analysis: 0,
    native: 0,
    storage: 0,
    probes: 0,
    finalization: 0,
  };
  private readonly dependencies: Tracer.Span[] = [];
  private readonly probes: Tracer.Span[] = [];
  private readonly spans = new Map<string, Tracer.Span>();
  private readonly intervals = new TraceSpans();
  private since = performance.now();
  private gitCalls = 0;
  private parses = 0;
  private linkedQueries = 0;
  private historyReads = 0;
  private physicalScans = 0;
  private stampChecks = 0;
  private bindings = 0;
  bytes = 0;

  constructor(bootstrap: number) {
    this.elapsed.capture = Math.max(0, bootstrap);
  }

  mark(phase: Phase) {
    const now = performance.now();
    this.elapsed[phase] += now - this.since;
    this.since = now;
    if (phase === "storage") {
      // Validating prior claims reconstructs dependencies between archive reads.
      const analysis = spanTime(this.dependencies);
      this.dependencies.length = 0;
      this.elapsed.storage -= analysis;
      this.elapsed.analysis += analysis;
    }
    if (phase === "analysis") {
      for (const name of captureSpans) {
        const ms = this.duration(name);
        this.elapsed.capture += ms;
        this.elapsed.analysis -= ms;
        this.spans.delete(name);
      }
    }
  }

  endReview() {
    this.since = performance.now();
  }

  trace(parent: Tracer.Tracer) {
    return Tracer.make({
      context: parent.context,
      span: (options) => {
        const span = parent.span(options);
        this.observe(span);
        return span;
      },
    });
  }

  private observe(span: Tracer.Span) {
    const name = span.name;
    this.count(name);
    if (name === "tenet.check.dependencies") this.dependencies.push(span);
    if (name === "tenet.tools.executeProbe" || name === "tenet.tools.remoteProbe")
      this.probes.push(span);
    if (measured.has(name)) this.spans.set(name, span);
    this.intervals.observe(span);
  }

  private count(name: string) {
    if (name === "tenet.snapshot.git") this.gitCalls++;
    if (name === "tenet.snapshot.captureHistory") this.historyReads++;
    if (name === "tenet.graph.parse") this.parses++;
    if (name === "tenet.graph.linked") this.linkedQueries++;
    if (name === "tenet.sandbox.fingerprint") this.physicalScans++;
    if (name === "tenet.sandbox.physicalValidation") this.stampChecks++;
    if (name === "tenet.sandbox.bindings") this.bindings++;
  }

  private duration(name: string) {
    const status = this.spans.get(name)?.status;
    if (status?._tag !== "Ended") return 0;
    return Number(status.endTime - status.startTime) / 1e6;
  }

  private times() {
    const validationMs = Math.max(0, this.duration(validation) - this.duration(lookup));
    const fence = this.duration(sealing);
    const elapsed = { ...this.elapsed };
    elapsed.analysis += this.duration(warmup);
    elapsed.storage -= validationMs;
    elapsed.native += validationMs + fence;
    elapsed.finalization -= fence;
    elapsed.probes = spanTime(this.probes);
    return (phase: Phase) => Math.max(0, Math.round(elapsed[phase]));
  }

  timings(requests: Timings["requests"]) {
    const ms = this.times();
    return {
      reviewMs: Math.round(this.duration(review)),
      llmMs: wallTime(
        requests.flatMap((r) =>
          r.role === "rubric" || r.endedMs === null
            ? []
            : [
                {
                  startTime: BigInt(r.startedMs) * 1000000n,
                  endTime: BigInt(r.endedMs) * 1000000n,
                },
              ],
        ),
      ),
      maintenanceMs: Math.round(this.duration(maintenance)),
      probesMs: ms("probes"),
      finalizationMs: ms("finalization"),
      requests,
      spans: this.intervals.snapshot(),
    };
  }

  diagnostics(input: {
    project: Project;
    doc: ChecklistDoc;
    session: CheckDiagnostics | null | undefined;
    counters?: Counters | undefined;
    limitations: number;
  }): CheckDiagnostics {
    this.mark("finalization");
    const { project, doc, counters, limitations } = input;
    const ms = this.times();
    const members = project.head.snapshot.manifest.members;
    const hits = doc.settledProbes.filter((p) => p.hit).length;
    const { gitCalls, parses, linkedQueries, historyReads, physicalScans, stampChecks, bindings } =
      this;
    const {
      archiveLoads,
      decodes,
      objects,
      blake3Bytes,
      summaryHits,
      packWrites,
      originChecks,
      fsyncs,
    } = counters ?? emptyCounters;
    return {
      ...(input.session ?? emptyDiagnostics),
      prePublication: {
        capture: {
          elapsedMs: ms("capture"),
          files: members.filter((m) => m.entry).length,
          bytes: this.bytes,
          gitCalls,
          generatedInputs: members.filter((m) => m.lane === "generated").length,
        },
        analysis: { elapsedMs: ms("analysis"), parses, summaryHits, linkedQueries, historyReads },
        native: { elapsedMs: ms("native"), physicalScans, bindings, stampChecks },
        storage: { elapsedMs: ms("storage"), archiveLoads, decodes, objects, blake3Bytes },
        probes: {
          elapsedMs: ms("probes"),
          completeHits: hits - limitations,
          deterministicLimitationHits: limitations,
          launches: doc.settledProbes.length - hits,
          journalCommits: doc.operations.length,
        },
        finalization: { elapsedMs: ms("finalization"), packWrites, originChecks, fsyncs },
      },
    };
  }
}

function spanTime(spans: Tracer.Span[]) {
  return wallTime(spans.flatMap(({ status }) => (status._tag === "Ended" ? [status] : [])));
}

// Parallel operations share wall time. Waiting for a permit is outside execution.
function wallTime(intervals: { startTime: bigint; endTime: bigint }[]) {
  let elapsed = 0n,
    end = 0n;
  for (const interval of intervals.sort((a, b) => Number(a.startTime - b.startTime))) {
    if (interval.endTime <= end) continue;
    elapsed += interval.endTime - (interval.startTime > end ? interval.startTime : end);
    end = interval.endTime;
  }
  return Number(elapsed) / 1e6;
}

const emptyDiagnostics: CheckDiagnostics = {
  phaseCount: 0,
  phaseDurationMs: 0,
  peakTasks: 0,
  reports: 0,
  compactions: 0,
  spills: 0,
  retrievals: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  partial: true,
};
