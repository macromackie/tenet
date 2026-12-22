import { Schema as S } from "effect";
import type { Transcript, TranscriptTool } from "../workspaces/core/src/review/index.ts";
import type { Bar, Batch, Edge, Lane, Request, Source, Insight } from "./trace.ts";
import { recorded, fill, type Span } from "./trace-ui.ts";
export type { Source } from "./trace.ts";
export type Trace = ReturnType<typeof buildTrace>;

function empty(id: string, kind: string): Lane {
  return { id, label: id, kind, bars: [], spanIds: [] };
}
function role({ role, conversation }: Request) {
  if (role === "coordinator" || conversation === 1) return "Coordinator";
  return role + " " + (conversation ?? "");
}
function turnLanes({ doc, links, plan, started, transcript }: Source, spans: Span[]) {
  const claims = new Map(plan.claims.map((c) => [c.id, c.clause]));
  const workers = new Map(doc.batches.map((b) => [b.conversation, b]));
  const calls = links.filter((l) => l.kind === "pi.assistant" && l.call);
  const counts = Map.groupBy(calls, (l) => l.conversation + "/" + l.entry);
  const lanes = new Map<string, Lane>([["Coordinator", empty("Coordinator", "coord")]]);
  const toolCount = (key: string) =>
    transcript?.turns[key]?.tools.length ?? counts.get(key)?.length ?? 0;
  function laneFor(r: Request) {
    const batch = workers.get(r.conversation ?? -1);
    const id = batch?.id ?? role(r);
    return lanes.getOrInsertComputed(id, () =>
      batch ? workerLane(batch, claims, doc) : empty(id, "other"),
    );
  }
  const requests = doc.timings?.requests ?? [];
  for (const r of requests.toSorted((a, b) => a.startedMs - b.startedMs)) {
    const { conversation, entry, status } = r;
    const { id, bars } = laneFor(r);
    const start = Math.max(0, r.startedMs - started);
    const end = Math.max(start, (r.endedMs ?? r.startedMs) - started);
    const turnKey = conversation + "/" + entry;
    const label = r.endedMs === null ? "Unfinished" : "Turn";
    const turn = { conversation, entry, status, turnKey, tools: toolCount(turnKey) };
    const bar = { id: id + "/" + (bars.length + 1), label, start, end };
    bars.push({ ...bar, barKind: "llm", ...turn });
  }
  for (const { bars } of lanes.values())
    bars.forEach((b, i) => (b.label += " " + (i + 1) + "/" + bars.length));
  for (const b of workers.values()) {
    if (spans.some((s) => s.conversation === b.conversation))
      lanes.getOrInsertComputed(b.id, () => workerLane(b, claims, doc));
  }
  return lanes;
}

function workerLane(b: Batch, claims: Map<string, string>, doc: Source["doc"]) {
  const lane = empty(b.id, b.proposal ? "confirm" : "worker");
  const names = b.parts.map((p) => claims.get(p.claim) ?? p.claim);
  const title = names[0]?.split("#").at(-1) ?? "";
  lane.label = b.id + "  " + (b.proposal ? "Confirm " + b.proposal + " · " : "") + title;
  lane.reads = doc.consultations?.filter((q) => q.conversation === b.conversation).length ?? 0;
  lane.claims = b.parts.map((p, i) => names[i] + " · " + p.claim);
  return lane;
}

const coordinator = /^tenet\.(check\.coordinate|review\.(prepare|execute|delegate))$/;
function single(bar: Bar, spans: Span[], background = false, kind = bar.id): Lane {
  const spanIds = spans.map((s) => s.id);
  return { id: bar.id, label: bar.label, kind, bars: [bar], spanIds, background };
}
function elapsed({ doc, report }: Source) {
  const pre = report.diagnostics?.prePublication ?? {};
  const { probesMs, finalizationMs } = doc.timings ?? {};
  const probes = probesMs ?? pre.probes?.elapsedMs ?? 0;
  const finish = finalizationMs ?? pre.finalization?.elapsedMs ?? 0;
  return { probes, finish };
}
function background(source: Source, offset: number, spans: Span[]) {
  const warm = spans.filter((s) => /\.(warmStatus|captureHistory|captureSeed)$/.test(s.name));
  const probes = spans.filter((s) => /^tenet\.(tools\.(run|executeProbe)|sandbox\.)/.test(s.name));
  const ms = elapsed(source).probes;
  const rows: Lane[] = [];
  function group(id: string, label: string, children: Span[], parent: string) {
    const main = children.filter((s) => s.name === parent);
    const times = main.length ? main : children;
    const start = times[0]?.start ?? offset;
    const estimate = Math.max(start, Math.min(source.report.elapsedMs, start + ms));
    const end = times.length ? Math.max(...times.map((s) => s.end)) : estimate;
    rows.push(single({ id, label, start, end, estimated: !times.length }, children, true));
    for (const s of children) {
      if (s.name === "tenet.check.warmStatus" && main.length === 1) continue;
      rows.push(single(s, [s], true, "probe"));
    }
  }
  if (warm.length) group("warm", "Warm status", warm, "tenet.check.warmStatus");
  if (probes.length || ms || source.probes.length)
    group("probes", "Probes", probes, "tenet.tools.run");
  if (!probes.length)
    source.probes.forEach((label, i) =>
      rows.push({ ...empty("probe/" + i, "probe"), label, background: true }),
    );
  return rows;
}

function reportingTurn(source: Source, lanes: Map<string, Lane>, b: Batch, first: Bar) {
  const proposal = source.doc.proposals.find((p) => p.id === b.proposal);
  if (!proposal) return;
  const primary = source.doc.batches.find((p) => p.reports.includes(proposal.decision));
  if (!primary) return;
  const turns = lanes.get(primary.id)?.bars.filter((t) => t.end <= first.start);
  return turns?.find((t) => t.entry !== null && t.entry === primary.answer) ?? turns?.at(-1);
}

function connect(source: Source, lanes: Map<string, Lane>, coord: Bar[], bg: Lane[]) {
  const edges: Edge[] = [];
  type Point = { id: string } | undefined;
  function link(from: Point, to: Point, kind: string, label: string) {
    if (from && to) edges.push({ fromId: from.id, toId: to.id, kind, label });
  }
  const startup = { id: "startup" };
  link(startup, coord[0], "dispatch", "Start review");
  const probes = bg.find((l) => l.id === "probes");
  link(startup, probes, "prestart", "Start probes");
  const delegated = new Map<Bar, Set<string>>();
  const waits = new Map<Bar | undefined, Lane>();
  for (const b of source.doc.batches) {
    const lane = lanes.get(b.id);
    if (!lane?.bars.length) continue;
    const first = lane.bars[0]!;
    const last = lane.bars.at(-1)!;
    const parent = reportingTurn(source, lanes, b, first);
    const caller = coord.findLast((t) => t.end <= first.start);
    if (parent) link(parent, first, "confirm", "Confirm " + b.proposal);
    else if (caller) {
      link(caller, first, "delegate", "Delegate " + b.id);
      const claims = delegated.getOrInsertComputed(caller, () => new Set());
      b.parts.forEach((part) => claims.add(part.claim));
    }
    const next = coord.find((t) => t.start >= last.end);
    const prior = waits.get(next);
    if (!prior || prior.bars.at(-1)!.end < last.end) waits.set(next, lane);
  }
  for (const [next, lane] of waits)
    link(lane.bars.at(-1), next, "settle", "Resume after " + lane.id);
  link(coord.at(-1), { id: "seal" }, "publish", "Seal report");
  const length = (lane: Lane) => lane.bars.at(-1)!.end - lane.bars[0]!.start;
  const straggler = [...waits.values()].sort((a, b) => length(b) - length(a))[0];
  return { delegated, edges, straggler: straggler?.id };
}

const finishing =
  /\.(stageClaims|stageEvidence|validationFence|publish|preparePublication|publishArchive|stop|close|scanArchive)$/;
function phases(source: Source, spans: Span[], coord: Lane, duration: number) {
  const final = spans.filter((s) => finishing.test(s.name));
  const estimate = source.report.elapsedMs - elapsed(source).finish;
  const reviewEnd = Math.max(coord.bars.at(-1)?.end ?? 0, final[0]?.start ?? estimate);
  const setup = spans.filter((s) => /\.(capture|plan|inventory|open|seed)$/.test(s.name));
  const review = spans.filter((s) =>
    s.conversation == null ? coordinator.test(s.name) : s.conversation === 1,
  );
  const reviewStart = Math.min(
    reviewEnd,
    ...spans.filter((s) => /^tenet\.tools\.(run|executeProbe)$/.test(s.name)).map((s) => s.start),
    review[0]?.start ?? reviewEnd,
    coord.bars[0]?.start ?? reviewEnd,
  );
  const startup = single(
    { id: "startup", label: "Startup", start: 0, end: reviewStart, estimated: !review.length },
    setup,
  );
  const label = source.sidecar ? "Finalize & Publish" : "Pre-publish only (pack unmeasured)";
  const seal = single(
    { id: "seal", label, start: reviewEnd, end: duration, estimated: !final.length },
    final,
  );
  return { startup, seal, review, reviewStart, reviewEnd };
}

export function buildTrace(source: Source) {
  const { run, elapsedMs, spend, gaps } = source.report;
  const transcript = source.transcript ?? { chunks: [], conversations: {}, turns: {} };
  const spans = recorded(source);
  const turns = turnLanes(source, spans);
  const coord = turns.get("Coordinator")!;
  const finish = (source.sidecar?.finishedMs ?? 0) - source.started;
  const requests = [...turns.values()].flatMap((l) => l.bars.map((b) => b.end));
  const duration = Math.max(1, elapsedMs, finish, ...requests, ...spans.map((s) => s.end));
  const { startup, seal, review, reviewStart, reviewEnd } = phases(source, spans, coord, duration);
  const bg = background(source, reviewStart, spans);
  const { delegated, ...links } = connect(source, turns, coord.bars, bg);
  const insights = bottlenecks(turns, transcript, duration);
  insights.push(...waves(coord, transcript, delegated));
  turns.delete("Coordinator");
  fill(coord, review, transcript, reviewStart, reviewEnd);
  for (const lane of turns.values()) {
    const conversation =
      lane.bars[0]?.conversation ?? source.doc.batches.find((b) => b.id === lane.id)?.conversation;
    const parts = spans.filter((s) => s.conversation != null && s.conversation === conversation);
    const times = [...parts, ...lane.bars];
    const first = Math.min(...times.map((p) => p.start));
    const last = Math.max(...times.map((p) => p.end));
    fill(lane, parts, transcript, first, last, reviewEnd);
  }
  const lanes = [startup, coord, ...turns.values(), ...bg, seal];
  const summary = { run, duration, calls: spend.requests, usd: spend.usd, gaps: gaps.length };
  return { ...summary, lanes, spans, transcript, insights, ...links };
}

function seconds(ms: number) {
  return (ms / 1000).toFixed(1) + "s";
}

const claimList = S.decodeUnknownOption(S.fromJsonString(S.Struct({ claims: S.Array(S.String) })));
function delegatedClaims(t: TranscriptTool, chunks: string[]) {
  const args = claimList(chunks[t.argsRef]);
  return args._tag === "Some" ? args.value.claims : t.claims;
}

function waves(coord: Lane, transcript: Transcript, delegated: Map<Bar, Set<string>>) {
  const insights: Insight[] = [];
  const laneId = coord.id;
  const starts: Bar[] = [];
  const counts = coord.bars.map((bar) => {
    const tools = transcript.turns[bar.turnKey!]?.tools ?? [];
    const calls = tools.filter((t) => t.name === "delegate" && !t.isError);
    if (calls.length || delegated.has(bar)) starts.push(bar);
    const claims = new Set(calls.flatMap((t) => delegatedClaims(t, transcript.chunks)));
    return claims.size || delegated.get(bar)?.size || 0;
  });
  if (counts[0] === 1 && (counts[1] ?? 0) >= 5) {
    const detail = `The coordinator delegated 1 claim on turn 1, then ${counts[1]} on turn 2.`;
    insights.push({ kind: "serialization", laneId, label: "1 claim on turn 1", detail });
  }
  let gap = 0;
  for (let i = 1; i < starts.length; i++) gap = Math.max(gap, starts[i]!.end - starts[i - 1]!.end);
  if (gap >= 10_000) {
    const label = seconds(gap) + " between waves";
    const detail = `The coordinator started the next delegation wave ${seconds(gap)} later.`;
    insights.push({ kind: "waves", laneId, label, detail });
  }
  return insights;
}

const failed = S.decodeUnknownOption(S.fromJsonString(S.Struct({ ok: S.Literal(false) })));
function rejected(tool: TranscriptTool, chunks: string[]) {
  if (tool.name !== "report") return false;
  return (
    tool.isError || (tool.resultRef !== null && failed(chunks[tool.resultRef])._tag === "Some")
  );
}

function workerDuration(kind: string, bars: Bar[]) {
  if (!bars.length || (kind !== "worker" && kind !== "confirm")) return 0;
  return Math.max(...bars.map((b) => b.end)) - bars[0]!.start;
}

function bottlenecks(lanes: Map<string, Lane>, transcript: Transcript, duration: number) {
  const insights: Insight[] = [];
  const truncated = new Set<string>();
  let count = 0;
  let longest: Worker | undefined;
  for (const { id: laneId, bars, kind } of lanes.values()) {
    const turns = bars.map((b) => transcript.turns[b.turnKey!]);
    const cuts = turns.filter((t) => t?.stopReason === "length").length;
    if (cuts) truncated.add(laneId);
    count += cuts;
    const tools = turns.flatMap((t) => t?.tools ?? []);
    const rejections = tools.filter((t) => rejected(t, transcript.chunks)).length;
    if (rejections >= 3) {
      const label = laneId + " · " + rejections + " report rejections";
      const detail = `${laneId} had ${rejections} reports rejected.`;
      insights.push({ kind: "rejections", laneId, label, detail });
    }
    const ms = workerDuration(kind, bars);
    if (ms >= duration * 0.4 && ms > (longest?.ms ?? 0))
      longest = { ms, laneId, tools, n: bars.length };
  }
  if (count) {
    const laneId = truncated.values().next().value!;
    const label = count + " truncated " + turnsLabel(count);
    const detail = label + " (length) on " + [...truncated].join(", ") + ".";
    insights.unshift({ kind: "length", laneId, label, detail });
  }
  if (longest) insights.unshift(straggler(longest));
  return insights;
}

function turnsLabel(n: number) {
  return n === 1 ? "turn" : "turns";
}

type Worker = { ms: number; laneId: string; tools: TranscriptTool[]; n: number };
function straggler({ ms, laneId, tools, n }: Worker): Insight {
  const top = [...Map.groupBy(tools, (t) => t.name)]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 3)
    .map(([name, calls]) => name + " ×" + calls.length);
  const label = laneId + " · " + seconds(ms);
  const stats = [n + " " + turnsLabel(n), ...top].join(", ");
  const detail = `${laneId} took ${seconds(ms)} (${stats}).`;
  return { kind: "straggler", laneId, label, detail };
}
