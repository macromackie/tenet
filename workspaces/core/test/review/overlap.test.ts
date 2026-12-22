import { expect, test } from "bun:test";
import { fauxAssistantMessage, fauxToolCall as call } from "@earendil-works/pi-ai";
import { scoped } from "../fixture.ts";
import { openHistory } from "../../src/storage/index.ts";
import { scanArchive } from "../../src/review/index.ts";
import { Effect } from "effect";
import { defaults } from "../../src/tools/index.ts";
import { ChecklistDoc, parse, driver, Progress } from "../../src/check/index.ts";
import {
  check,
  direct,
  fixture,
  options,
  parsedResults,
  reply,
  script,
  reviewServices,
} from "./harness.ts";
import { assignment, tools, worker } from "./challenge.ts";

function sender() {
  const repo = fixture();
  repo.write("mail.ts", "export function send(ok:boolean){if(ok)return 1;return 0}");
  repo.write("client.ts", "import {send} from './mail';send(true)");
  return repo;
}
const gap = () =>
  fauxAssistantMessage(
    JSON.stringify({ kind: "gap", reason: "No caller behavior for delayed delivery" }),
  );

test("judges can finish during semantic review, charge once and replay without requests", async () => {
  using repo = sender();
  const started = Promise.withResolvers<void>();
  let judges = 0;
  const provider = script(async (ctx) => {
    if (!tools(ctx).includes("delegate")) {
      judges++;
      started.resolve();
      return gap();
    }
    if (parsedResults(ctx).length === 1) await started.promise;
    return direct(ctx);
  });
  const config = { ...options, limits: { ...options.limits, maxConcurrency: 2 } };
  const result = await check(repo.root, provider.stream, config);
  expect(result.exit).toBe(0);
  expect(judges).toBeGreaterThan(0);
  expect(judges).toBe(result.maintenance?.results.length ?? 0);
  expect(result.spend.requests).toBe(judges + 4);
  const timings = await scoped(function* () {
    const store = yield* openHistory(repo.root, scanArchive);
    const archive = yield* store.read(result.run);
    return (yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document))).timings;
  });
  if (!timings) throw Error("Missing sealed timings");
  expect(timings.requests).toHaveLength(result.spend.requests);
  expect(
    timings.requests.every((r) => r.entry && r.endedMs && r.endedMs >= r.startedMs),
  ).toBeTrue();
  expect(timings.maintenanceMs).toBeGreaterThan(0);
  expect(timings.reviewMs).toBeGreaterThan(0);
  expect(timings.llmMs).toBeGreaterThan(0);
  expect(timings.finalizationMs).toBeGreaterThan(0);
  expect(result.diagnostics?.prePublication?.probes?.elapsedMs).toBe(0);
  const replay = await check(repo.root, provider.stream, config);
  expect(replay.replayedFrom).toBe(result.run);
  expect(replay.spend.requests).toBe(0);
}, 25000);

test("cancelling during overlapping requests seals no speculative ratings", async () => {
  using repo = sender();
  const controller = new AbortController();
  const judging = Promise.withResolvers<void>();
  const coordinating = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const provider = script(async (ctx) => {
    const root = tools(ctx).includes("delegate");
    if (root && !parsedResults(ctx).length) return direct(ctx);
    (root ? coordinating : judging).resolve();
    await release.promise;
    return gap();
  });
  const work = driver({
    root: repo.root,
    scope: "all",
    base: null,
    fresh: false,
    limits: defaults,
  }).pipe(
    Effect.provide(reviewServices(repo.root, provider.stream)),
    Effect.provideService(Progress, { emit: () => Effect.void }),
  );
  const done = Effect.runPromiseExit(work, { signal: controller.signal });
  await Promise.all([judging.promise, coordinating.promise]);
  controller.abort();
  release.resolve();
  await done;
  const report = await scoped(function* () {
    const store = yield* openHistory(repo.root, scanArchive);
    return (yield* store.read("R1")).report;
  });
  expect(report.end).toBe("cancelled");
  expect(report.spend.requests).toBeGreaterThanOrEqual(3);
  expect(report.maintenance?.results.length).toBeGreaterThan(0);
  for (const { audit } of report.maintenance?.results ?? []) {
    expect(audit?.judge.reason).toBe("cancelled");
  }
}, 20000);

test("a tight call limit protects coordinator completion before advisory calls", async () => {
  using repo = sender();
  const provider = script((ctx) => (tools(ctx).includes("delegate") ? direct(ctx) : gap()));
  const limits = { ...options.limits, maxCalls: 4 };
  const result = await check(repo.root, provider.stream, { ...options, limits });
  expect(result.exit).toBe(0);
  expect(result.spend.requests).toBe(limits.maxCalls);
  expect(result.maintenance?.results.every((r) => r.audit?.judge.reason === "budget")).toBeTrue();
}, 20000);

test.concurrent("delegate retries a missing report while a sibling is still working", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  const retried = Promise.withResolvers<void>();
  const events: ChecklistDoc[] = [];
  const summaries: unknown[] = [];
  const provider = script(async (ctx, config) => {
    if (tools(ctx).includes("delegate")) {
      const [summary] = parsedResults(ctx);
      if (!summary) return reply(call("delegate", { selection: "pending-semantic" }));
      summaries.push(summary);
      return reply(call("finish", { accept: summary.acceptableDecisions }));
    }
    const { work } = assignment(ctx);
    if (work[0].claim === "C2") await retried.promise;
    else if (config?.reasoning !== "high") return fauxAssistantMessage("No report");
    else retried.resolve();
    return worker(ctx, false);
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(summaries).toMatchObject([
    {
      readyToFinish: true,
      complete: true,
      errors: [],
      failed: [],
      missing: 0,
      reportCount: 2,
    },
  ]);
  expect(events.at(-1)?.batches.map((b) => b.effort)).toEqual(["off", "off", "high"]);
  expect(result.exit).toBe(0);
}, 20000);

test.concurrent("finish accepts all available decisions with acceptAll and rejects combining with accept", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  let conflict: unknown;
  const provider = script((ctx) => {
    if (!tools(ctx).includes("delegate")) return worker(ctx, false);
    const [summary, rejected] = parsedResults(ctx);
    if (!summary) return reply(call("delegate", { selection: "pending-semantic" }));
    if (!rejected)
      return reply(call("finish", { accept: summary.acceptableDecisions, acceptAll: true }));
    conflict = rejected;
    return reply(call("finish", { acceptAll: true }));
  });
  const result = await check(repo.root, provider.stream, options);
  expect(conflict).toMatchObject({
    ok: false,
    errors: ["Use either accept or acceptAll, not both"],
  });
  expect(result.exit).toBe(0);
  expect(result.claims.map((c) => c.state)).toEqual(["pass", "pass"]);
}, 20000);
