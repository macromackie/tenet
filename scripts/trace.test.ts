import { expect, test } from "bun:test";
import { buildTrace, type Source } from "./trace-model.ts";
import { renderTrace } from "./trace-html.ts";
import { chmodSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { check } from "../workspaces/core/src/cli/check.ts";
import { renderer } from "../workspaces/core/src/cli/progress.ts";
import { readTraceSidecar } from "../workspaces/core/src/cli/index.ts";
import { tree } from "../workspaces/core/src/storage/sessions.ts";
import { fixture as withoutPi } from "../workspaces/core/test/check/driver.ts";
import * as reviewHarness from "../workspaces/core/test/review/harness.ts";
import { perfetto, readTrace, traceCli } from "./trace.ts";

const started = 1_700_000_000_000;

function turn(conversation: number, entry: number, start: number, end: number) {
  const role = conversation === 1 ? "coordinator" : "worker";
  const times = { startedMs: started + start, endedMs: started + end };
  return { status: "settled" as const, role, conversation, entry, ...times };
}

const requests = [
  turn(1, 5, 120, 200),
  turn(2, 7, 230, 310),
  turn(3, 10, 235, 500),
  turn(2, 13, 340, 400),
  turn(4, 14, 430, 780),
  turn(1, 18, 800, 900),
];

function span(name: string, a: number, b: number, parent: string | null = null) {
  return { id: name, name, parent, startedMs: started + a, endedMs: started + b };
}
const review = "tenet.check.coordinate";
const probes = "tenet.tools.run";
const spans = [
  span("tenet.snapshot.capture", 0, 44),
  span(review, 100, 920),
  { ...span(probes, 110, 250), label: "native" },
  span("tenet.sandbox.probe", 118, 241, probes),
  span("tenet.check.warmStatus", 125, 165),
  span("tenet.snapshot.captureSeed", 134, 159, "tenet.check.warmStatus"),
  span("tenet.review.delegate", 205, 795, review),
  { ...span("tenet.review.dispatch", 218, 229), conversation: 2 },
  {
    ...span("pi.durable.phase", 320, 336),
    conversation: 2,
    label: "read",
    detail: "pi.tool · call",
  },
  span("tenet.review.read", 321, 334, "pi.durable.phase"),
  span("tenet.check.stageClaims", 930, 946),
  span("tenet.check.stageEvidence", 950, 995),
  span("tenet.tools.validationFence", 960, 990, "tenet.check.stageEvidence"),
];
const sentinel = "</script><script>bad()</script>";

const tool = { id: "t", name: "read", argsRef: 2, resultRef: 3, durationMs: 6, isError: false };
function fixture(): Source {
  const tools = [{ ...tool, claims: [], decisions: [] }];
  const parts = [{ claim: "C1" }];
  const link = { conversation: 2, entry: 13, kind: "pi.assistant" };
  const prePublication = { probes: { elapsedMs: 140 }, finalization: { elapsedMs: 80 } };
  const spend = { requests: 6, usd: 0.01 };
  return {
    started,
    transcript: {
      chunks: [sentinel, "secret prompt", "private arguments", "private result"],
      conversations: { 2: { promptRefs: [1], systemRefs: [], compactions: [] } },
      turns: { "2/7": { conversation: 2, entry: 7, textRefs: [0], tools } },
    },
    report: { run: "R7", elapsedMs: 1000, gaps: [], spend, diagnostics: { prePublication } },
    plan: { claims: [{ id: "C1", clause: "policy#configuration-lifecycle" }] },
    doc: {
      timings: { requests: [...requests].reverse(), spans },
      batches: [
        { id: "B1", conversation: 2, parts, answer: 13, proposal: null, reports: ["D1"] },
        { id: "B2", conversation: 3, parts, answer: 10, proposal: null, reports: [] },
        { id: "B3", conversation: 4, parts, answer: 14, proposal: "V1", reports: [] },
      ],
      proposals: [{ id: "V1", decision: "D1" }],
      consultations: [{ conversation: 2, call: "inspect" }],
    },
    probes: ["native"],
    links: ["read", "report"].map((call) => ({ ...link, call })),
  };
}

test("recorded boundaries and proposal ownership determine the critical path", () => {
  const trace = buildTrace(fixture());
  expect(trace.edges.map((e) => [e.kind, e.fromId, e.toId])).toEqual([
    ["dispatch", "startup", "Coordinator/1"],
    ["prestart", "startup", "probes"],
    ["delegate", "Coordinator/1", "B1/1"],
    ["delegate", "Coordinator/1", "B2/1"],
    ["confirm", "B1/2", "B3/1"],
    ["settle", "B3/1", "Coordinator/2"],
    ["publish", "Coordinator/2", "seal"],
  ]);
  expect(trace.straggler).toBe("B3");
  expect(trace.insights).toEqual([]);
  const bars = trace.lanes.flatMap((l) => l.bars);
  expect(bars.find((b) => b.id === "startup")?.end).toBe(100);
  expect(bars.find((b) => b.id === "seal")?.start).toBe(930);
  expect(bars.find((b) => b.label === "native")).toMatchObject({ start: 110, end: 250 });
  expect(bars.find((b) => b.id === "B1/2")).toMatchObject({ start: 340, end: 400, tools: 2 });
});

test("legacy diagnostics give aggregate probe timing without inventing individual times", () => {
  const source = fixture();
  source.doc.timings = { requests };
  const trace = buildTrace(source);
  expect(trace.lanes.at(-1)?.label).toBe("Pre-publish only (pack unmeasured)");
  const lane = (id: string) => trace.lanes.find((l) => l.id === id) ?? expect.unreachable(id);
  expect(lane("startup").bars[0]?.end).toBe(120);
  expect(lane("probes").bars[0]).toMatchObject({ start: 120, end: 260 });
  expect(lane("probe/0").bars).toEqual([]);
  expect(lane("seal").bars[0]?.start).toBe(920);
  expect(lane("B1").bars.slice(1, 3)).toMatchObject([
    { barKind: "tool", start: 310, end: 316, estimated: true },
    { label: "Prep / commit", start: 316, end: 340 },
  ]);
  expect(lane("B1").claims).toEqual(["policy#configuration-lifecycle · C1"]);
  expect(trace.edges.find((e) => e.kind === "confirm")?.fromId).toBe("B1/2");
});

test("attributed spans fill each gap once and keep background work separate", () => {
  const trace = buildTrace(fixture());
  const lane = (id: string) => trace.lanes.find((l) => l.id === id) ?? expect.unreachable(id);
  expect(lane("startup").spanIds).toContain("span/tenet.snapshot.capture");
  expect(lane("seal").spanIds).toContain("span/tenet.tools.validationFence");
  for (const id of [
    "warm",
    "probes",
    "span/tenet.sandbox.probe",
    "span/tenet.snapshot.captureSeed",
  ])
    expect(lane(id).background).toBeTrue();
  expect(lane("Coordinator").bars.find((b) => b.barKind === "wait")).toMatchObject({
    start: 205,
    end: 795,
  });
  const worker = lane("B1");
  expect(worker.bars[0]).toMatchObject({ barKind: "prep", start: 218 });
  expect(worker.bars.find((b) => b.barKind === "llm")).toMatchObject({
    turnKey: "2/7",
    status: "settled",
  });
  expect(worker.spanIds).toContain("span/tenet.review.read");
  const tools = worker.bars.filter((b) => b.barKind === "tool");
  expect(tools[0]?.start).toBe(320);
  expect(tools.at(-1)?.end).toBe(336);
  for (const { bars } of [worker, lane("Coordinator")])
    expect(bars.slice(1).map((b) => b.start)).toEqual(bars.slice(0, -1).map((b) => b.end));
});

test("aggregate phase rounding cannot send publication backwards in time", () => {
  const source = fixture();
  source.doc.timings = { requests, finalizationMs: 112 };
  const trace = buildTrace(source);
  expect(trace.lanes.at(-1)?.bars[0]?.start).toBe(900);
});

test("an early probe kickoff cannot point backwards from startup", () => {
  const source = fixture();
  source.doc.timings = { requests, spans: [span(probes, 84, 92), ...spans] };
  const { lanes } = buildTrace(source);
  expect(lanes[0]?.bars[0]?.end).toBe(84);
});

test("later waves originate from the coordinator turn that requested them", () => {
  const source = fixture();
  const second = [turn(1, 18, 10000, 10200), turn(5, 19, 10300, 20300), turn(1, 21, 20400, 20500)];
  source.doc.timings = { requests: [...requests.slice(0, -1), ...second], finalizationMs: 50 };
  const parts = ["C2", "C3", "C4", "C5", "C6"].map((claim) => ({ claim }));
  const rejected = { ...tool, name: "report", isError: true, claims: [], decisions: [] };
  const tools = [rejected, rejected, rejected];
  const worker = { conversation: 5, entry: 19, textRefs: [], tools };
  source.transcript!.turns["5/19"] = { ...worker, stopReason: "length" };
  source.doc.batches = [
    ...source.doc.batches,
    { id: "B4", conversation: 5, answer: 19, proposal: null, parts, reports: [] },
  ];
  const { edges, insights } = buildTrace(source);
  expect(Object.fromEntries(insights.map((i) => [i.kind, i.laneId]))).toEqual({
    serialization: "Coordinator",
    waves: "Coordinator",
    straggler: "B4",
    length: "B4",
    rejections: "B4",
  });
  expect(edges.find((e) => e.toId === "B4/1")?.fromId).toBe("Coordinator/2");
  expect(edges.find((e) => e.toId === "Coordinator/3")?.fromId).toBe("B4/1");
});

test("the viewer embeds inert trace data and executable pinch and arrow controls", () => {
  const source = fixture();
  source.plan.claims = [{ id: "C1", clause: "</script><script>bad()</script>" }];
  const trace = buildTrace(source);
  const html = renderTrace(trace);
  expect(html).not.toContain('id="insights"');
  function content(selector: string) {
    let value = "";
    new HTMLRewriter()
      .on(selector, {
        text(chunk) {
          value += chunk.text;
        },
      })
      .transform(html);
    return value;
  }
  const json = content("script#data"),
    code = content("script:not(#data)");
  expect(JSON.parse(json)).toEqual(trace);
  expect(html).toContain('<marker id="head"');
  expect(html).not.toMatch(/<script\b[^>]*\bsrc\s*=/iu);
  expect(html).toContain('id="background" aria-pressed="false"');
  expect(html).toContain('id="panel" hidden');
  expect(code).not.toContain("innerHTML");
  expect(json).not.toContain("<");
  expect(code).not.toContain("bad()");
  expect(() => new Function(code)).not.toThrow();
  const events = ["wheel", "ctrlKey", "gesturestart", "gesturechange", "themechange"];
  const controls = ["Arguments", "Result", "Show full", "Prev turn", "Next turn"];
  for (const value of [...events, ...controls]) expect(code).toContain(value);
});

test("Perfetto includes metadata and paired microsecond flows without transcript content", () => {
  const trace = buildTrace(fixture());
  const output = perfetto(trace);
  for (const chunk of trace.transcript.chunks) expect(JSON.stringify(output)).not.toContain(chunk);
  const { traceEvents } = output;
  expect(traceEvents).toContainEqual(expect.objectContaining({ ph: "X", ts: 340000, dur: 60000 }));
  const id = trace.edges.findIndex((e) => e.kind === "confirm") + 1;
  expect(traceEvents).toContainEqual(
    expect.objectContaining({ ph: "s", id, cat: "confirm", ts: 399999 }),
  );
  expect(traceEvents).toContainEqual(
    expect.objectContaining({ ph: "f", id, cat: "confirm", ts: 430000, bp: "e" }),
  );
});

test("invalid selectors and repositories fail before creating an archive", async () => {
  await expect(traceCli(["R0"])).rejects.toThrow("Usage");
  await expect(traceCli(["--repo", import.meta.path])).rejects.toThrow("No Tenet history");
});

test("a published run without Pi or a sidecar still opens", async () => {
  using repo = withoutPi();
  await repo.run();
  const trace = await readTrace(repo.root);
  expect(trace.transcript).toEqual({ chunks: [], conversations: {}, turns: {} });
  expect(trace.lanes.at(-1)?.label).toBe("Pre-publish only (pack unmeasured)");
});

test("reading a published run attaches verified turns and publication without changing storage", async () => {
  const { fixture, options, script, direct } = reviewHarness;
  using repo = fixture();
  const action = {
    cmd: "check",
    scope: "all",
    base: null,
    fresh: true,
    options,
    format: "json",
  } as const;
  const progress = renderer({ cwd: () => repo.root, out() {}, err() {} });
  const provider = { stream: script(direct).stream };
  const report = await Effect.runPromise(
    check(repo.root, action, { provider }, progress, Date.now()),
  );
  const base = join(repo.root, ".tenet/v2");
  const before = tree(base);
  const trace = await readTrace(repo.root);
  expect(tree(base)).toEqual(before);
  const sidecar = await Effect.runPromise(readTraceSidecar(repo.root, report.run));
  if (!sidecar) return expect.unreachable("Missing publication timings");
  expect(trace.duration).toBe(sidecar.finishedMs - sidecar.startedMs);
  const seal = trace.lanes.at(-1) ?? expect.unreachable("Missing publication lane");
  expect(seal.label).toBe("Finalize & Publish");
  for (const s of sidecar.spans) expect(seal.spanIds).toContain("span/" + s.id);
  const bar = trace.lanes.find((l) => l.kind === "coord")?.bars.find((b) => b.barKind === "llm");
  if (!bar?.turnKey) return expect.unreachable("Missing coordinator turn");
  expect(trace.transcript.turns[bar.turnKey]?.tools[0]?.name).toBe("checklist");
  const out = join(base, "trace-" + report.run + ".html");
  writeFileSync(out, "old");
  chmodSync(out, 0o644);
  const json = join(repo.root, "trace.json");
  expect(await traceCli(["--repo", repo.root, report.run, "--perfetto", json])).toBe(out);
  expect(await Bun.file(json).text()).toBe(JSON.stringify(perfetto(trace)));
  expect(await Bun.file(out).text()).toBe(renderTrace(trace));
  expect(statSync(out).mode & 0o777).toBe(0o600);
});
