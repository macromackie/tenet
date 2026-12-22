import { expect, test } from "bun:test";
import { Effect, Fiber } from "effect";
import { createModels, fauxToolCall } from "@earendil-works/pi-ai";
import { createRegistry } from "@earendil-works/pi-durable";
import { Budget } from "../../src/review/provider/budget.ts";
import { scopedHarness } from "../../src/review/journal/harness.ts";
import { estimate } from "../../src/review/provider/estimate.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { assignment, coordinator, tools } from "./challenge.ts";
import { check, fixture, options, parsedResults, pass, reply, script } from "./harness.ts";

test("a worker can cite an exact UTF-16 span after following assignment pointers", async () => {
  using repo = fixture();
  repo.write("mail.ts", "//" + "x".repeat(6500) + "\n/*😀*/export const send=1;\n// end");
  repo.write("caller.ts", 'import {send} from "./mail";\nconsole.log(send)');
  const events: ChecklistDoc[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, items, paths } = assignment(ctx);
    const reads = parsedResults(ctx);
    if (!reads.length)
      return reply(
        ...items.map(({ kind, path }: { kind: string; path: string }) =>
          fauxToolCall("read", { kind, path: paths[path], claim: "C1" }),
        ),
      );
    const file = reads.find((r) => r.location?.path === "mail.ts");
    const refs = reads.flatMap((r) => r.refs);
    const span = {
      ref: file.refs[0],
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
    const { batch } = assignment(ctx);
    const [policy, file, ...responses] = parsedResults(ctx);
    if (!file)
      return reply(
        fauxToolCall("read", { kind: "policy", claim: "C1" }),
        fauxToolCall("read", { kind: "file", claim: "C1", path: "mail.ts" }),
      );
    const refs = [...policy.refs, ...file.refs];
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

test.each([
  [5, 4],
  [96, 81],
])("at %i concurrent calls only %i ordinary workers enter", async (maxConcurrency, width) => {
  const config = { models: createModels(), registry: createRegistry() };
  await Effect.runPromise(
    scopedHarness(null, config, (h) =>
      Effect.gen(function* () {
        const budget = new Budget({ ...options.limits, maxConcurrency }, Date.now() + 5000, h);
        yield* budget.restore();
        const cost = { input: 1, output: 2, cacheRead: 1, cacheWrite: 1 };
        const size = estimate({ messages: [] }, cost, 512);
        const reserve = (verification = false, role = "worker") =>
          budget.reserve(size, {
            role,
            bucket: "workers",
            session: "worker",
            request: fingerprint("request"),
            verification,
          });
        const active = yield* Effect.forEach(Array.from({ length: width }), () => reserve());
        const waiting = yield* reserve().pipe(Effect.forkChild({ startImmediately: true }));
        const protectedSlots = Array.from({ length: maxConcurrency - width });
        const priority = yield* Effect.forEach(protectedSlots.keys(), (i) =>
          i === 1 ? reserve(false, "coordinator") : reserve(true),
        );
        expect(waiting.pollUnsafe()).toBeUndefined();
        yield* Effect.forEach(priority, (ticket) => ticket.settle());
        yield* Effect.forEach(active.slice(0, 1), (ticket) => ticket.settle());
        const resumed = yield* Fiber.join(waiting);
        yield* resumed.settle();
        yield* Effect.forEach(active.slice(1), (ticket) => ticket.settle());
      }),
    ),
  );
});

test("line refs resolve only delivered lines and preserve CRLF and UTF-16 columns", async () => {
  using repo = fixture();
  repo.write("mail.ts", "// outside\n// 😀\r\nexport const send=1\n// outside");
  const events: ChecklistDoc[] = [];
  const errors: string[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch } = assignment(ctx);
    const [policy, file, ...attempts] = parsedResults(ctx);
    const claim = "C1";
    if (!file)
      return reply(
        fauxToolCall("read", { kind: "policy", claim }),
        fauxToolCall("read", { kind: "file", claim, path: "mail.ts", startLine: 2, endLine: 3 }),
      );
    const [ref] = file.refs;
    const invalid = [ref + ":L1", ref + ":L3-L4", { ref, startLine: 3, endLine: 2 }, "E999:L2"];
    const previous = attempts.at(-1);
    if (previous) errors.push(...previous.errors);
    const refs = [...policy.refs, invalid[attempts.length] ?? ref + ":L2-L3"];
    if (attempts.length === invalid.length)
      refs.push({ ref, startLine: 2, endLine: 2 }, ref + ":L3");
    return reply(fauxToolCall("report", { batch, decisions: [pass(claim, refs)], final: true }));
  });
  const run = await check(repo.root, provider.stream, options, events);
  expect(run.exit).toBe(0);
  expect(errors).toHaveLength(4);
  for (const message of errors) expect(message).toMatch(/C1.*E\d+/u);
  const spans = events.at(-1)?.evidence.filter((e) => e.parent);
  expect(spans?.map((e) => e.location)).toMatchObject([
    { line: 2, column: 1, endLine: 3, endColumn: 20 },
    { line: 2, column: 1, endLine: 2, endColumn: 7 },
    { line: 3, column: 1, endLine: 3, endColumn: 20 },
  ]);
});

test("a rejected batch names the unsupported claim and leaves its sibling reportable", async () => {
  using repo = fixture("\n## Retries {#retry}\nNever retry.");
  const errors: string[] = [];
  const provider = script((ctx) => {
    const [policy, file, ...rejected] = parsedResults(ctx);
    if (tools(ctx).includes("delegate")) {
      if (!policy) return reply(fauxToolCall("delegate", { claims: ["C1", "C2"] }));
      return reply(fauxToolCall("finish", { accept: policy.acceptableDecisions }));
    }
    const { batch, work } = assignment(ctx);
    const claim = "C2";
    if (!file)
      return reply(
        fauxToolCall("read", { claim, kind: "policy" }),
        fauxToolCall("read", { claim, kind: "file", path: "mail.ts" }),
      );
    if (rejected.length) errors.push(...rejected.at(-1).errors);
    const refs = [...policy.refs, ...file.refs];
    const second = pass(claim, refs);
    const defect = {
      subject: work[1].subjects[0].id,
      location: file.location,
      anchor: "fabricated",
      code: "duplicate",
      observed: "twice",
      expected: "once",
      consequence: "duplicate",
      guidance: "remove retry",
    };
    const attempts = [
      { ...second, outcome: "proposeFailure", defects: [defect] },
      pass(claim, file.refs),
    ];
    const decisions = [pass("C1", refs), attempts[rejected.length] ?? second];
    return reply(fauxToolCall("report", { batch, decisions, final: true }));
  });
  const result = await check(repo.root, provider.stream);
  expect(result.exit).toBe(0);
  expect(result.diagnostics).toMatchObject({
    reportRejections: 2,
    slowestWorker: { batch: "B1", label: "send", turns: 4 },
  });
  expect(errors).toEqual([
    expect.stringMatching(/C2.*anchor.*quote/u),
    expect.stringMatching(/C2.*policy/u),
  ]);
});
