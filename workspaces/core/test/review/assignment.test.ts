import { expect, test } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { commit } from "../fixture.ts";
import { check, fixture, parsedResults, pass, reply, options, script } from "./harness.ts";
import { assignment, tools } from "./challenge.ts";

type Claim = {
  id: string;
  scope: string;
  policySide: string;
  codeSide: string;
  overlap?: string;
  governed: string[];
};
type Part = Claim & { claim: string; requiredPolicyRefs?: { base: string[]; head: string[] } };
type Item = {
  kind: string;
  side: string;
  ref: string;
  claims: string[];
  location: { path: string };
};
type Packet = { batch: string; work: Part[]; items: Item[] };
function decide({ work, items, batch }: Packet) {
  const decisions = work.map(({ claim, scope }) => {
    const refs = items.filter((i) => i.claims.includes(claim)).map((i) => i.ref);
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
    packets.push(packet);
    return decide(packet);
  });
  return check(root, provider.stream, options, [], false, scope).then((result) => ({
    result,
    packets,
    opening,
  }));
}
test("a clean audit delivers exact comma paths, governed source and direct imports on the first turn", async () => {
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
  const files = packets[0]?.items.filter((i) => i.kind === "file");
  expect(files?.map((i) => i.location.path)).toEqual([path, "mail.ts"]);
}, 20000);

test("a policy-only edit splits equivalence from four cells sharing two unchanged files", async () => {
  using repo = fixture();
  commit(repo.root);
  repo.write(
    ".contracts/mail/CONTRACT.md",
    '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Delivery {#send}\nSend at most once.',
  );
  const { result, packets } = await review(repo.root, "changed");
  expect(result.exit).toBe(0);
  expect(packets).toHaveLength(2);
  const eq = packets.find((p) => p.work[0]?.scope === "equivalence");
  if (!eq) throw Error("Missing equivalence review");
  expect(eq.work).toHaveLength(1);
  for (const side of ["base", "head"] as const) {
    const refs = eq.items.filter((i) => i.side === side).map((i) => i.ref);
    expect(refs).toHaveLength(1);
    expect(eq.work[0]?.requiredPolicyRefs?.[side]).toEqual(refs);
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

test("pinning the default invalidates an escalated pass and rejects escalation before dispatch", async () => {
  using repo = fixture();
  const requests: string[] = [];
  const rejected: string[] = [];
  const provider = script((ctx, config) => {
    if (tools(ctx).includes("report")) {
      requests.push(config?.reasoning ?? "off");
      return decide(assignment(ctx));
    }
    if (!tools(ctx).includes("delegate")) return fauxAssistantMessage("{}");
    const [first, retry] = parsedResults(ctx);
    const claims = ["C1"];
    if (!first) return reply(call("delegate", { claims, effort: "high" }));
    if (first.errors && !retry) {
      rejected.push(...first.errors);
      return reply(call("delegate", { claims }));
    }
    return reply(call("finish", { accept: (retry ?? first).acceptableDecisions }));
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
  expect(rejected).toContainEqual(expect.stringContaining("pinned"));
  expect((await run(true)).replayedFrom).toBe(pinned.run);
}, 20000);
