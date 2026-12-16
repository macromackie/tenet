import { test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import type { ChecklistDoc } from "../../src/check/index.ts";
import {
  check,
  direct,
  fixture,
  options,
  pass,
  reply,
  results,
  script,
  source,
} from "./harness.ts";

test("Pi commits a direct decision, terminates on finish and replays with zero generation", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  const f = script(direct);
  const report = await check(repo.root, f.stream, options, events);
  expect(report.exit).toBe(0);
  expect(report.spend.requests).toBe(4);
  expect(events.at(-1)?.phase).toBe("closed");
  const again = await check(repo.root, f.stream);
  expect(again.replayedFrom).toBe(report.run);
  expect(again.counts.unchanged).toBe(1);
  expect(f.state.callCount).toBe(4);
});

test("long frozen UTF-8 lines page without splitting a character or changing the cited columns", async () => {
  using repo = fixture();
  const text = "//" + "🌒".repeat(3000);
  writeFileSync(join(repo.root, "mail.ts"), text);
  const f = script((ctx) => {
    const [list, policy, first, last] = results(ctx).map((t) => JSON.parse(t));
    if (!first) return direct(ctx);
    const claim = list.items[0].id;
    if (!last)
      return reply(call("read_tool_result", { handle: first.handle, cursor: first.cursor }));
    return reply(
      call("finish", {
        accept: [],
        decide: [pass(claim, [...policy.refs, ...first.refs, ...last.refs])],
      }),
    );
  });
  const events: ChecklistDoc[] = [];
  const r = await check(repo.root, f.stream, options, events);
  expect(r.exit).toBe(0);
  expect(r.diagnostics).toMatchObject({ spills: 1, retrievals: 1 });
  const refs = events.at(-1)?.evidence.filter((e) => e.kind === "file") ?? [];
  expect(refs).toHaveLength(2);
  expect(refs[0]?.location?.endColumn).toBe(refs[1]?.location?.column);
  expect(refs[1]?.location?.endColumn).toBe(text.length + 1);
  expect(refs.map((e) => e.truncated)).toEqual([true, false]);
});

function offered(ctx: TranscriptContext) {
  return ctx.messages.flatMap((m) => (m.role === "system" ? (m.toolsAdded ?? []) : []));
}
test("composed reviewer can cite a nested frozen selection and the coordinator can accept it", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  const seen = new Set<string>();
  const f = script((ctx) => {
    const names = offered(ctx).map((t) => t.name);
    const [first, second] = results(ctx).map((s) => JSON.parse(s));
    if (names.includes("delegate")) {
      if (names.includes("codemode")) seen.add("root");
      if (!first) return reply(call("delegate", { role: "reviewer", claims: ["C1"] }));
      return reply(call("finish", { accept: first.refs, decide: [] }));
    }
    if (names.includes("codemode")) seen.add("reviewer");
    if (names.some((n) => n.startsWith("frozen_"))) seen.add("nested");
    if (!first) return reply(call("read", { kind: "policy", claim: "C1" }));
    if (!second)
      return reply(
        call("codemode", {
          code: `
    const q=await tools.frozen_read({claim:"C1",side:"head",path:"mail.ts"});
    return {key:q.key,id:q.items[0].id,start:0,end:q.items[0].text.length};
   `,
        }),
      );
    return reply(
      call("report", {
        batch: "B1",
        decisions: [pass("C1", [...first.refs, ...second.refs])],
        final: true,
      }),
    );
  });
  const r = await check(repo.root, f.stream, options, events);
  expect([...seen]).toEqual(["reviewer"]);
  expect(r.exit).toBe(0);
  expect(
    events.at(-1)?.deliveries?.some((d) => d.producer === "codemode" && d.refs.length === 1),
  ).toBeTrue();
  expect(r.diagnostics?.phaseCount).toBeGreaterThan(0);
  expect(r.diagnostics?.cacheReadTokens).toBeGreaterThan(0);
  expect(r.diagnostics?.cacheWriteTokens).toBeGreaterThan(0);
  expect(r.diagnostics?.partial).toBeFalse();
}, 15000);

test("verified history tools enter only linked coordinator prompts", async () => {
  using repo = fixture();
  await check(repo.root, script(direct).stream);
  writeFileSync(join(repo.root, "mail.ts"), source + "\n// edited");
  for (const fresh of [false, true]) {
    const history = new Set<string>();
    const f = script((ctx) => {
      for (const t of offered(ctx)) if (t.name.startsWith("history_")) history.add(t.name);
      return direct(ctx);
    });
    const r = await check(repo.root, f.stream, options, [], fresh);
    expect(r.exit).toBe(0);
    expect([...history].sort()).toEqual(
      fresh ? [] : ["history_list", "history_read", "history_search"],
    );
  }
}, 15000);
