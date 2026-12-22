import { Effect } from "effect";
import { initial } from "../../src/check/checklist/reducer.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { inventory } from "../tools/probe.ts";
import { pendingGroups } from "../../src/review/agents/pending-groups.ts";

import { expect, test } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { commit } from "../fixture.ts";
import { check, fixture, parsedResults, results, pass, reply, options, script } from "./harness.ts";
import { assignment, tools } from "./challenge.ts";

type Claim = {
  id: string;
  scope: string;
  policySide: string;
  codeSide: string;
  overlap?: string;
  governed: string[];
};
type Part = Claim & { claim: string };
type Item = {
  kind: string;
  side: string;
  path: string;
  claims: [string, ...string[]];
  clauses?: { id: string; title: string; startLine: number; endLine: number }[];
};
type Packet = { paths: Record<string, string>; batch: string; work: Part[]; items: Item[] };
function decide(ctx: TranscriptContext) {
  const { paths, work, items, batch }: Packet = assignment(ctx);
  const reads = parsedResults(ctx);
  if (!reads.length)
    return reply(
      ...items.map(({ kind, side, path, claims }) =>
        call("read", { kind, side, path: paths[path] ?? "", claim: claims[0] }),
      ),
    );

  const decisions = work.map(({ claim, scope }) => {
    const refs = items.flatMap((item, i) => (item.claims.includes(claim) ? reads[i].refs : []));
    const result = pass(claim, refs);
    if (scope !== "equivalence") return result;
    return {
      ...result,
      equivalence: { authority: "team", obligations: "Both require a single send." },
    };
  });
  return reply(call("report", { batch, decisions, final: true }));
}
function split(items: Claim[]) {
  const sets = Map.groupBy(items, (i) => i.scope === "equivalence");
  for (const item of items) {
    if (item.scope === "equivalence") expect(item.overlap).toBeUndefined();
    else if (sets.size > 1)
      expect(sets.get(false)?.map((c) => c.id)).toContain(item.overlap?.split(" ")[0] ?? "");
  }
  return reply(
    call("probe", { pending: true, wait: true }),
    ...Array.from(sets.values(), (rows) => call("delegate", { claims: rows.map((i) => i.id) })),
  );
}
function coordinator(ctx: TranscriptContext) {
  const [list, ...rest] = parsedResults(ctx);
  if (!list) return reply(call("checklist", {}));
  if (!rest.length) return split(list.items);
  const latest = rest.filter((r) => r.batch).sort((a, b) => b.version - a.version)[0];
  if (rest.some((r) => r.errors?.length) || !latest) return fauxAssistantMessage("Rejected");
  return reply(call("finish", { accept: latest.acceptableDecisions }));
}
function review(root: string, scope: "changed" | "all") {
  const packets: Packet[] = [];
  let opening = "";
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) {
      opening ||= String(ctx.messages.find((m) => m.role === "user")?.content);
      return coordinator(ctx);
    }
    if (!tools(ctx).includes("report")) return fauxAssistantMessage("{}");
    const packet = assignment(ctx);
    if (!results(ctx).length) packets.push(packet);
    return decide(ctx);
  });
  return check(root, provider.stream, options, [], false, scope).then((result) => ({
    result,
    packets,
    opening,
  }));
}
test.concurrent("a clean audit points to exact comma paths, governed source and direct imports without delivering evidence", async () => {
  using repo = fixture();
  const path = "worker,prep.ts";
  repo.write(
    ".contracts/mail/CONTRACT.md",
    '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["worker,prep.ts"]\n---\n## Delivery {#send}\nOnly send once.',
  );
  repo.write(path, 'export {send} from "./mail";');
  commit(repo.root);
  const { result, packets, opening } = await review(repo.root, "all");
  expect(result.exit).toBe(0);
  expect(opening).toContain('"governed":["worker,prep.ts"]');
  expect(packets).toHaveLength(1);
  expect(packets[0]).toMatchObject({ refs: [] });
  const files = packets[0]?.items.filter((i) => i.kind === "file");
  expect(files?.map((i) => packets[0]?.paths[i.path])).toEqual([path, "mail.ts"]);
  expect(packets[0]?.items[0]?.clauses).toMatchObject([
    { id: "mail#send", title: "Delivery", startLine: 7, endLine: 8 },
  ]);
  expect(JSON.stringify(packets)).not.toMatch(/Only send once|export \{send\}/u);
}, 20000);

const mail = ".contracts/mail/CONTRACT.md";
const header =
  '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Delivery {#send}\n';
test.concurrent("a policy-only edit splits equivalence from four cells sharing two unchanged files", async () => {
  using repo = fixture();
  commit(repo.root);
  repo.write(mail, header + "Send at most once.");
  const { result, packets } = await review(repo.root, "changed");
  expect(result.exit).toBe(0);
  expect(packets).toHaveLength(2);
  const eq = packets.find((p) => p.work[0]?.scope === "equivalence");
  if (!eq) throw Error("Missing equivalence review");
  expect(eq.work).toHaveLength(1);
  for (const side of ["base", "head"] as const) {
    expect(eq.items.filter((i) => i.side === side).map((i) => eq.paths[i.path])).toEqual([mail]);
  }
  const behavior = packets.find((p) => p !== eq);
  if (!behavior) throw Error("Missing behavior review");
  expect(behavior.work).toHaveLength(4);
  expect(behavior.items.filter((i) => i.kind === "file")).toHaveLength(2);
  for (const item of behavior.items) {
    const selected = behavior.work.filter((c) => item.claims.includes(c.claim));
    expect(selected).toHaveLength(2);
    for (const c of selected)
      expect(item.side).toBe(item.kind === "file" ? c.codeSide : c.policySide);
  }
}, 20000);

test.concurrent("pinning the default invalidates an escalated pass and rejects escalation before dispatch", async () => {
  using repo = fixture();
  const requests: string[] = [];
  const rejected: string[] = [];
  const provider = script((ctx, config) => {
    if (tools(ctx).includes("report")) {
      if (!results(ctx).length) requests.push(config?.reasoning ?? "off");
      return decide(ctx);
    }
    if (!tools(ctx).includes("delegate")) return fauxAssistantMessage("{}");
    const [first, retry] = results(ctx);
    const claims = ["C1"];
    if (!first) return reply(call("delegate", { claims, effort: "high" }));
    if (ctx.messages.some((m) => m.role === "toolResult" && m.isError) && !retry) {
      rejected.push(first);
      return reply(call("delegate", { claims }));
    }
    return reply(call("finish", { accept: JSON.parse(retry ?? first).acceptableDecisions }));
  });
  const run = (pinWorkerEffort: boolean) =>
    check(repo.root, provider.stream, {
      ...options,
      worker: { ...options.worker, effort: "low" },
      pinWorkerEffort,
    });
  const escalated = await run(false);
  expect(escalated.exit).toBe(0);
  expect((await run(false)).replayedFrom).toBe(escalated.run);
  const pinned = await run(true);
  expect(pinned.exit).toBe(0);
  expect(pinned.replayedFrom).toBeNull();
  expect(requests).toEqual(["high", "low"]);
  expect(rejected).toContainEqual(expect.stringContaining("effort"));
  expect((await run(true)).replayedFrom).toBe(pinned.run);
}, 20000);

test("a smaller retry can use the only worker slot after an oversized assignment", async () => {
  const claims = Array.from({ length: 88 }, (...[, i]) => "C" + (i + 1));
  using repo = fixture(
    claims
      .slice(1)
      .map((id) => "\n## Rule {#rule" + id.slice(1) + "}\nSend once.")
      .join(""),
  );
  let rejected: unknown;
  const provider = script((ctx) => {
    if (!tools(ctx).includes("delegate")) return decide(ctx);
    const [first, retry] = parsedResults(ctx);
    if (!first) return reply(call("delegate", { claims, probes: "start-required" }));
    if (!retry) {
      rejected = first;
      return reply(call("delegate", { claims, partition: "auto" }));
    }
    return reply(call("finish", { accept: retry.acceptableDecisions }));
  });
  const result = await check(repo.root, provider.stream, {
    ...options,
    limits: { ...options.limits, maxConcurrency: 1 },
  });
  const reason = "Split this oversized assignment";
  expect(rejected).toMatchObject({
    errors: [reason],
    failed: claims.map((claim) => ({ claim, reason, attempts: 1 })),
  });
  expect(result.exit).toBe(0);
}, 20000);

test("auto batches follow shared impacted paths across interleaved claims within a row", async () => {
  using repo = fixture(
    Array.from({ length: 5 }, (...[, i]) => "\n## Rule {#r" + i + "}\nSend once.").join(""),
  );
  const { plan: base } = await Effect.runPromise(Effect.scoped(inventory(repo.root)));
  const paths = base.claims.map((rule, i) => ({
    id: fingerprint(rule.id),
    paths: [i % 2 ? "inbox.ts" : "outbox.ts", "route" + i + ".ts"],
  }));
  const claims = base.claims.map((rule, i) => ({ ...rule, impact: paths[i]?.id ?? rule.impact }));
  const job = { plan: { ...base, sets: base.sets, paths, claims } };
  const doc = initial("R1", base.id, job.plan, { targets: [], consumers: [], digest: base.id });
  expect(pendingGroups({ job, doc, partition: "auto" })).toEqual([
    ["C1", "C3", "C5"],
    ["C2", "C4", "C6"],
  ]);
});

test("one policy call delivers both revisions and all inherited policies for verified replay", async () => {
  using repo = fixture();
  const paths = ["mail", "parent", "root"].map((name) => ".contracts/" + name + "/CONTRACT.md");
  const policy = (name: string, parent?: string) =>
    header.replace("id: mail", "id: " + name) +
    (parent ? "Implements [Delivery](../" + parent + "/CONTRACT.md#send).\n" : "");
  repo.write(".contracts/root/CONTRACT.md", policy("root") + "Send once.");
  repo.write(".contracts/parent/CONTRACT.md", policy("parent", "root") + "No retries.");
  repo.write(mail, policy("mail", "parent") + "Only send once.");
  commit(repo.root);
  repo.write(mail, policy("mail", "parent") + "Send at most once.");
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, work } = assignment(ctx);
    if (work[0].scope !== "equivalence") return decide(ctx);
    const claim = work[0].claim;
    const [page] = parsedResults(ctx);
    if (!page) return reply(call("policy", { claim, all: true }));
    expect(page.complete).toBeTrue();
    expect(page.items.map((i: { ref: string }) => i.ref)).toEqual(page.refs);
    for (const side of ["base", "head"]) {
      const docs = page.items.filter((i: Item) => i.side === side);
      expect(docs.map((i: Item) => i.path).sort()).toEqual(paths.toSorted());
    }
    const equivalence = { authority: "team", obligations: "Both prohibit a second send." };
    const decisions = [{ ...pass(claim, page.refs), equivalence }];
    return reply(call("report", { batch, decisions, final: true }));
  });
  const run = () => check(repo.root, provider.stream, options, [], false, "changed");
  const report = await run();
  expect(report.exit).toBe(0);
  expect((await run()).replayedFrom).toBe(report.run);
}, 20000);

test("rejected citations identify incomplete policies and committed refs across pages", async () => {
  const extra = " ".repeat(8500);
  using repo = fixture(extra);
  commit(repo.root);
  repo.write(mail, header + "Send once." + extra);
  const errors: string[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, work } = assignment(ctx);
    if (work[0].scope !== "equivalence") return decide(ctx);
    const claim = work[0].claim;
    const [base, partial, rejected, unsupported, head] = parsedResults(ctx);
    const read = { kind: "policy", claim };
    if (!base)
      return reply(
        call("read", { ...read, all: true }),
        call("read", { ...read, side: "head", endLine: 2 }),
      );
    if (unsupported && !head) {
      expect(base).toMatchObject({ truncated: true, next: 1 });
      errors.push(rejected.errors[0], unsupported.errors[0]);
      for (const message of errors) {
        expect(message).toContain("head " + mail);
        expect(message).toContain(base.refs[0]);
        expect(message).not.toContain(partial.refs[0]);
      }
      return reply(call("policy", { claim, all: true, cursor: base.next }));
    }
    const refs = head ? [...base.refs, ...head.refs] : rejected ? ["E999"] : partial.refs;
    const equivalence = { authority: "team", obligations: "Both require one send." };
    const decisions = [{ ...pass(claim, refs), equivalence }];
    return reply(call("report", { batch, decisions, final: true }));
  });
  const report = await check(repo.root, provider.stream, options, [], false, "changed");
  expect(errors).toHaveLength(2);
  expect(report.exit).toBe(0);
}, 20000);
