import { emptyCounters } from "./ports.ts";
import { collected, type CheckDiagnostics } from "./diagnostics.ts";
import { Effect, Tracer } from "effect";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import type { Lease } from "./history.ts";
import { CheckReport, type ChecklistDoc, type Counts } from "./types.ts";
import { decode, problem } from "./errors.ts";
import { inventory } from "./coverage.ts";
import { outcome } from "./rollup.ts";
export type End = CheckReport["end"];
export function exitCode(end: End, fail: boolean, complete: boolean): CheckReport["exit"] {
  if (end === "cancelled") return 130;
  if (end === "failed") return 3;
  if (fail) return 1;
  return complete ? 0 : 2;
}
export function totals(doc: ChecklistDoc): Counts {
  const counts = {
    total: doc.rows.length,
    pass: 0,
    fail: 0,
    inconclusive: 0,
    unaffected: 0,
    unchanged: 0,
  };
  for (const row of doc.rows)
    if (row.state !== "running" && row.state !== "pending") counts[row.state]++;
  return counts;
}
export function consistent(plan: ChecklistPlan, doc: ChecklistDoc) {
  if (doc.phase !== "closed" || !inventory(plan, doc) || doc.claims.some((c) => !c.settled))
    return false;
  const index = new Map(doc.claims.map((c) => [c.id, c]));
  return doc.rows.every((r) => {
    const claims = r.claims.flatMap((id) => index.get(id) ?? []);
    return (
      r.settled &&
      r.state !== "pending" &&
      r.state !== "running" &&
      r.state === outcome(claims) &&
      r.complete === claims.every((c) => c.complete)
    );
  });
}
type ReportInput = {
  project: Project;
  plan: ChecklistPlan;
  lease: Lease;
  doc: ChecklistDoc;
  end: End;
  stale: boolean;
  replayedFrom: string | null;
  elapsedMs: number;
  maintenance?: CheckReport["maintenance"];
  joins: number;
  diagnostics: CheckDiagnostics | null | undefined;
};
function notices(doc: ChecklistDoc, stale: boolean) {
  const advisories: string[] = [];
  const debt = doc.settledProbes.reduce((sum, p) => sum + (p.inherited ?? 0), 0);
  if (debt)
    advisories.push(
      `${debt} inherited rule violation${debt === 1 ? "" : "s"}. Run tenet check --all for the full backlog.`,
    );
  if (stale)
    advisories.push("Checkout changed during this run. Results describe the frozen snapshot.");
  return advisories;
}
function details({ doc, end, stale, joins }: ReportInput) {
  const gaps = [
    ...new Map(
      [...doc.gaps, ...doc.claims.flatMap((c) => c.gaps)].map((g) => [JSON.stringify(g), g]),
    ).values(),
  ];
  const advisories = notices(doc, stale);
  const complete =
    end === "finished" && !gaps.length && !!doc.rows.length && doc.rows.every((r) => r.complete);
  const counts = totals(doc);
  const hits = doc.settledProbes.filter((p) => p.hit).length;
  const probes = {
    targets: doc.activity.targets,
    receipts: doc.settledProbes.map((p) => p.object),
    launches: doc.settledProbes.length - hits,
    hits,
    joins,
  };
  return {
    end,
    stale,
    gaps,
    counts,
    probes,
    advisories,
    complete,
    completeness_reason: complete
      ? null
      : (gaps.find((g) => ["provider", "turn_limit", "abandoned"].includes(g.code))?.reason ??
        gaps[0]?.reason ??
        end),
    exit: exitCode(end, counts.fail > 0, complete),
  };
}
export const report = Effect.fn("tenet.check.report")(function* (input: ReportInput) {
  const { project, plan, lease, doc, replayedFrom, elapsedMs, diagnostics } = input;
  if (!consistent(plan, doc)) return yield* problem("Invalid terminal checklist");
  const { run, id, previous } = lease;
  const { baseSha, headSha, base, head } = project.revision;
  const summary = details(input);
  if (
    plan.scope === "changed" &&
    !project.revision.changes.some(
      (c) => c.before?.lane === "ordinary" || c.after?.lane === "ordinary",
    ) &&
    plan.claims.every((c) => c.disposition === "unaffected") &&
    !project.comparisonGaps.length
  )
    summary.advisories.push(
      "No changes against " + doc.activity.comparison + ". Use --all for whole-tree coverage.",
    );
  return yield* decode(CheckReport, {
    schema: "tenet.check/3",
    run,
    id,
    previous,
    replayedFrom,
    scope: plan.scope,
    baseSha,
    headSha,
    base: base.id,
    head: head.id,
    seed: project.seed?.snapshot.id ?? null,
    plan: plan.id,
    policy: { base: project.base.policy.digest, head: project.head.policy.digest },
    rows: doc.rows,
    claims: doc.claims,
    findings: doc.findings,
    ...summary,
    ...(input.maintenance ? { maintenance: input.maintenance } : {}),
    ...collected(lease.resumed, diagnostics),
    spend: doc.activity.spend,
    elapsedMs,
  });
});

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
