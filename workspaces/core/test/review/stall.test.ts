import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import {
  lazyStream,
  type AssistantMessage,
  type AssistantMessageEvent,
  type StreamFunction,
  type Api,
  type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { AssistantEntry } from "@earendil-works/pi-durable";
import { driver, Progress } from "../../src/check/index.ts";
import { brief } from "../../src/check/run/briefing.ts";
import {
  reviewLayer,
  reviewProviderLayer,
  scanArchive,
  type StreamFn,
} from "../../src/review/index.ts";
import { inspect } from "../../src/review/journal/harness.ts";
import { entries } from "../../src/review/history/load-archive.ts";
import { ledger } from "../../src/review/provider/ledger.ts";
import { ctx as piCtx } from "../../src/review/journal/harness.ts";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { openHistory, storageLayer } from "../../src/storage/index.ts";
import { defaults, ProbeLive } from "../../src/tools/index.ts";
import { scoped } from "../fixture.ts";
import { direct, fixture, options, script } from "./harness.ts";

const billedUsage = {
  input: 120,
  output: 30,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 150,
  cost: { input: 0.001, output: 0.001, cacheRead: 0, cacheWrite: 0, total: 0.002 },
};

function runCheck({
  root,
  stream,
  stallTimeoutMs,
  signal,
}: {
  root: string;
  stream: StreamFn;
  stallTimeoutMs: number;
  signal?: AbortSignal;
}) {
  const env = Layer.mergeAll(
    ProbeLive.pipe(Layer.provide(SandboxLive)),
    storageLayer(root, scanArchive),
    reviewLayer(options).pipe(Layer.provide(reviewProviderLayer({ stream, stallTimeoutMs }))),
    Layer.succeed(Progress, { emit: () => Effect.void }),
  );
  const work = driver({ root, scope: "all", base: null, fresh: false, limits: defaults }).pipe(
    Effect.provide(env),
  );
  return signal ? Effect.runPromiseExit(work, { signal }) : Effect.runPromise(work);
}

function billedStream(inner: StreamFn): StreamFn {
  return (model, context, opts) =>
    lazyStream(
      model,
      async () => {
        async function* wrap() {
          for await (const event of inner(model, context, opts)) {
            if (event.type === "done") {
              yield {
                ...event,
                message: {
                  ...event.message,
                  usage: { ...billedUsage, cost: { ...billedUsage.cost } },
                },
              };
            } else {
              yield event;
            }
          }
        }
        return wrap();
      },
      undefined,
      opts?.signal,
    );
}

function hangingStream({
  model,
  signal,
  midStream,
  responseId,
  onStart,
}: {
  model: Parameters<StreamFunction<Api, SimpleStreamOptions>>[0];
  signal?: AbortSignal | undefined;
  midStream: boolean;
  responseId?: string | undefined;
  onStart?: (() => void) | undefined;
}) {
  const partial: AssistantMessage = {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
    ...(responseId ? { responseId } : {}),
  };
  async function* stalled(): AsyncGenerator<AssistantMessageEvent> {
    onStart?.();
    if (midStream) yield { type: "start", partial };
    await new Promise<void>((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      signal?.addEventListener("abort", () => resolve(), { once: true });
    });
  }
  return lazyStream(model, async () => stalled(), undefined, signal);
}

function findErrorResponseId(all: Effect.Success<ReturnType<typeof entries>>) {
  for (const entry of all) {
    if (!AssistantEntry.is(entry)) continue;
    const msg = entry.model?.[0];
    if (msg?.role === "assistant" && msg.stopReason === "error") return msg.responseId;
  }
  return undefined;
}

async function verifyJournal({
  root,
  run,
  expectedResponseId,
}: {
  root: string;
  run: string;
  expectedResponseId?: string | undefined;
}) {
  await scoped(function* () {
    const store = yield* openHistory(root, scanArchive);
    const archive = yield* store.read(run);
    if (!archive.pi) throw new Error("Missing pi archive");
    yield* inspect(archive.pi, (h) =>
      Effect.gen(function* () {
        const book = yield* Effect.promise(() => h.snapshot(ledger, piCtx));
        const records = Object.values(book?.requests ?? {}).sort((a, b) => a.started - b.started);
        expect(records).toHaveLength(5);
        expect(records[0]?.status).toBe("uncertain");
        expect(records[1]?.retryOf).toBe(records[0]?.id ?? null);
        expect(new Set(records.map((r) => r.id)).size).toBe(5);
        if (expectedResponseId)
          expect(findErrorResponseId(yield* entries(h))).toBe(expectedResponseId);
      }),
    );
  });
}

for (const midStream of [false, true]) {
  test.concurrent(
    midStream
      ? "mid-stream SSE stall aborts cleanly, preserves responseId, and retries without double-charging"
      : "initial response stall aborts cleanly and retries without double-charging",
    async () => {
      using repo = fixture();
      const base = billedStream(script(direct).stream);
      const signals: (AbortSignal | undefined)[] = [];
      let calls = 0;
      const responseId = midStream ? "gen-stalled-mid" : undefined;
      const stream: StreamFn = (model, context, opts) => {
        calls++;
        signals.push(opts?.signal);
        if (calls === 1)
          return hangingStream({ model, signal: opts?.signal, midStream, responseId });
        return base(model, context, opts);
      };
      const report = await runCheck({ root: repo.root, stream, stallTimeoutMs: 40 });
      if ("_tag" in report) throw new Error("Expected CheckReport");
      expect(report.exit).toBe(0);
      expect(signals[0]?.aborted).toBe(true);
      expect(signals[1]?.aborted).toBe(false);
      expect(report.spend.requests).toBe(5);
      expect(report.spend.retries).toBe(1);
      expect(report.spend.actualTokens).toBe(4 * billedUsage.totalTokens);
      expect(report.spend.actualUsd).toBeCloseTo(4 * billedUsage.cost.total, 9);
      await verifyJournal({ root: repo.root, run: report.run, expectedResponseId: responseId });
    },
    15000,
  );
}

test.concurrent("repeated stalls stop cleanly after bounded retries without spinning", async () => {
  using repo = fixture();
  const signals: (AbortSignal | undefined)[] = [];
  const stream: StreamFn = (...[model, , opts]) => {
    signals.push(opts?.signal);
    return hangingStream({ model, signal: opts?.signal, midStream: false });
  };
  const report = await runCheck({ root: repo.root, stream, stallTimeoutMs: 40 });
  if ("_tag" in report) throw new Error("Expected CheckReport");
  expect(report.exit).toBe(2);
  expect(signals).toHaveLength(2);
  expect(signals.every((s) => s?.aborted)).toBe(true);
  expect(report.spend.requests).toBe(2);
  expect(report.spend.retries).toBe(1);
}, 15000);

test("caller AbortSignal cancellation stops immediately without retrying", async () => {
  using repo = fixture();
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const signals: (AbortSignal | undefined)[] = [];
  const stream: StreamFn = (...[model, , opts]) => {
    signals.push(opts?.signal);
    return hangingStream({
      model,
      signal: opts?.signal,
      midStream: false,
      onStart: () => started.resolve(),
    });
  };
  const pending = runCheck({
    root: repo.root,
    stream,
    stallTimeoutMs: 5_000,
    signal: controller.signal,
  });
  await started.promise;
  const begin = Date.now();
  controller.abort();
  await pending;
  const elapsedMs = Date.now() - begin;
  expect(elapsedMs).toBeLessThan(2_000);
  expect(signals).toHaveLength(1);
  expect(signals[0]?.aborted).toBe(true);
  const report = await scoped(function* () {
    const store = yield* openHistory(repo.root, scanArchive);
    return (yield* store.read("R1")).report;
  });
  expect(report.end).toBe("cancelled");
  expect(report.exit).toBe(130);
}, 15000);

test("0-semantic briefing packet directs waiting on probes then finishing", async () => {
  const packet = await Effect.runPromise(
    brief(
      {
        scope: "changed",
        changes: [],
        prior: null,
        rows: [],
        pointers: [],
        open: [],
        probes: ["P1 typescript/tsc"],
      },
      Buffer.byteLength,
    ),
  );
  expect(packet).toContain("Semantic claims (0)");
  expect(packet).toContain("probe({pending:true,wait:true})");
  expect(packet).not.toContain("Claim preview");
});
