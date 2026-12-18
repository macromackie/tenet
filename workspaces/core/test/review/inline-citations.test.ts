import { expect, test } from "bun:test";
import { Effect, Fiber } from "effect";
import { createModels, fauxToolCall } from "@earendil-works/pi-ai";
import { createRegistry } from "@earendil-works/pi-durable";
import { Budget } from "../../src/review/budget.ts";
import { scopedHarness } from "../../src/review/harness.ts";
import { estimate } from "../../src/review/estimate.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { assignment, coordinator, tools } from "./challenge.ts";
import { check, fixture, options, parsedResults, pass, reply, script } from "./harness.ts";

test("a worker can cite an exact UTF-16 span from its first assignment", async () => {
  using repo = fixture();
  repo.write("mail.ts", "//" + "x".repeat(6500) + "\n/*😀*/export const send=1;\n// end");
  repo.write("caller.ts", 'import {send} from "./mail";\nconsole.log(send)');
  const events: ChecklistDoc[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, items, refs } = assignment(ctx);
    const file = items.find(
      (item: { location: { path: string } }) => item.location.path === "mail.ts",
    );
    const span = {
      ref: file.ref,
      quote: "send=1;\n// end",
      startLine: 1,
      startColumn: 1,
      endLine: 2,
      endColumn: 4,
    };
    const decision = { ...pass("C1", refs), refs: [...refs, span] };
    return reply(fauxToolCall("report", { batch, final: true, decisions: [decision] }));
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(result.exit).toBe(0);
  const doc = events.at(-1);
  expect(doc?.evidence.some((e) => e.location?.path === "caller.ts")).toBeTrue();
  expect(doc?.evidence.find((e) => e.parent)?.location).toEqual({
    path: "mail.ts",
    line: 2,
    column: 20,
    endLine: 3,
    endColumn: 7,
  });
}, 20000);

test("path citations reject fabricated, ambiguous and undelivered evidence before accepting a unique line", async () => {
  using repo = fixture();
  repo.write("mail.ts", "// send\nexport const send=1");
  repo.write("private.ts", "export const secretValue=3");
  const events: ChecklistDoc[] = [];
  const rejected: boolean[] = [];
  const attempts = [
    { path: "mail.ts", quote: "send" },
    { path: "mail.ts", quote: "fabricated" },
    { path: "private.ts", quote: "secretValue" },
    { path: "mail.ts", quote: "send", startLine: 2 },
  ];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, refs } = assignment(ctx);
    const responses = parsedResults(ctx);
    const previous = responses.at(-1);
    if (previous) rejected.push(previous.ok === false);
    const span = { side: "head", ...attempts[responses.length] };
    const decision = { ...pass("C1", refs), refs: [...refs, span] };
    return reply(fauxToolCall("report", { batch, final: true, decisions: [decision] }));
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(result.exit).toBe(0);
  expect(rejected).toEqual([true, true, true]);
  expect(
    events
      .at(-1)
      ?.evidence.filter((e) => e.parent)
      .map((e) => e.location),
  ).toEqual([{ path: "mail.ts", line: 2, column: 14, endLine: 2, endColumn: 18 }]);
}, 20000);

test("ordinary workers queue while confirmation takes the reserved slot", async () => {
  const config = { models: createModels(), registry: createRegistry() };
  await Effect.runPromise(
    scopedHarness(null, config, (h) =>
      Effect.gen(function* () {
        const budget = new Budget({ ...options.limits, maxConcurrency: 5 }, Date.now() + 5000, h);
        yield* budget.restore();
        const cost = { input: 1, output: 2, cacheRead: 1, cacheWrite: 1 };
        const size = estimate({ messages: [] }, cost, 512);
        const reserve = (verification = false) =>
          budget.reserve(size, {
            role: "worker",
            bucket: "workers",
            session: "worker",
            request: fingerprint("request"),
            verification,
          });
        const active = yield* Effect.forEach([1, 2, 3, 4], () => reserve());
        const waiting = yield* reserve().pipe(Effect.forkChild({ startImmediately: true }));
        const confirmation = yield* reserve(true);
        expect(waiting.pollUnsafe()).toBeUndefined();
        yield* confirmation.settle();
        yield* Effect.forEach(active.slice(0, 1), (ticket) => ticket.settle());
        const resumed = yield* Fiber.join(waiting);
        yield* resumed.settle();
        yield* Effect.forEach(active.slice(1), (ticket) => ticket.settle());
      }),
    ),
  );
});
