import { pass, parsedResults, check, direct, fixture, options, script, reply } from "./harness.ts";
import { estimate, generationLimit } from "../../src/review/provider/estimate.ts";
import { allowance, headroom } from "../../src/review/provider/charges.ts";
import { emptySpend } from "../../src/check/index.ts";

import { expect, test } from "bun:test";
import { assignment, coordinator, tools, worker } from "./challenge.ts";
import {
  fauxAssistantMessage,
  fauxToolCall,
  lazyStream,
  type AssistantMessageEvent,
  normalizeContext,
} from "@earendil-works/pi-ai";
test.concurrent("zero spend, call ceiling and expired deadlines leave explicit gaps", async () => {
  await Promise.all(
    (
      [
        [{ maxUsd: 0 }, 0, "usd"],
        [{ maxTokens: 0 }, 0, "tokens"],
        [{ maxWallMs: 0 }, 0, "deadline"],
        [{ maxCalls: 1 }, 1, "calls"],
      ] as const
    ).map(async ([limits, calls, dimension]) => {
      using repo = fixture();
      const f = script(direct);
      const r = await check(repo.root, f.stream, {
        ...options,
        limits: { ...options.limits, ...limits },
      });
      expect(r.exit).toBe(2);
      expect(r.gaps.length).toBeGreaterThan(0);
      expect(f.state.callCount).toBe(calls);
      expect(r.spend.requests).toBe(calls);
      expect(r.diagnostics?.terminalDenial?.dimension).toBe(dimension);
    }),
  );
});
test.concurrent("a prose answer earns one reminder and cannot close a claim", async () => {
  using repo = fixture();
  const f = script(() => fauxAssistantMessage("Everything passes"));
  const r = await check(repo.root, f.stream);
  expect(r.exit).toBe(2);
  expect(r.spend.requests).toBe(2);
  expect(r.claims[0]?.gaps[0]?.code).toBe("abandoned");
});
test.concurrent("Pi retries a transient request under the original ledger", async () => {
  using repo = fixture();
  let first = true;
  const f = script((ctx) => {
    if (first) {
      first = false;
      return fauxAssistantMessage("", {
        stopReason: "error",
        errorMessage: "503 service unavailable",
      });
    }
    return direct(ctx);
  });
  const r = await check(repo.root, f.stream);
  expect(r.exit).toBe(0);
  expect(r.spend.requests).toBe(5);
  expect(r.spend.retries).toBe(1);
}, 20000);

test.concurrent("pending reservations wait for sibling settlement and preserve final reconciliation", async () => {
  using repo = fixture(
    Array.from(Array(11).keys(), (i) => "\n## Delivery {#other" + i + "}\nOnly send once.").join(
      "",
    ),
  );
  repo.write("mail.ts", "export const send=1\n//" + "x".repeat(8000));
  const f = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, work } = assignment(ctx);
    const claim = work[0].claim;
    const [policy, source] = parsedResults(ctx);
    if (!source)
      return reply(
        fauxToolCall("read", { kind: "policy", claim }),
        fauxToolCall("read", { kind: "file", claim, path: "mail.ts" }),
      );
    return reply(
      fauxToolCall("report", {
        batch,
        final: true,
        decisions: [pass(claim, [...policy.refs, ...source.refs])],
      }),
    );
  });
  const maxTokens = 240_000;
  const r = await check(repo.root, f.stream, {
    ...options,
    limits: { ...options.limits, maxConcurrency: 8, maxTokens },
  });
  expect(r.counts.pass).toBe(1);
  expect(r.claims.filter((c) => c.complete)).toHaveLength(12);
  expect(r.spend.tokens).toBeLessThanOrEqual(maxTokens);
  expect(r.spend.reservedTokens).toBeGreaterThan(maxTokens);
  expect(r.diagnostics?.peakExposure?.tokens).toBeLessThanOrEqual(maxTokens);
  expect(r.diagnostics?.peakPending?.tokens).toBeGreaterThan(0);
}, 20000);

test.concurrent("unused roles cannot block direct review and generation has room for reasoning", async () => {
  using repo = fixture();
  const f = script(direct);
  const outputs: number[] = [];
  const bad = { ...options.worker, modelId: "no-model", effort: "invalid" };
  const r = await check(
    repo.root,
    (model, ctx, opts) => {
      outputs.push(opts?.maxTokens ?? 0);
      return f.stream(model, ctx, opts);
    },
    { ...options, worker: bad },
  );
  expect(r.exit).toBe(0);
  expect(outputs[0]).toBe(8192);
});
test.concurrent("a turn limit and a failed provider remain distinguishable in the report", async () => {
  using repo = fixture();
  const spin = script(() =>
    fauxAssistantMessage([fauxToolCall("checklist", {})], { stopReason: "toolUse" }),
  );
  const limit = await check(repo.root, spin.stream);
  expect(limit.claims[0]?.gaps[0]?.code).toBe("turn_limit");
  const failed = await check(repo.root, spin.stream, {
    ...options,
    coordinator: { ...options.coordinator, effort: "unsupported" },
  });
  expect(failed.claims[0]?.gaps[0]?.code).toBe("provider");
  expect(failed.exit).toBe(2);
}, 15000);

test.concurrent("a worker reaching its call allowance leaves the coordinator room to inspect and accept a sibling", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  let workerLimit: number | undefined;
  let batches = 0;
  const f = script((ctx, config) => {
    if (tools(ctx).includes("delegate")) {
      const [summary, checklist] = parsedResults(ctx);
      if (!summary) return reply(fauxToolCall("delegate", { selection: "pending-semantic" }));
      batches = summary.batches;
      if (!checklist) return reply(fauxToolCall("checklist", {}));
      const accept = checklist.acceptableDecisions;
      return reply(
        fauxToolCall("finish", {
          accept,
          decide: [{ claim: "C2", outcome: "inconclusive", reason: "Worker ran out of calls" }],
        }),
      );
    }
    workerLimit ??= config?.maxTokens;
    const assignment = ctx.messages.find((m) => m.role === "user");
    if (JSON.stringify(assignment).includes("C2"))
      return reply(fauxToolCall("read", { kind: "policy", claim: "C2" }));
    return worker(ctx, false);
  });
  const r = await check(repo.root, f.stream, {
    ...options,
    limits: { ...options.limits, maxCalls: 14 },
  });
  expect(r.exit).toBe(2);
  expect(batches).toBe(2);
  expect(r.spend.requests).toBe(11);
  expect(workerLimit).toBe(8192);
  expect(r.diagnostics?.terminalDenial).toMatchObject({
    role: "worker",
    dimension: "calls",
    protected: { calls: 5 },
  });
  expect(r.claims.map((c) => c.state)).toEqual(["pass", "inconclusive"]);
  expect(r.claims[1]?.gaps[0]?.reason).toBe("Worker ran out of calls");
});

const cost = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 };
test("811,749 charged tokens still admit an ordinary worker under both ceilings with reserved finalization", () => {
  const usage = { ...emptySpend, tokens: 811749, usd: 0.325 };
  const messages = [{ role: "user" as const, content: "x".repeat(40000), timestamp: 1 }];
  const e = estimate({ messages }, cost, 16384);
  expect(e.input).toBe(13400);
  for (const maxTokens of [1000000, 5000000]) {
    const offer = allowance({ ...options.limits, maxTokens }, usage, e, headroom("worker", e, e));
    expect(offer).toMatchObject({ maxTokens: 16384 });
  }
});

test("measured cache prefix, schema and Unicode tail count once and changed models lose the prefix", () => {
  const a = fauxAssistantMessage("answer", { timestamp: 2 });
  a.usage = { ...a.usage, totalTokens: 0, input: 10, cacheRead: 8000, cacheWrite: 500, output: 20 };
  const tools = [
    {
      name: "read",
      description: "source",
      parameters: { type: "object" as const, properties: {} },
    },
  ];
  const messages = [a, { role: "user" as const, content: "🌐".repeat(100), timestamp: 3 }];
  const tier = { ...cost, inputTokensAbove: 8000, cacheWrite: 3, output: 5 };
  const e = estimate({ messages, tools }, { ...cost, tiers: [tier] }, 100);
  expect(e.measured).toBe(8530);
  expect(e.input).toBe(8530 + Math.ceil(58 * 1.15) + 256);
  expect(e.inputRate).toBe(3);
  expect(e.outputRate).toBe(5);
  const normalized = normalizeContext({ messages, tools });
  const other = estimate(normalized, cost, 100, "models/other/model");
  expect(other.measured).toBe(0);
  expect(other.input).toBe(estimate({ messages, tools }, cost, 100, "models/other/model").input);
});

test.concurrent("the coordinator cannot reset its cumulative turn allowance with a yield", async () => {
  using repo = fixture();
  let turn = 0;
  const f = script(() =>
    ++turn === 12 ? fauxAssistantMessage("continue") : reply(fauxToolCall("checklist", {})),
  );
  const r = await check(repo.root, f.stream);
  expect(r.claims[0]?.gaps[0]?.code).toBe("turn_limit");
  expect(r.spend.requests).toBe(24);
}, 15000);

async function* adjustUsage(source: AsyncIterable<AssistantMessageEvent>, reported: number) {
  for await (const event of source) {
    if (event.type === "done") {
      const usage = event.message.usage;
      Object.assign(usage, {
        input: 0,
        output: 0,
        cacheRead: reported,
        cacheWrite: 0,
        totalTokens: 0,
      });
    }
    yield event;
  }
}
test.concurrent("cache-only overruns stop new calls and absent usage remains reserved", async () => {
  await Promise.all(
    [0, 30000].map(async (reported) => {
      using repo = fixture();
      const f = script(direct);
      const r = await check(
        repo.root,
        (model, context, opts) =>
          lazyStream(model, async () => adjustUsage(f.stream(model, context, opts), reported)),
        {
          ...options,
          limits: { ...options.limits, maxTokens: 24000, maxCalls: 1 + (reported ? 1 : 0) },
        },
      );
      expect(r.spend.requests).toBe(1);
      expect(r.end).toBe("budget");
      if (reported) expect(r.spend.tokens).toBe(reported);
      else expect(r.spend.uncertainTokens).toBeGreaterThan(0);
    }),
  );
});

test("the near-limit byte bound denies a coordinator with only 19,455 tokens left", () => {
  const total = { ...emptySpend, tokens: 19_980_545 };
  const root = {
    ...estimate({ messages: [] }, cost, generationLimit.coordinator),
    input: 14427,
    measured: 9066,
    trailing: 4439,
    conservative: 27042,
  };
  const direct = headroom("coordinator", root, root);
  const limits = { ...options.limits, maxTokens: 20_000_000 };
  expect(allowance(limits, total, root, direct)).toMatchObject({
    dimension: "tokens",
    available: { tokens: 19455 },
    estimatedInput: 27042,
    conservative: true,
  });
  expect(allowance({ ...limits, maxTokens: 200_000_000 }, total, root, direct)).toMatchObject({
    maxTokens: generationLimit.coordinator,
  });
});

test("a large delegation protects inspection, acceptance pages and independent confirmation together", () => {
  const root = { ...estimate({ messages: [] }, cost, generationLimit.coordinator), input: 9066 };
  const challenge = { ...root, output: generationLimit.worker };
  const work = { summaries: 1, decisions: 186 };
  const reserve = headroom("worker", root, challenge, false, work);
  const finish = headroom("worker", root, challenge, true, work);
  expect(finish.calls).toBeGreaterThanOrEqual(4);
  expect(finish.tokens).toBeGreaterThan(24577 + 27042 + 8192);
  expect(reserve.calls - finish.calls).toBe(3);
  expect(reserve.tokens - finish.tokens).toBe(3 * (9066 + challenge.output));
  expect(reserve.usd - finish.usd).toBeCloseTo(
    (3 * (9066 + challenge.output * cost.output)) / 1e6,
    10,
  );
  const caps = { ...options.limits, maxUsd: reserve.usd };
  expect(allowance(caps, emptySpend, challenge, reserve)).toMatchObject({ dimension: "usd" });
  expect(allowance(caps, emptySpend, challenge, finish)).toMatchObject({
    maxTokens: challenge.output,
  });
});
