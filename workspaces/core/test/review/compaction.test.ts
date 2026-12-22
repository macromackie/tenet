import { tools } from "./challenge.ts";
import { test, expect } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall,
  lazyStream,
  type AssistantMessageEvent,
} from "@earendil-works/pi-ai";
import { check, fixture, reply, script, parsedResults, pass } from "./harness.ts";
import type { StreamFn } from "../../src/review/index.ts";

async function* large(source: AsyncIterable<AssistantMessageEvent>, cut: boolean) {
  for await (const event of source) {
    if (cut && event.type === "done") {
      const m = event.message;
      m.content.unshift({ type: "text", text: "x".repeat(33000) });
      m.usage.cacheRead = 91000;
      m.usage.totalTokens = 91000 + m.usage.output + m.usage.cacheWrite;
    }
    yield event;
  }
}

test.concurrent("two legal cuts retain primary work without paid summaries or a second reminder", async () => {
  using repo = fixture();
  let turn = 0;
  const contexts: string[] = [];
  const f = script((ctx) => {
    contexts.push(JSON.stringify(ctx));
    if (turn === 1 || turn >= 5) return fauxAssistantMessage("prose");
    return reply(fauxToolCall("checklist", {}));
  });
  const stream: StreamFn = (model, context, options) => {
    turn++;
    return lazyStream(model, async () =>
      large(f.stream(model, context, options), turn === 3 || turn === 4),
    );
  };
  const r = await check(repo.root, stream);
  expect(r.spend.compactions).toBe(2);
  expect(r.diagnostics?.compactions).toBe(2);
  expect(r.spend.requests).toBe(5);
  expect(turn).toBe(5);
  expect(r.claims[0]?.gaps[0]?.code).toBe("abandoned");
  expect(contexts.at(-1)).toContain("deadlineMs");
  expect(contexts.at(-1)?.match(/<summary>/gu)).toHaveLength(1);
}, 20000);

test.concurrent("an oversized prefix without a legal cut stops before dispatch", async () => {
  using repo = fixture();
  const f = script(() => reply(fauxToolCall("checklist", {})));
  const r = await check(repo.root, (model, context, options) =>
    lazyStream(model, async () => largeWithoutCut(f.stream(model, context, options))),
  );
  expect(r.spend.requests).toBe(1);
  expect(r.end).toBe("budget");
  expect(r.diagnostics?.terminalDenial?.dimension).toBe("context");
});
async function* largeWithoutCut(source: AsyncIterable<AssistantMessageEvent>) {
  for await (const event of source) {
    if (event.type === "done") event.message.usage.totalTokens = 92000;
    yield event;
  }
}

test("a worker can checkpoint after twelve turns and finish from its compacted evidence ledger", async () => {
  using repo = fixture("\n## Retries {#retry}\nNever retry.");
  let turns = 0;
  let summary = "";
  let refs: string[] = [];
  const f = script((ctx) => {
    const results = parsedResults(ctx);
    if (tools(ctx).includes("delegate")) {
      if (!results.length) return reply(fauxToolCall("delegate", { claims: ["C1", "C2"] }));
      return reply(fauxToolCall("finish", { accept: results[0].acceptableDecisions }));
    }
    turns++;
    const claim = "C1";
    if (turns === 1)
      return reply(
        fauxToolCall("read", { kind: "policy", claim }),
        fauxToolCall("read", { kind: "file", claim, path: "mail.ts" }),
      );
    if (turns === 2) refs = results.flatMap((r) => r.refs);
    if (turns < 13)
      return reply(fauxToolCall("search", { claim, side: "head", term: "missing" + turns }));
    if (turns === 13)
      return reply(
        fauxToolCall("report", { batch: "B1", decisions: [pass(claim, refs)], final: false }),
      );
    summary = JSON.stringify(ctx.messages).split("<summary>")[1]?.split("</summary>")[0] ?? "";
    return reply(
      fauxToolCall("report", { batch: "B1", decisions: [pass("C2", refs)], final: true }),
    );
  });
  const stream: StreamFn = (model, context, options) =>
    lazyStream(model, async () => large(f.stream(model, context, options), turns === 12));
  const result = await check(repo.root, stream);
  expect(result.exit).toBe(0);
  expect(result.spend.compactions).toBe(1);
  expect(summary).toContain("missing12");
  expect(summary).toContain("mail.ts");
  for (const ref of refs) expect(summary).toContain(ref);
  expect(summary).toContain("D1");
  expect(summary).toContain("C2");
}, 20000);
