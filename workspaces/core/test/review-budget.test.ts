import { TestClock } from "effect/testing";
import { Clock, Effect, Exit as FxExit, Scope, Fiber, Cause } from "effect";
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import * as Pi from "@earendil-works/pi-ai";
import { Harness, createRegistry } from "@earendil-works/pi-durable";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { reviewOptions } from "../src/cli/review.ts";
import * as C from "../src/contracts/index.ts";
import type { Progress } from "../src/evidence/index.ts";
import * as R from "../src/review/index.ts";
import { makeJsonlTracerLayer } from "../src/kernel/index.ts";
import { reviewDoc } from "../src/review/state.ts";

let scope = Scope.makeUnsafe();
const runEffect = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
let directory: string | undefined;
afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, FxExit.void));
  scope = Scope.makeUnsafe();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function fixture(count = 2, broken = false) {
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const overlay = Array.from({ length: count }, (...[, i]) => ({
    path: "src/" + i + ".ts",
    text: broken && i === 0 ? "export const n = 0" : "export const n = 1",
  }));
  overlay.push({
    path: ".contracts/api/CONTRACT.md",
    text: '---\nid: api\nkind: package\nowner: team\ngoverns: ["src/**"]\n---\n## Export one {#number}',
  });
  const project = await runEffect(C.openProject({ root, overlay, base: null, cache: null }, []));
  const inventory = await runEffect(C.compile(project, "all", "full"));
  const events: Progress[] = [];
  const choice = { model: { provider: "faux", modelId: "faux-1" }, thinkingLevel: "off" } as const;
  const options: R.ReviewOptions = {
    coordinator: choice,
    tiers: { fast: choice, standard: choice, deep: choice },
    classify: false,
    limits: { maxTokens: 1e6, maxConcurrency: 4, maxUsd: 5, maxSpawns: 20, maxWallMs: 10000 },
  };
  const provider: { stream?: R.StreamFn } = {};
  const emit = (event: Progress) => Effect.sync(() => void events.push(event));
  return { provider, project, inventory, options, events, emit };
}

type Task = Awaited<ReturnType<typeof fixture>> & { sessionDir?: string };
function runReview(job: Task) {
  return R.execute(job).pipe(Effect.provide(R.reviewProviderLayer(job.provider)));
}
const execute = (job: Task) => Effect.runPromise(runReview(job));
type Stream = ReturnType<R.StreamFn>;
const streamEvents = Pi.createAssistantMessageEventStream;
function reply(calls: Pi.ToolCall[] = [], tokens = 10, usd = 0, stream = streamEvents()) {
  const reason = calls.length ? "toolUse" : "stop";
  const message = Pi.fauxAssistantMessage(calls.length ? calls : "Done", { stopReason: reason });
  message.usage.input = message.usage.totalTokens = tokens;
  message.usage.cost.input = message.usage.cost.total = usd;
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

function citation(path: string, quote: string) {
  return { side: "head", path, startLine: 1, startColumn: 18, endLine: 1, endColumn: 19, quote };
}

function submit({ id, target }: C.Obligation) {
  return Pi.fauxToolCall("submit", {
    id,
    outcome: "holds",
    summary: "Numeric literal",
    citations: [citation(target, "1")],
    defects: [],
  });
}

function violation({ id, target: path }: C.Obligation, outcome: string) {
  const defect = {
    path,
    line: 1,
    column: 18,
    anchor: "0",
    code: "number",
    severity: "error",
    message: "Invalid export",
    observed: "Zero",
    expected: "One",
    consequence: "Wrong count",
    guidance: "Export one",
  };
  return Pi.fauxToolCall("submit", {
    id,
    outcome,
    summary: "Zero instead of one",
    citations: [citation(path, "0")],
    defects: [defect],
  });
}

function spawn({ id }: C.Obligation) {
  return Pi.fauxToolCall("review", { id, role: "reviewer" });
}

function parent({ messages }: Pi.TranscriptContext) {
  return Pi.getCurrentTools(messages).some((t) => t.name === "review");
}

function item(inventory: C.Inventory, transcript: Pi.TranscriptContext) {
  const found = inventory.items.find((o) => JSON.stringify(transcript.messages).includes(o.id));
  if (!found) throw new Error("Unknown assignment");
  return found;
}

test("eight parallel assignments run at most four children at once", async () => {
  const job = await fixture(8);
  const pending = new Map<Stream, C.Obligation>();
  let peak = 0;
  job.provider.stream = (...[, transcript]) => {
    if (transcript.messages.some((m) => m.role === "assistant")) return reply();
    if (parent(transcript)) return reply(job.inventory.items.map(spawn), 10, 0.1);
    const stream = streamEvents();
    pending.set(stream, item(job.inventory, transcript));
    peak = Math.max(peak, pending.size);
    if (pending.size === 4) {
      setImmediate(() => {
        for (const [held, assignment] of pending) reply([submit(assignment)], 10, 0.01, held);
        pending.clear();
      });
    }
    return stream;
  };
  const result = await execute(job);
  expect(result.error).toBeNull();
  expect(result.costUsd).toBe(0.18);
  expect(result.results.filter((r) => r.outcome === "holds")).toHaveLength(8);
  expect(peak).toBe(4);
});

function blocked(signal?: AbortSignal, stop?: () => void, usd = 0) {
  const stream = streamEvents();
  const abort = () => {
    stop?.();
    const error = Pi.fauxAssistantMessage("", { stopReason: "aborted" });
    error.usage = structuredClone(error.usage);
    error.usage.cost.total = usd;
    error.usage.totalTokens = usd ? 10 : 0;
    stream.push({ type: "error", reason: "aborted", error });
    stream.end(error);
  };
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  return stream;
}

test("explicit zero caps prevent even the coordinator request", async () => {
  const job = await fixture(1);
  const limits = job.options.limits;
  let calls = 0;
  job.provider.stream = () => {
    calls++;
    return reply([], 10, 0.125);
  };
  for (const key of ["TENET_MAX_USD", "TENET_MAX_TOKENS", "TENET_MAX_WALL_MS"]) {
    const env = { OPENAI_API_KEY: "test", [key]: "0" };
    const options = Effect.runSync(reviewOptions(env));
    if (!options) throw new Error("Missing limits");
    job.options.limits = options.limits;
    expect((await execute(job)).costUsd).toBe(0);
    for (const value of ["-1", "NaN", "invalid", "Infinity"])
      expect(() => Effect.runSync(reviewOptions({ ...env, [key]: value }))).toThrow(key);
  }
  job.options.limits = { ...limits, maxSpawns: 0 };
  await execute(job);
  expect(calls).toBe(0);
});

for (const limit of ["maxTokens", "maxUsd", "maxSpawns", "maxWallMs"] as const) {
  test(limit + " preserves a verified result when the next request cannot finish", async () => {
    const job = await fixture(2, true);
    const [a, b] = job.inventory.items;
    if (!a || !b) throw new Error("Missing work");
    const cap = { maxTokens: 50000, maxUsd: 0.5, maxSpawns: 2, maxWallMs: 10000 }[limit];
    job.options.limits = { ...job.options.limits, [limit]: cap };
    const clock = await runEffect(TestClock.make());
    await runEffect(clock.setTime(Date.now()));
    const tokens = limit === "maxTokens" ? 49960 : 10;
    const usd = limit === "maxUsd" ? 0.5 : 0;
    job.provider.stream = (...[, transcript, settings]) => {
      const turn = transcript.messages.filter((m) => m.role === "assistant").length;
      if (parent(transcript)) {
        if (!turn) return reply([spawn(a)]);
        if (turn === 1) return reply([Pi.fauxToolCall("review", { id: a.id, role: "challenger" })]);
        if (turn === 2) return reply([spawn(b)]);
        return reply();
      }
      if (turn) return reply();
      if (item(job.inventory, transcript) === b) {
        if (limit === "maxWallMs") Effect.runFork(clock.adjust(cap));
        return blocked(settings?.signal);
      }
      if (!JSON.stringify(transcript.messages.find((m) => m.role === "user")).includes("evidence"))
        return reply([violation(a, "violated")]);
      return reply([violation(a, "confirmed")], tokens, usd);
    };
    const timed = runReview(job).pipe(Effect.provideService(Clock.Clock, clock));
    const result = await runEffect(timed);
    expect(result.end).toBe("finished");
    expect(result.results.map((r) => r.outcome)).toEqual(["violated", "unverified"]);
    expect(job.events.map((e) => e.id)).toEqual([a.id, b.id]);
  });
}

async function inspect(directory: string) {
  const storage = await openNodeJsonlStorage(directory, context, { readOnly: true });
  const options = { models: Pi.createModels(), registry: createRegistry(), readOnly: true };
  const harness = await Harness.open(storage, options, context);
  try {
    const doc = await harness.snapshot(reviewDoc, context);
    if (!doc) throw new Error("Missing review");
    const { tasks } = await harness.inspect(context);
    const children = doc.children.map((c) => [c.conversation, c.submission]);
    return { root: doc.root, children, tasks };
  } finally {
    await harness.close(context);
  }
}

async function interruptSession(
  job: Task,
  sessionDir: string,
  copy: string,
  ready: Promise<void>,
  paid: AbortController,
) {
  const settled = Promise.withResolvers<void>();
  let cost = 0;
  const tracing = makeJsonlTracerLayer(({ name, attributes }) => {
    if (name === "tenet.review.review" && attributes.cost_usd === 0.2) settled.resolve();
    if (name === "tenet.review.session" && typeof attributes.cost_usd === "number")
      cost = attributes.cost_usd;
  });
  const running = Effect.runFork(runReview({ ...job, sessionDir }).pipe(Effect.provide(tracing)));
  try {
    await ready;
    await cp(sessionDir, copy, { recursive: true });
    // Only the provider can confirm a charge. Leave the other stream pending at interruption.
    paid.abort();
    await settled.promise;
  } finally {
    await Effect.runPromise(Fiber.interrupt(running));
  }
  const exit = await Effect.runPromise(Fiber.await(running));
  expect(FxExit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  expect(cost).toBe(0.3);
}

test("cancellation joins streams and parked JSONL recovery preserves identity and charges", async () => {
  const job = await fixture();
  directory = await mkdtemp(join(tmpdir(), "tenet-pi-"));
  const sessionDir = join(directory, "original");
  const copy = join(directory, "copy");
  const ready = Promise.withResolvers<void>();
  const paid = new AbortController();
  let live = 0;
  job.provider.stream = (...[, transcript, settings]) => {
    if (parent(transcript)) return reply(job.inventory.items.map(spawn), 10, 0.1);
    const assigned = item(job.inventory, transcript);
    const first = assigned === job.inventory.items[0];
    const started = transcript.messages.some((m) => m.role === "assistant");
    if (first && !started) return reply([submit(assigned)]);
    if (++live === 2) ready.resolve();
    if (first) return blocked(settings?.signal, () => live--);
    return blocked(paid.signal, () => live--, 0.2);
  };
  await interruptSession(job, sessionDir, copy, ready.promise, paid);
  expect(live).toBe(0);
  expect((await inspect(sessionDir)).tasks).toHaveLength(0);
  const before = await inspect(copy);
  expect(before.children).toHaveLength(2);
  expect(before.tasks.filter((t) => t.record.state.status === "sleeping")).toHaveLength(2);
  expect(job.events).toHaveLength(1);
  const resumedJob = await fixture();
  resumedJob.provider.stream = (...[, transcript]) => {
    if (transcript.messages.some((m) => m.role === "assistant")) return reply();
    return reply([submit(item(resumedJob.inventory, transcript))]);
  };
  const resumed = await execute({ ...resumedJob, sessionDir: copy });
  expect(resumed.error).toBeNull();
  expect(resumed.costUsd).toBe(0.1);
  expect(resumed.results.map((r) => r.outcome)).toEqual(["holds", "holds"]);
  expect(resumedJob.events).toHaveLength(2);
  expect(await inspect(copy)).toEqual({ ...before, tasks: [] });
}, 15000);
