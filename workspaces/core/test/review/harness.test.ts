import { Effect } from "effect";
import { status } from "../../src/cli/status.ts";
import { test, expect } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { duplicate, policyVote, writeMail } from "../check/mail-rubric.ts";
import { commit } from "../tools/declared.ts";
import { config } from "../tools/probe.ts";
import { standards } from "../../src/tools/index.ts";
import { assignment, tools } from "./challenge.ts";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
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

function sender(root: string) {
  writeMail(root, true);
  commit(root);
}
test("one denied judge stops subsequent votes for that credential", async () => {
  using repo = fixture();
  sender(repo.root);
  let children = 0;
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return direct(ctx);
    children++;
    return fauxAssistantMessage("", { stopReason: "error", errorMessage: "HTTP 403 private" });
  });
  const result = await check(repo.root, provider.stream, {
    ...options,
    limits: { ...options.limits, maxConcurrency: 1 },
  });
  expect(children).toBe(1);
  const tiers =
    result.maintenance?.results.flatMap((r) => [r.audit?.fast, r.audit?.decision]) ?? [];
  expect(tiers[0]).toMatchObject({
    state: "unavailable",
    reason: "authorization",
    spend: { requests: 1, actualUsd: 0 },
  });
  expect(tiers.length).toBeGreaterThan(1);
  for (const tier of tiers.slice(1))
    expect(tier).toMatchObject({ state: "unattempted", reason: "authorization" });
  expect(result.maintenance?.gaps).toContainEqual(
    expect.stringContaining(`${tiers.length - 1} unattempted rubric tasks · $0.00 actual`),
  );
}, 20000);

test("a missing consumer records a gap without dispatching that question", async () => {
  using repo = fixture();
  writeFileSync(
    join(repo.root, "mail.ts"),
    "export function send(ok:boolean){if(ok)return 1;return 0}",
  );
  const questions: string[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return direct(ctx);
    questions.push(assignment(ctx).criterion);
    return fauxAssistantMessage(
      JSON.stringify({ kind: "gap", reason: "Missing evidence of delivery" }),
    );
  });
  const result = await check(repo.root, provider.stream);
  expect(questions).toEqual(["policy-relevance", "policy-relevance"]);
  const decision = result.maintenance?.results.find((r) => r.criterion === "decision-owner");
  expect(decision?.audit?.fast).toMatchObject({ state: "gap", reason: "missing-evidence" });
}, 20000);

function auditReason(criterion: string, value: number) {
  if (criterion === "policy-relevance") return policyVote;
  if (criterion === "capability-boundary")
    return {
      reason: "The exported `send` operation accepts the prior delivery state.",
      counterexample: "The client invokes `send(true)` without importing private helpers.",
    };
  if (!value) return duplicate;
  return {
    reason: "Only `send` decides whether to suppress a repeat delivery.",
    counterexample:
      "The fallback in `send(true) || 1` changes the reported count without sending again.",
  };
}

test("whole-tree disputes survive zero-call replay and never change the checklist", async () => {
  using repo = fixture();
  sender(repo.root);
  const settings = { ...options, fast: { ...options.fast, modelId: "quick" } };
  const provider = script((...[ctx, , , model]) => {
    if (tools(ctx).includes("delegate")) return direct(ctx);
    const packet = assignment(ctx);
    const refs = [packet.excerpts[0].ref, packet.excerpts[1].ref];
    const value = packet.criterion === "decision-owner" && model.id !== "quick" ? 0 : 1;
    const explanation = auditReason(packet.criterion, value);
    return fauxAssistantMessage(JSON.stringify({ kind: "judgment", value, refs, ...explanation }));
  });
  const audit = (fresh = false) => check(repo.root, provider.stream, settings, [], fresh);
  const first = await audit();
  expect(first.exit).toBe(0);
  if (!first.maintenance) throw new Error("Missing assessment");
  expect(first.maintenance.score.disputed).toBeGreaterThan(0);
  const calls = provider.state.callCount;
  const pr = await check(repo.root, provider.stream, settings, [], false, "changed");
  expect(pr.maintenance).toBeUndefined();
  const read = () => Effect.runPromise(Effect.scoped(status(repo.root, null, false)));
  expect((await read()).report.rubric).toMatchObject({
    run: first.run,
    score: first.maintenance.score,
  });
  expect(provider.state.callCount).toBe(calls);
  const replay = await audit();
  expect(replay.maintenance?.trend?.run).toBe(first.run);
  expect(replay.maintenance?.receipt).toEqual(first.maintenance.receipt);
  expect(replay.replayedFrom).toBe(first.run);
  const owner = replay.maintenance?.results.find((r) => r.criterion === "decision-owner");
  expect(owner?.audit?.decision).toMatchObject({
    state: "replayed",
    rationale: duplicate.reason,
    reason: "disagreement",
  });
  expect(provider.state.callCount).toBe(calls);
  const cold = await audit(true);
  expect(provider.state.callCount).toBeGreaterThan(calls);
  expect(cold.maintenance?.score).toEqual(first.maintenance.score);
  expect(cold.exit).toBe(replay.exit);
  writeFileSync(join(repo.root, "client.ts"), "export {}");
  expect((await read()).report.rubric).toBeUndefined();
}, 30000);

test("a deletion needs the frozen standard and original source on each semantic claim", async () => {
  using repo = fixture();
  const path = "mail.test.ts";
  writeFileSync(join(repo.root, "tenet.toml"), config("universal@3"));
  writeFileSync(join(repo.root, "package.json"), JSON.stringify({ main: "mail.ts" }));
  writeFileSync(
    join(repo.root, path),
    'import {test,expect} from "bun:test";import {send} from "./mail";test("delivery",()=>expect(send).toBe(1));',
  );
  commit(repo.root);
  rmSync(join(repo.root, path));
  const policies = new Map<string, { standard: string; deleted: string[]; context: string }>();
  const errors: string[] = [];
  const provider = script((ctx) => {
    const [list, ...reads] = results(ctx).map((t) => JSON.parse(t));
    if (!list) return reply(call("checklist", {}));
    const items: { id: string; row: string }[] = list.items;
    if (!reads.length)
      return reply(
        ...items.flatMap(({ id: claim, row }) => {
          const file = row === "mail" ? { path: "mail.ts", side: "head" } : { path, side: "base" };
          return [
            call("read", { claim, kind: "policy" }),
            call("read", { claim, kind: "file", ...file }),
          ];
        }),
      );
    const rejected = reads[items.length * 2];
    if (rejected) errors.push(...rejected.errors);
    const decide = items.map(({ id, row }, i) => {
      const policy = reads[i * 2];
      policies.set(row, policy);
      const source = reads[i * 2 + 1];
      return pass(id, rejected ? [...policy.refs, ...source.refs] : source.refs);
    });
    return reply(call("finish", { accept: [], decide }));
  });
  const report = await check(repo.root, provider.stream, options, [], false, "changed");
  expect(report.exit, JSON.stringify(report.gaps)).toBe(0);
  expect(report.maintenance).toBeUndefined();
  expect(errors).toContain("Missing policy or argument");
  for (const name of ["durable-tests", "configuration-lifecycle", "behavior-ownership"]) {
    const clause = "universal@3#" + name;
    const rule = standards.flatMap((s) => s.rules).find((r) => r.clause === clause);
    expect(policies.get(clause)).toMatchObject({ standard: rule?.text, deleted: [path] });
  }
  expect(policies.get("universal@3#durable-tests")?.context).toContain("mail.test.ts:1");
}, 20000);
