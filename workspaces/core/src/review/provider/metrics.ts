import { Effect, Exit, Metric, type Context } from "effect";
import { DURABLE_TELEMETRY_SCHEMA } from "@earendil-works/pi-durable";
import type { SpanAttributes, TelemetryMetrics } from "@earendil-works/pi-telemetry";
import type { CheckReport } from "../../check/index.ts";

const reports = Metric.counter("pi.durable.reports");
const tasks = Metric.gauge("pi.durable.tasks.active");
const peak = Metric.gauge("tenet.review.tasks.peak");
const duration = Metric.histogram("pi.durable.phase.duration", {
  boundaries: [1, 5, 10, 50, 100, 500, 1000, 5000, 30000, 180000],
});
const task = ["pi.generation", "pi.compaction", "pi.tool", "tenet.rubric"];
const phase = [
  "start",
  "settle",
  "prepare",
  "request",
  "tools",
  "afterTools",
  "yield",
  "drain",
  "finish",
  "retry",
  "poll",
  "call",
  "execute",
  "parked",
  "select",
  "summarize",
];
const labels = new Map<string, readonly string[]>([
  ["task", task],
  ["task.name", task],
  ["phase", phase],
  [
    "outcome",
    [
      "waiting",
      "sleeping",
      "done",
      "faulted",
      "aborted",
      "failed",
      "orphaned",
      ...phase.map((p) => "next=" + p),
    ],
  ],
  ["type", DURABLE_TELEMETRY_SCHEMA.metrics["pi.durable.reports"].attributes.type.values],
  ["kind", ["run", "abort"]],
  ["submission.type", ["input", "write", "continue"]],
  ["result", ["queued", "placed", "done"]],
  ["status", ["done", "unanswered"]],
  [
    "entry.kind",
    ["pi.user", "pi.assistant", "pi.compaction", "pi.tool-result", "pi.reset", "pi.system"],
  ],
  [
    "tool.name",
    [
      "codemode",
      "frozen_read",
      "frozen_search",
      "frozen_graph",
      "read",
      "search",
      "report",
      "update",
      "finish",
      "delegate",
      "dispatch",
      "history_list",
      "history_search",
      "history_read",
      "probe",
      "checklist",
      "read_tool_result",
    ],
  ],
]);

function label(key: string, value: unknown) {
  return typeof value === "string" && labels.get(key)?.includes(value) ? value : "other";
}
export function attributes(raw?: SpanAttributes) {
  const result: Record<string, string | boolean | number> = {};
  for (const key of labels.keys()) {
    if (raw?.[key] !== undefined) result[key] = label(key, raw[key]);
  }
  if (typeof raw?.resumed === "boolean") result.resumed = raw.resumed;
  const conversation = raw?.["conversation.id"];
  if (typeof conversation === "number" && Number.isSafeInteger(conversation) && conversation >= 0)
    result["conversation.id"] = conversation;
  return result;
}

export class ReviewMetrics implements TelemetryMetrics {
  private readonly current = new Map<string, number>();
  private readonly run;
  private readonly anomalies: { lengthTruncations?: number; reportRejections?: number } = {};
  count(kind: keyof typeof this.anomalies) {
    this.anomalies[kind] = (this.anomalies[kind] ?? 0) + 1;
  }
  private readonly data = {
    phaseCount: 0,
    phaseDurationMs: 0,
    peakTasks: 0,
    reports: 0,
    compactions: 0,
    spills: 0,
    retrievals: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    partial: false,
  };
  constructor(services: Context.Context<never>, resumed: boolean) {
    this.data.partial = resumed;
    this.run = Effect.runSyncExitWith(services);
  }
  incomplete() {
    this.data.partial = true;
  }
  observe<A>(effect: Effect.Effect<A>) {
    const result = this.run(effect);
    if (Exit.isSuccess(result)) return result.value;
    this.incomplete();
    return undefined;
  }
  get active() {
    return [...this.current.values()].reduce((a, b) => a + b, 0);
  }
  snapshot() {
    return Object.freeze({
      ...this.data,
      ...this.anomalies,
      phaseDurationMs: Math.round(this.data.phaseDurationMs),
      partial: this.data.partial || this.active !== 0,
    });
  }
  private add(key: Exclude<keyof typeof this.data, "partial">, delta: number) {
    const next = this.data[key] + delta;
    if (next > Number.MAX_SAFE_INTEGER || !Number.isFinite(next) || delta < 0)
      return this.incomplete();
    this.data[key] = next;
  }
  delivery(kind: "spills" | "retrievals") {
    this.add(kind, 1);
  }
  entry(kind: unknown) {
    if (kind === "pi.compaction") this.add("compactions", 1);
  }
  counter(name: string): ReturnType<TelemetryMetrics["counter"]> {
    return {
      add: (value, raw) => {
        if (!Number.isSafeInteger(value) || value < 0) return this.incomplete();
        if (name === "pi.ai.tokens") {
          if (raw?.kind === "cache_read") this.add("cacheReadTokens", value);
          if (raw?.kind === "cache_write") this.add("cacheWriteTokens", value);
        }
        if (name !== "pi.durable.reports") return;
        this.add("reports", value);
        const type = label("type", raw?.type);
        this.observe(Metric.update(Metric.withAttributes(reports, { type }), value));
      },
    };
  }
  upDownCounter(name: string): ReturnType<TelemetryMetrics["upDownCounter"]> {
    return {
      add: (delta, raw) => {
        if (name !== "pi.durable.tasks.active") return;
        const task = label("task", raw?.task);
        const value = (this.current.get(task) ?? 0) + delta;
        if (!Number.isSafeInteger(delta) || value < 0 || !Number.isSafeInteger(this.active + delta))
          return this.incomplete();
        this.current.set(task, value);
        this.observe(Metric.update(Metric.withAttributes(tasks, { task }), value));
        if (this.active > this.data.peakTasks) {
          this.data.peakTasks = this.active;
          this.observe(Metric.update(peak, this.active));
        }
      },
    };
  }
  histogram(name: string): ReturnType<TelemetryMetrics["histogram"]> {
    return {
      record: (ms, raw) => {
        if (name !== "pi.durable.phase.duration") return;
        if (!Number.isFinite(ms) || ms < 0) return this.incomplete();
        this.add("phaseCount", 1);
        this.add("phaseDurationMs", ms);
        const tags = {
          task: label("task", raw?.task),
          phase: label("phase", raw?.phase),
          outcome: label("outcome", raw?.outcome),
        };
        this.observe(Metric.update(Metric.withAttributes(duration, tags), ms));
      },
    };
  }
}

export function spendAttributes(spend: Required<CheckReport["spend"]>) {
  return {
    "tenet.actual.usd": spend.actualUsd,
    "tenet.actual.tokens": spend.actualTokens,
    "tenet.reserved.usd": spend.reservedUsd,
    "tenet.reserved.tokens": spend.reservedTokens,
    "tenet.uncertain.usd": spend.uncertainUsd,
    "tenet.uncertain.tokens": spend.uncertainTokens,
  };
}
