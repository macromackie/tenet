import type { Transcript } from "../workspaces/core/src/review/index.ts";
import type { Bar, Batch, Edge, Lane, Request, Source, TraceSpan } from "./trace.ts";
export type { Source } from "./trace.ts";
export type Trace = ReturnType<typeof buildTrace>;

function recorded({ doc, started, sidecar }: Source) {
  const raw: TraceSpan[] = [...(doc.timings?.spans ?? []), ...(sidecar?.spans ?? [])];
  const index = new Map(raw.map((s) => [s.id, s]));
  return raw
    .sort((a, b) => a.startedMs - b.startedMs)
    .map((s) => {
      let p = s;
      const seen = new Set<string>();
      while (p.conversation == null && p.parent && !seen.has(p.id)) {
        seen.add(p.id);
        p = index.get(p.parent) ?? p;
      }
      const start = Math.max(0, s.startedMs - started);
      const end = Math.max(start, s.endedMs - started);
      const parent = s.parent ? "span/" + s.parent : null;
      const span = { ...s, id: "span/" + s.id, parent, label: s.label ?? s.name, start, end };
      if (p.conversation != null) span.conversation = p.conversation;
      return span;
    });
}
type Span = ReturnType<typeof recorded>[number];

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
    bars.push({
      id: id + "/" + (bars.length + 1),
      label,
      start,
      end,
      barKind: "llm",
      conversation,
      entry,
      status,
      turnKey,
      tools: toolCount(turnKey),
    });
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
function kind(s: Span) {
  if (s.name === "tenet.review.delegate" || s.label === "delegate") return "wait";
  if (s.name === "pi.durable.submit" && s.label === "input") return "prep";
  if (/^(read|consult|report|finish|update|checklist|search|probe)$/.test(s.label)) return "tool";
  if (/\.(read|consult|report|submit|validate)$/.test(s.name) || s.detail?.includes("pi.tool"))
    return "tool";
  return "prep";
}
function segments(turns: Bar[], spans: Span[], transcript: Transcript) {
  const parts: Bar[] = spans
    .filter((s) => s.name !== "tenet.check.coordinate")
    .map((s) => ({ ...s, barKind: kind(s) }));
  const rank = { wait: 0, tool: 1, prep: 2, llm: 3 };
  parts.sort((a, b) => rank[a.barKind!] - rank[b.barKind!] || a.end - a.start - (b.end - b.start));
  // Tool calls can overlap. Use the longest duration only where no recorded interval exists.
  for (const [i, turn] of turns.entries()) {
    const tools = transcript.turns[turn.turnKey!]?.tools ?? [];
    const ms = Math.max(0, ...tools.map((t) => t.durationMs ?? 0));
    const start = turn.end;
    const next = turns[i + 1]?.start ?? Infinity;
    if (!ms || parts.some((s) => s.barKind !== "prep" && s.start < next && s.end > start)) continue;
    const end = Math.min(start + ms, next);
    const id = turn.id + "/tools";
    const wait = tools.some((t) => t.name === "delegate");
    const label = wait ? "Delegation" : "Tool execution";
    const barKind = wait ? "wait" : "tool";
    parts.unshift({ id, label, barKind, start, end, estimated: true });
  }
  return parts;
}

function fill(
  lane: Lane,
  spans: Span[],
  transcript: Transcript,
  start: number,
  end: number,
  limit = end,
) {
  lane.spanIds = spans.map((s) => s.id);
  const parts = segments(lane.bars, spans, transcript);
  end = Math.max(end, ...parts.map((p) => Math.min(p.end, limit)));
  const bars: Bar[] = [];
  const fallback = { label: "Prep / commit", barKind: "prep", estimated: true } as const;
  function gap(a: number, b: number) {
    const cuts = parts.flatMap((s) => [s.start, s.end]).filter((t) => t > a && t < b);
    let previous;
    for (const stop of [...cuts.sort((x, y) => x - y), b]) {
      if (stop <= a) continue;
      const part = parts.find((p) => p.start <= a && p.end >= stop) ?? fallback;
      const { label, barKind = "prep", estimated = false } = part;
      const id = lane.id + "/gap/" + bars.length;
      if (previous === part) bars.at(-1)!.end = stop;
      else bars.push({ id, start: a, end: stop, label, barKind, estimated });
      previous = part;
      a = stop;
    }
  }
  for (const t of lane.bars) {
    gap(start, t.start);
    bars.push(t);
    start = Math.max(start, t.end);
  }
  gap(start, end);
  lane.bars = bars;
}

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
  link(
    startup,
    bg.find((l) => l.id === "probes"),
    "prestart",
    "Start probes",
  );
  const waits = new Map<Bar | undefined, Lane>();
  for (const b of source.doc.batches) {
    const lane = lanes.get(b.id);
    if (!lane?.bars.length) continue;
    const first = lane.bars[0]!;
    const last = lane.bars.at(-1)!;
    const parent = reportingTurn(source, lanes, b, first);
    const caller = coord.findLast((t) => t.end <= first.start);
    if (parent) link(parent, first, "confirm", "Confirm " + b.proposal);
    else link(caller, first, "delegate", "Delegate " + b.id);
    const next = coord.find((t) => t.start >= last.end);
    const prior = waits.get(next);
    if (!prior || prior.bars.at(-1)!.end < last.end) waits.set(next, lane);
  }
  for (const [next, lane] of waits)
    link(lane.bars.at(-1), next, "settle", "Resume after " + lane.id);
  link(coord.at(-1), { id: "seal" }, "publish", "Seal report");
  const length = (lane: Lane) => lane.bars.at(-1)!.end - lane.bars[0]!.start;
  const straggler = [...waits.values()].sort((a, b) => length(b) - length(a))[0];
  return { edges, straggler: straggler?.id };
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
  const links = connect(source, turns, coord.bars, bg);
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
  return { ...summary, lanes, spans, transcript, ...links };
}
