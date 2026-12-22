import { ok } from "node:assert";
import { existsSync } from "node:fs";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import {
  archivedChecklist,
  type ChecklistDoc,
  parse,
  problem,
  StoredChecklist,
} from "../workspaces/core/src/check/index.ts";
import { ArchivedPlan } from "../workspaces/core/src/contracts/index.ts";
import { readTraceSidecar, type TraceSidecar } from "../workspaces/core/src/cli/index.ts";
import { inspectTranscript, type Transcript } from "../workspaces/core/src/review/index.ts";
import { publishedHistory } from "../workspaces/core/src/storage/index.ts";
import { ProbeReceipt } from "../workspaces/core/src/tools/index.ts";
import { buildTrace, type Trace } from "./trace-model.ts";
import { renderTrace } from "./trace-html.ts";

type Timings = NonNullable<ChecklistDoc["timings"]>;
export type TraceSpan = NonNullable<Timings["spans"]>[number];
export type Request = Timings["requests"][number];
export type Batch = {
  id: string;
  conversation: number;
  parts: readonly { claim: string }[];
  proposal: string | null;
  answer: number | null;
  reports: readonly string[];
};
type Phase = { elapsedMs: number };
export type Source = {
  started: number;
  report: {
    run: string;
    elapsedMs: number;
    gaps: readonly unknown[];
    spend: { requests: number; usd: number };
    diagnostics?: { prePublication?: { probes?: Phase; finalization?: Phase } };
  };
  doc: {
    timings?: Partial<Timings> & Pick<Timings, "requests">;
    batches: readonly Batch[];
    proposals: readonly { id: string; decision: string }[];
    consultations?: readonly { conversation: number; call: string }[];
  };
  plan: { claims: readonly { id: string; clause: string }[] };
  probes: string[];
  links: readonly { conversation: number; entry: number; kind: string; call: string | null }[];
  transcript?: Transcript;
  sidecar?: TraceSidecar | null;
};
export type Bar = {
  id: string;
  label: string;
  start: number;
  end: number;
  barKind?: "prep" | "tool" | "wait" | "llm";
  tools?: number;
  turnKey?: string;
  conversation?: number | null;
  entry?: number | null;
  status?: Request["status"];
  estimated?: boolean;
};
export type Lane = {
  id: string;
  label: string;
  kind: string;
  bars: Bar[];
  spanIds: string[];
  claims?: string[];
  reads?: number;
  background?: boolean;
};
export type Insight = {
  kind: "length" | "rejections" | "serialization" | "waves" | "straggler";
  label: string;
  detail: string;
  laneId: string;
};
export type Edge = { fromId: string; toId: string; kind: string; label: string };

const read = Effect.fn("trace.read")(function* (root: string, target: string) {
  if (!existsSync(join(root, ".tenet/v2/index.sqlite")))
    return yield* Effect.fail(problem("No Tenet history in " + root));
  const history = yield* publishedHistory(root);
  if (!history) return yield* problem("No Tenet history in " + root);
  const archive = target === "latest" ? yield* history.latest() : yield* history.read(target);
  if (!archive) return yield* problem("No published Tenet runs in " + root);
  const { seal, get, report, links } = archive;
  const doc = archivedChecklist(yield* parse(StoredChecklist, yield* get(seal.document)));
  const plan = yield* parse(ArchivedPlan, yield* get(seal.plan));
  const probes = yield* Effect.forEach(doc.settledProbes, ({ object, hit }) =>
    get(object).pipe(
      Effect.flatMap((bytes) => parse(ProbeReceipt, bytes)),
      Effect.map((r) => r.adapter + (hit ? " (cached)" : "")),
    ),
  );
  const empty: Transcript = { chunks: [], conversations: {}, turns: {} };
  const transcript = archive.pi
    ? yield* inspectTranscript(archive).pipe(Effect.orElseSucceed(() => empty))
    : empty;
  const sidecar = yield* readTraceSidecar(root, report.run);
  return buildTrace({
    started: seal.started,
    doc,
    plan,
    report,
    links,
    probes,
    transcript,
    sidecar,
  });
});

export function readTrace(repo: string, target = "latest") {
  return Effect.runPromise(Effect.scoped(read(resolve(repo), target)));
}

function track(tid: number, name: string) {
  return { ph: "M", pid: 1, tid, ts: 0, name: "thread_name", args: { name } };
}

function slice(
  tid: number,
  cat: string,
  bar: { label: string; start: number; end: number },
  args: object,
) {
  return {
    ph: "X",
    pid: 1,
    tid,
    cat,
    name: bar.label,
    ts: bar.start * 1000,
    dur: (bar.end - bar.start) * 1000,
    args,
  };
}

export function perfetto(trace: Trace) {
  const traceEvents: object[] = [];
  const points = new Map<string, { tid: number; start: number; end: number }>();
  for (const [i, lane] of trace.lanes.entries()) {
    const tid = i + 1;
    if (!lane.bars.length) continue;
    traceEvents.push(track(tid, lane.label));
    for (const bar of lane.bars) {
      points.set(bar.id, { tid, start: bar.start, end: bar.end });
      traceEvents.push(
        slice(tid, lane.kind, bar, {
          kind: bar.barKind,
          estimated: bar.estimated,
          conversation: bar.conversation,
          entry: bar.entry,
          status: bar.status,
          tools: bar.tools,
          claims: lane.claims,
          reads: lane.reads,
        }),
      );
    }
  }
  for (const [i, span] of trace.spans.entries()) {
    if (points.has(span.id)) continue;
    const tid = trace.lanes.length + i + 1;
    const { id, name, parent, conversation, outcome } = span;
    traceEvents.push(
      track(tid, name),
      slice(tid, "lifecycle", span, { id, parent, conversation, outcome }),
    );
  }
  for (const [i, edge] of trace.edges.entries()) {
    const from = points.get(edge.fromId);
    const to = points.get(edge.toId);
    ok(from && to, "Trace edge references a missing bar");
    const flow = { pid: 1, id: i + 1, name: edge.label, cat: edge.kind };
    traceEvents.push(
      { ...flow, ph: "s", tid: from.tid, ts: Math.max(from.start * 1000, from.end * 1000 - 1) },
      { ...flow, ph: "f", tid: to.tid, ts: to.start * 1000, bp: "e" },
    );
  }
  return { traceEvents };
}

// Replace even a pre-existing public file or symlink without exposing transcript bytes.
async function write(path: string, data: string) {
  const temp = path + "." + crypto.randomUUID() + ".tmp";
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await using file = await open(temp, "wx", 0o600);
  try {
    await file.writeFile(data);
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
  return Buffer.byteLength(data);
}

const files = { read: readTrace, write };

function summary(insights: Insight[]) {
  const groups = Map.groupBy(insights, (i) => i.kind);
  const lines = [];
  for (const [kind, items] of groups) {
    if (kind === "rejections" && items.length > 1) {
      const lanes = items.slice(0, 3).map((i) => i.label);
      if (items.length > 3) lanes.push("and " + (items.length - 3) + " more lanes");
      lines.push(lanes.join(", "));
    } else lines.push(items[0]!.detail);
  }
  if (lines.length === 1) lines.unshift("Bottlenecks");
  return lines.map((line) => Bun.stripANSI(line).replace(/[\p{Cc}\p{Cf}]/gu, " "));
}

async function generate(args: string[], io: typeof files) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      repo: { type: "string" },
      out: { type: "string" },
      perfetto: { type: "string" },
    },
  });
  const target = positionals[0] ?? "latest";
  if (positionals.length > 1 || !/^(latest|R[1-9]\d*)$/u.test(target))
    throw new Error(
      "Usage: mise run trace [R1|latest] [--repo path] [--out file.html] [--perfetto file.json]",
    );
  const repo = resolve(values.repo ?? ".");
  const trace = await io.read(repo, target);
  const out = resolve(values.out ?? join(repo, ".tenet/v2", "trace-" + trace.run + ".html"));
  if (values.perfetto && resolve(values.perfetto) === out)
    throw new Error("Choose distinct HTML and JSON paths");
  await io.write(out, renderTrace(trace));
  if (values.perfetto) await io.write(values.perfetto, JSON.stringify(perfetto(trace)));
  return { out, trace };
}

export async function traceCli(args: string[], io = files) {
  return (await generate(args, io)).out;
}

if (import.meta.main) {
  try {
    const { out, trace } = await generate(process.argv.slice(2), files);
    console.log([out, ...summary(trace.insights)].join("\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
