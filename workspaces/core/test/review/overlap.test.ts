import { expect, test } from "bun:test";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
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
  script,
  reviewServices,
} from "./harness.ts";
import { tools } from "./challenge.ts";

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
  expect(judges).toBe((result.maintenance?.results.length ?? 0) * 2);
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
    expect(audit?.fast.reason).toBe("cancelled");
    expect(audit?.decision.reason).toBe("cancelled");
  }
}, 20000);

test("a tight call limit protects coordinator completion before advisory calls", async () => {
  using repo = sender();
  const provider = script((ctx) => (tools(ctx).includes("delegate") ? direct(ctx) : gap()));
  const limits = { ...options.limits, maxCalls: 4 };
  const result = await check(repo.root, provider.stream, { ...options, limits });
  expect(result.exit).toBe(0);
  expect(result.spend.requests).toBe(limits.maxCalls);
  expect(result.maintenance?.results.every((r) => r.audit?.fast.reason === "budget")).toBeTrue();
}, 20000);
