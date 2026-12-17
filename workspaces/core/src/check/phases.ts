import { Tracer } from "effect";
import { emptyCounters } from "./ports.ts";
import type { Project } from "../contracts/index.ts";
import type { ChecklistDoc } from "./types.ts";
import type { CheckDiagnostics } from "./diagnostics.ts";

type Phase = keyof import("./diagnostics.ts").PrePublicationDiagnostics;
type Counters = ReturnType<NonNullable<import("./ports.ts").RunStoreShape["counters"]>>;
const captureSpans = [
  "tenet.snapshot.capture",
  "tenet.snapshot.captureGenerated",
  "tenet.snapshot.captureSeed",
];
const validation = "tenet.tools.validateReceipts";
const lookup = "tenet.storage.lookupProbes";
const sealing = "tenet.tools.validationFence";
const settlement = "tenet.check.settleHits";

const measured = new Set([...captureSpans, validation, lookup, sealing, settlement]);

export class Phases {
  private readonly elapsed = {
    capture: 0,
    analysis: 0,
    native: 0,
    storage: 0,
    probes: 0,
    finalization: 0,
  };
  private readonly spans = new Map<string, Tracer.Span>();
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
    if (name === "tenet.snapshot.git") this.gitCalls++;
    if (name === "tenet.snapshot.captureHistory") this.historyReads++;
    if (name === "tenet.graph.parse") this.parses++;
    if (name === "tenet.graph.linked") this.linkedQueries++;
    if (name === "tenet.sandbox.fingerprint") this.physicalScans++;
    if (name === "tenet.sandbox.physicalValidation") this.stampChecks++;
    if (name === "tenet.sandbox.bindings") this.bindings++;
    if (measured.has(name)) this.spans.set(name, span);
  }

  private duration(name: string) {
    const status = this.spans.get(name)?.status;
    if (status?._tag !== "Ended") return 0;
    return Number(status.endTime - status.startTime) / 1e6;
  }

  private times() {
    const capture = captureSpans.reduce((sum, name) => sum + this.duration(name), 0);
    const validationMs = Math.max(0, this.duration(validation) - this.duration(lookup));
    const fence = this.duration(sealing);
    const settle = this.duration(settlement);
    const elapsed = { ...this.elapsed };
    elapsed.capture += capture;
    elapsed.analysis -= capture;
    elapsed.storage -= validationMs + settle;
    elapsed.native += validationMs + fence;
    elapsed.finalization -= fence;
    elapsed.probes += settle;
    return (phase: Phase) => Math.max(0, Math.round(elapsed[phase]));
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
