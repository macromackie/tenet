import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { hashBytes } from "../../src/snapshot/index.ts";
import { commit } from "../fixture.ts";
import { assignment, tools } from "./challenge.ts";
import { check, fixture, options, parsedResults, results, pass, reply, script } from "./harness.ts";

const file = { kind: "file", claim: "C1", path: "mail.ts" };
const diff = { ...file, kind: "diff" };
const first = "// 😀";
const last = "export const send=2";

function multiRead(delivered: string[]) {
  return script((ctx: TranscriptContext) => {
    const [policy, batchRead] = parsedResults(ctx);
    if (tools(ctx).includes("delegate")) {
      if (!policy) return reply(call("delegate", { selection: "pending-semantic" }));
      return reply(call("finish", { accept: policy.acceptableDecisions }));
    }
    if (!policy)
      return reply(
        call("read", { kind: "policy", claim: "C1" }),
        call("read", { items: [file, diff, { ...file, path: "helper.ts", endLine: 1 }] }),
      );
    delivered.push(...results(ctx));
    const { batch } = assignment(ctx);
    const decision = pass("C1", [...policy.refs, batchRead.items[1].ref]);
    return reply(call("report", { batch, final: true, decisions: [decision] }));
  });
}

test("one worker read binds each safe range and diff to the same committed delivery", async () => {
  using repo = fixture();
  commit(repo.root);
  const secret = "ghp_" + "s".repeat(30);
  const prefix = first + "\n// " + secret + "\n";
  repo.write("mail.ts", prefix + last);
  repo.write("helper.ts", "export const retry=false");
  const events: ChecklistDoc[] = [];
  const delivered: string[] = [];
  const provider = multiRead(delivered);
  const report = await check(repo.root, provider.stream, options, events);
  expect(report.exit).toBe(0);
  expect(delivered.join("")).not.toContain(secret);
  expect(delivered[1]).toContain("Sensitive line withheld at 2");
  const doc = events.at(-1);
  const delivery = doc?.deliveries?.find((d) => d.consultations.length === 3);
  if (!doc || !delivery) throw Error("Missing atomic delivery");
  expect(delivery.refs).toHaveLength(3);
  const observed = doc.evidence.filter((e) => delivery.refs.includes(e.id));
  expect(observed.map((e) => e.id)).toEqual(delivery.refs.slice());
  expect(observed.map((e) => e.consultation)).toEqual([
    delivery.consultations[0],
    delivery.consultations[0],
    delivery.consultations[2],
  ]);
  expect(observed[1]).toMatchObject({
    excerpt: hashBytes(Buffer.from(last)),
    location: { line: 3, path: "mail.ts" },
    range: { startByte: Buffer.byteLength(prefix), end: last.length, total: last.length },
  });
  expect((await check(repo.root, provider.stream)).replayedFrom).toBe(report.run);
});

test("a rejected batch publishes no partial observations", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  repo.write("large.ts", "x".repeat(17000));
  const events: ChecklistDoc[] = [];
  const rejected: unknown[] = [];
  const provider = script((ctx) => {
    const outputs = parsedResults(ctx);
    if (tools(ctx).includes("delegate")) {
      if (!outputs.length) return reply(call("delegate", { claims: ["C1"] }));
      return reply(
        call("finish", {
          decide: [{ claim: "C2", outcome: "inconclusive", reason: "No review" }],
          accept: outputs[0].acceptableDecisions,
        }),
      );
    }
    if (!outputs.length)
      return reply(
        call("read", { items: [file, { ...file, claim: "C2" }] }),
        call("read", { items: [file, { ...file, path: "large.ts" }] }),
      );
    if (outputs.length === 2) {
      rejected.push(...outputs);
      return reply(call("read", { kind: "policy", claim: "C1" }), call("read", file));
    }
    const { batch } = assignment(ctx);
    const refs = outputs.flatMap((r) => r.refs);
    return reply(call("report", { batch, final: true, decisions: [pass("C1", refs)] }));
  });
  const report = await check(repo.root, provider.stream, options, events);
  expect(report.exit).toBe(2);
  expect(rejected).toHaveLength(2);
  expect(rejected[0]).toMatchObject({ errors: ["Outside active assignment"] });
  for (const r of rejected) expect(r).toMatchObject({ ok: false, refs: [] });
  expect(events.at(-1)?.consultations?.filter((q) => q.kind === "file")).toHaveLength(1);
});
