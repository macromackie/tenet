import { test, expect } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall,
  lazyStream,
  type AssistantMessageEvent,
} from "@earendil-works/pi-ai";
import { check, fixture, reply, script } from "./harness.ts";
import type { StreamFn } from "../../src/review/index.ts";

async function* large(source: AsyncIterable<AssistantMessageEvent>, cut: boolean) {
  for await (const event of source) {
    if (cut && event.type === "done") {
      const m = event.message;
      m.content.unshift({ type: "text", text: "x".repeat(33000) });
      m.usage.cacheRead = 49000;
      m.usage.totalTokens = 49000 + m.usage.output + m.usage.cacheWrite;
    }
    yield event;
  }
}

test("two legal cuts retain primary work without paid summaries or a second reminder", async () => {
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

test("an oversized prefix without a legal cut stops before dispatch", async () => {
  using repo = fixture();
  const f = script(() => reply(fauxToolCall("checklist", {})));
  const r = await check(repo.root, (model, context, options) =>
    lazyStream(model, async () => largeWithoutCut(f.stream(model, context, options))),
  );
  expect(r.spend.requests).toBe(1);
  expect(r.end).toBe("budget");
});
async function* largeWithoutCut(source: AsyncIterable<AssistantMessageEvent>) {
  for await (const event of source) {
    if (event.type === "done") event.message.usage.totalTokens = 50000;
    yield event;
  }
}
