import { parsedResults, check, fixture, options, pass, reply, results, script } from "./harness.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { config } from "../tools/probe.ts";
import { tools } from "./challenge.ts";
import { part, type ChecklistDoc } from "../../src/check/index.ts";

function opening(ctx: TranscriptContext) {
  const body = ctx.messages.find((m) => m.role === "user")?.content;
  return typeof body === "string"
    ? body
    : (body?.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("") ?? "");
}
function clauses(n: number) {
  return Array.from(Array(n - 1).keys(), (i) => "\n## Delivery {#rule" + i + "}\nSend once.").join(
    "",
  );
}
function review(ctx: TranscriptContext) {
  const responses = parsedResults(ctx);
  if (responses.some((r) => r.errors?.length)) return fauxAssistantMessage("Rejected");
  if (tools(ctx).includes("delegate")) {
    const ids = [...new Set(opening(ctx).match(/\bC\d+\b/gu))];
    if (!ids.length) return fauxAssistantMessage("No open claims");
    if (!responses.length)
      return reply(
        ...[ids.slice(0, 4), ids.slice(4)].map((claims) => call("delegate", { claims })),
      );
    return reply(call("finish", { accept: responses.flatMap((r) => r.refs) }));
  }
  const { batch, work } = JSON.parse(opening(ctx));
  const claim = work[0].claim;
  if (!responses.length)
    return reply(
      call("read", { kind: "policy", claim }),
      call("read", { kind: "file", claim, path: "mail.ts" }),
    );
  const refs = responses.flatMap((r) => r.refs);
  const decisions = work.map(({ claim }: { claim: string }) => pass(claim, refs));
  return reply(call("report", { batch, decisions, final: true }));
}
test.concurrent("two parallel batches settle C1–C8 from one pair of reads each", async () => {
  using repo = fixture(clauses(8));
  const events: ChecklistDoc[] = [];
  const provider = script(review);
  const r = await check(repo.root, provider.stream, options, events);
  expect(r.exit).toBe(0);
  expect(r.claims).toHaveLength(8);
  expect(r.claims.every((c) => c.complete && c.state === "pass")).toBeTrue();
  expect(
    events.some((d) => d.batches.filter((b) => b.status === "assigned").length === 2),
  ).toBeTrue();
  const doc = events.at(-1);
  expect(r.spend.requests).toBe(6);
  expect(doc?.deliveries?.filter((d) => d.producer === "assignment")).toEqual([]);
  expect(
    doc?.deliveries?.filter((d) => d.producer === "file" || d.producer === "policy"),
  ).toHaveLength(4);
  expect((await check(repo.root, provider.stream)).replayedFrom).toBe(r.run);
});
test.concurrent("120 open claims fit in one bounded checklist without internal digests", async () => {
  using repo = fixture(clauses(120));
  const policy = join(repo.root, ".contracts/mail/CONTRACT.md");
  writeFileSync(policy, readFileSync(policy, "utf8").replace("mail.ts", "*.ts"));
  for (let i = 0; i < 7; i++)
    writeFileSync(
      join(repo.root, "mail-delivery-implementation-" + i + ".ts"),
      "export const delivery=0",
    );
  let page = "",
    members = "",
    packet = "";
  const f = script((ctx) => {
    packet ||= opening(ctx);
    page ||= results(ctx)[0] ?? "";
    members ||= results(ctx)[1] ?? "";
    if (!page) return reply(call("checklist", {}));
    if (!members) return reply(call("read", { kind: "subjects", claim: "C1", cursor: 5 }));
    return fauxAssistantMessage("done");
  });
  await check(repo.root, f.stream);
  expect(Buffer.byteLength(JSON.stringify(packet))).toBeLessThanOrEqual(4000);
  expect(Buffer.byteLength(page)).toBeLessThanOrEqual(16384);
  expect(page).not.toContain("b3:");
  const { items, next, sets } = JSON.parse(page);
  expect(sets[items[0].governed[0]].paths).toHaveLength(6);
  expect(next).toBeNull();
  expect(items).toHaveLength(120);
  expect(items[119].id).toBe("C120");
  const rest = JSON.parse(members);
  expect(rest.total).toBeGreaterThan(5);
  expect(rest.items).toHaveLength(rest.total - 5);
  expect(rest.refs).toEqual([]);
});

test.concurrent("full IDs and legacy decisions survive new observations but cannot overwrite another attempt", async () => {
  await Promise.all(
    [false, true].map(async (reopen) => {
      using repo = fixture();
      const events: ChecklistDoc[] = [];
      const f = script((ctx) => {
        const c = events.find((d) => d.claims[0]?.state === "running")?.claims[0];
        if (!c) throw Error("Missing live claim");
        const outputs = parsedResults(ctx);
        if (!outputs.length)
          return reply(
            call("read", { kind: "policy", claim: c.id }),
            call("search", { claim: "C1", side: "head", term: "send" }),
          );
        if (reopen && outputs.length === 2) return reply(call("update", { reopen: ["C1"] }));
        if (outputs.some((r) => !r.complete || r.ok === false))
          return fauxAssistantMessage("Rejected");
        const decision = {
          part: part(c),
          refs: outputs.flatMap((r) => r.refs),
          outcome: "pass",
          reason: "A single send",
          counterexample: "No retry path",
        };
        return reply(call("finish", { decide: [decision] }));
      });
      const r = await check(repo.root, f.stream, options, events);
      expect(r.claims[0]?.attempt).toBe(Number(reopen));
      expect(r.exit).toBe(reopen ? 2 : 0);
      expect(r.claims[0]?.decisions).toHaveLength(reopen ? 0 : 1);
    }),
  );
});
function legacyWorker(ctx: TranscriptContext, doc: ChecklistDoc | undefined, batch: string) {
  const assigned = doc?.batches[0]?.parts[0];
  const responses = parsedResults(ctx);
  if (!assigned || !responses.length) return review(ctx);
  const decision = {
    part: assigned,
    refs: responses.flatMap((r) => r.refs),
    outcome: "pass",
    reason: "A single send",
    counterexample: "No retry path",
  };
  return reply(call("report", { batch, decisions: [decision], final: true }));
}
test.concurrent("a legacy worker cannot report another claim or reuse another batch's observations", async () => {
  using repo = fixture(clauses(2));
  const events: ChecklistDoc[] = [];
  const f = script((ctx) => {
    const responses = parsedResults(ctx);
    const doc = events.at(-1);
    if (tools(ctx).includes("delegate")) {
      if (responses.length > 2) return fauxAssistantMessage("Unresolved");
      const c = doc?.claims[responses.length];
      if (c) return reply(call("delegate", { parts: [part(c)], effort: "high" }));
      return reply(call("finish", { accept: responses.flatMap((r) => r.refs) }));
    }
    const { batch } = JSON.parse(opening(ctx));
    if (batch === "B1") return legacyWorker(ctx, doc, batch);
    if (responses.length >= 2) return fauxAssistantMessage("Rejected");
    const claim = responses.length ? "C2" : "C1";
    const refs = doc?.evidence.map((e) => e.id) ?? [];
    return reply(call("report", { batch, decisions: [pass(claim, refs)], final: true }));
  });
  const result = await check(repo.root, f.stream, options, events);
  expect(result.exit).toBe(2);
  expect(result.claims.map((c) => c.state)).toEqual(["pass", "inconclusive"]);
  expect(events.at(-1)?.batches[1]?.reports).toHaveLength(0);
});

test.concurrent("one worker can page 956 members and settle ten claims from a compact assignment", async () => {
  using repo = fixture(clauses(10));
  const policy = join(repo.root, ".contracts/mail/CONTRACT.md");
  writeFileSync(policy, readFileSync(policy, "utf8").replace("mail.ts", "*.ts"));
  for (let i = 0; i < 955; i++)
    writeFileSync(join(repo.root, "delivery-implementation-" + i + ".ts"), "export const n=0");
  let packet = "",
    members = "";
  const f = script((ctx) => {
    if (tools(ctx).includes("delegate")) {
      if (results(ctx).length) return review(ctx);
      const claims = Array.from(Array(10).keys(), (i) => "C" + (i + 1));
      return reply(call("delegate", { claims }));
    }
    packet ||= opening(ctx);
    const [{ claim, read }] = JSON.parse(packet).work;
    if (!results(ctx).length)
      return reply(
        call("read", read),
        call("read", { kind: "policy", claim }),
        call("read", { kind: "file", claim, path: "mail.ts" }),
      );
    members ||= results(ctx)[0] ?? "";
    return review(ctx);
  });
  const run = await check(repo.root, f.stream);
  expect(run.exit).toBe(0);
  expect(run.claims).toHaveLength(10);
  expect(Buffer.byteLength(packet)).toBeLessThan(10000);
  const { work } = JSON.parse(packet);
  expect(work).toHaveLength(10);
  for (const part of work) {
    expect(part.count).toBe(956);
    expect(part.subjects).toHaveLength(3);
    expect(part.read).toEqual({ kind: "subjects", claim: part.claim });
  }
  expect(JSON.parse(members)).toMatchObject({ total: 956, next: 50, complete: false });
}, 25000);

test.concurrent("an expired batch retains its checkpoint and retries only its unfinished claim at pinned effort", async () => {
  using repo = fixture(clauses(2));
  const events: ChecklistDoc[] = [];
  let summary: unknown;
  const provider = script((ctx) => {
    const [first, second] = parsedResults(ctx);
    if (!tools(ctx).includes("delegate")) {
      const { batch, work } = JSON.parse(opening(ctx));
      if (!first || work.length === 1) return review(ctx);
      if (parsedResults(ctx).length > 2)
        return fauxAssistantMessage("Unable to complete the second part");
      const refs = [...first.refs, ...second.refs];
      return reply(call("report", { batch, decisions: [pass("C1", refs)], final: false }));
    }
    if (!first) return reply(call("delegate", { claims: ["C1", "C2"] }));
    summary = first;
    return reply(call("finish", { accept: first.acceptableDecisions }));
  });
  const r = await check(repo.root, provider.stream, { ...options, pinWorkerEffort: true }, events);
  const claims = r.claims.map(({ attempt, state }) => [attempt, state]);
  expect(summary).toMatchObject({
    readyToFinish: true,
    reports: [{ claim: "C1" }, { claim: "C2" }],
  });
  expect(events.at(-1)?.batches).toMatchObject([
    { status: "expired", effort: "off" },
    { status: "done", effort: "off" },
  ]);
  expect({ exit: r.exit, retries: r.diagnostics?.workerRetries, claims }).toEqual({
    exit: 0,
    retries: 1,
    claims: [
      [0, "pass"],
      [1, "pass"],
    ],
  });
}, 20000);

test.concurrent("explicit and pending probe batches deliver distinct verified receipts in target order", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("universal@1"));
  const receipts: string[] = [];
  const settled = Promise.withResolvers<void>();
  const events = new (class extends Array<ChecklistDoc> {
    override push(doc: ChecklistDoc) {
      if (doc.activity.targets.length && doc.settledProbes.length === doc.activity.targets.length)
        settled.resolve();
      return super.push(doc);
    }
  })();
  const provider = script(async (ctx) => {
    const [list, explicit, pending, remaining, rest] = parsedResults(ctx);
    if (!list) {
      await settled.promise;
      return reply(call("checklist", {}));
    }
    if (!explicit) {
      expect(list).toMatchObject({
        pendingProbes: [],
        activity: { pending: 0 },
        probeCount: 0,
        probes: [],
      });
      return reply(call("probe", { targets: list.undeliveredReceipts.slice(0, 2), wait: true }));
    }
    if (!pending) return reply(call("probe", { pending: true, wait: true }));
    if (!remaining) return reply(call("checklist", {}));
    if (!rest) return reply(call("probe", { targets: remaining.undeliveredReceipts, wait: true }));
    expect(pending.items).toEqual([]);
    receipts.push(...[...explicit.items, ...rest.items].map((r) => r.receipt));
    return reply(
      call("finish", {
        decide: [
          { claim: list.items[0].id, outcome: "inconclusive", reason: "Only probes checked" },
        ],
      }),
    );
  });
  await check(repo.root, provider.stream, options, events);
  const doc = events.at(-1);
  expect(receipts.length).toBeGreaterThan(2);
  expect(receipts).toEqual(
    doc?.activity.targets.map((id) =>
      String(doc.settledProbes.find((p) => p.target === id)?.object),
    ) ?? [],
  );
}, 20000);
