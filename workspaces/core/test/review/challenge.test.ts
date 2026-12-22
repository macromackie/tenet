import {
  parsedResults,
  fixture,
  check,
  script,
  options,
  results,
  reply,
  pass,
  source,
} from "./harness.ts";
import { test, expect } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { sameOccurrence } from "../../src/check/checklist/findings.ts";
import { type ChecklistDoc } from "../../src/check/index.ts";
import {
  assignment,
  compiler,
  coordinator,
  parallel,
  partial,
  tools,
  worker,
} from "./challenge.ts";

function independent(ctx: TranscriptContext) {
  const { batch, work } = assignment(ctx);
  const [{ claim, subjects }] = work;
  const [policy, file] = results(ctx)
    .map((s) => JSON.parse(s))
    .filter((r) => r.location);
  if (!file) return worker(ctx, true);
  const anchor = source.slice(0, -2);
  const location = { ...file.location, endColumn: anchor.length + 1 };
  const span = {
    ref: file.refs[0],
    startLine: 1,
    startColumn: 1,
    endLine: 1,
    endColumn: location.endColumn,
    quote: anchor,
  };
  const defect = {
    subject: subjects[0].id,
    location,
    anchor,
    code: "duplicate-send",
    observed: "sends twice",
    expected: "send once",
    consequence: "duplicate",
    guidance: "remove retry",
  };
  const decision = {
    ...pass(claim, []),
    refs: [...policy.refs, span],
    outcome: "proposeFailure",
    defects: [defect],
  };
  return reply(call("report", { batch, decisions: [decision], final: true }));
}

test.concurrent("parallel workers share one compiler target and a fresh worker confirms the same occurrence", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  const { launches, sandbox } = compiler(repo);
  const seen: TranscriptContext[] = [];
  const verifying = (ctx: TranscriptContext) =>
    tools(ctx).includes("report") && !tools(ctx).includes("codemode");
  const f = script((ctx) => {
    seen.push(ctx);
    return verifying(ctx) ? independent(ctx) : parallel(ctx);
  });
  const events: ChecklistDoc[] = [];
  const r = await check(repo.root, f.stream, options, events, false, "all", sandbox);
  expect(launches).toEqual(["--noEmit"]);
  const doc = events.at(-1);
  expect(
    doc?.evidence
      .filter((e) => e.kind === "probe" && e.conversation !== null && e.conversation > 1)
      .map((e) => e.receipt),
  ).toHaveLength(3);
  const receipts = seen
    .filter((ctx) => !tools(ctx).includes("delegate"))
    .flatMap((ctx) => parsedResults(ctx))
    .filter((r) => r.receipt)
    .map((r) => r.receipt);
  expect(new Set(receipts).size).toBe(1);
  expect(receipts.length).toBeGreaterThanOrEqual(3);
  expect(doc?.batches.map((b) => b.status)).toEqual(["done", "done", "done"]);
  expect(doc?.proposals[0]?.status).toBe("confirmed");
  expect(r.findings.some((f) => f.code === "duplicate-send")).toBe(true);
  expect(r.exit).toBe(1);
  const blind = seen.filter(verifying);
  expect(blind.length).toBeGreaterThan(0);
  for (const ctx of blind) {
    expect(tools(ctx)).toEqual(["policy", "read", "search", "probe", "read_tool_result", "report"]);
    expect(JSON.stringify(ctx)).not.toContain("PRIVATE_REVIEWER_NARRATIVE");
    expect(JSON.stringify(ctx)).not.toContain("V1");
  }
  expect(events.some((d) => d.batches.filter((b) => b.status === "assigned").length === 2)).toBe(
    true,
  );
}, 25000);

test.concurrent("a fresh worker can refute a proposal without accepting a pass for the coordinator", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  const summaries: unknown[] = [];
  const f = script((ctx, config) => {
    const names = tools(ctx);
    if (names.includes("report")) {
      if (names.includes("codemode")) return worker(ctx, true);
      if (config?.reasoning !== "high") return fauxAssistantMessage("No report");
      return worker(ctx, false);
    }
    const [original, verification] = parsedResults(ctx);
    if (!original) return reply(call("delegate", { claims: ["C1"] }));
    if (!verification)
      return reply(call("delegate", { proposal: original.openProposals[0], effort: "high" }));
    summaries.push(original, verification);
    return reply(
      call("finish", {
        decide: [
          { claim: "C1", outcome: "inconclusive", reason: "Cannot reconcile conflicting evidence" },
        ],
      }),
    );
  });
  const result = await check(repo.root, f.stream, options, events);
  expect(summaries[0]).toMatchObject({
    openProposals: ["V1"],
    failed: [{ claim: "C1", proposal: "V1", attempts: 1 }],
  });
  expect(summaries[1]).toMatchObject({ refuted: ["V1"], ready: [], acceptableDecisions: [] });
  const doc = events.at(-1);
  expect(doc?.batches.map(({ proposal, effort }) => ({ proposal, effort }))).toEqual([
    { proposal: null, effort: "off" },
    { proposal: "V1", effort: "off" },
    { proposal: "V1", effort: "high" },
  ]);
  expect(doc?.proposals[0]?.status).toBe("refuted");
  expect(result.findings).toBeEmpty();
  expect(result.end).toBe("finished");
  expect(result.exit).toBe(2);
});

test("blind confirmation requires the same cause and an overlapping span or nearby matching anchor", () => {
  const path = "apps/platform/test/mechane-connection.test.ts";
  const location = { path, line: 5, endLine: 8, column: 1, endColumn: 40 };
  const original = {
    location,
    subject: path,
    anchor: "import { connect }",
    code: "reverse-import",
    observed: "imports upstream",
    expected: "one direction",
    consequence: "cycle",
    guidance: "remove import",
  };
  const other = { ...original, anchor: "import" };
  expect(sameOccurrence({ original, candidate: { ...other, code: "layer-cycle" } })).toBeFalse();
  expect(sameOccurrence({ original, candidate: { ...other, subject: "test" } })).toBeFalse();
  function match({
    anchor = original.anchor,
    ...span
  }: Partial<typeof location> & { anchor?: string }) {
    const candidate = { ...original, anchor, location: { ...location, ...span, endColumn: 7 } };
    return sameOccurrence({ original, candidate });
  }
  expect(match({ line: 5, endLine: 5, anchor: "import" })).toBeTrue();
  expect(match({ line: 1, endLine: 3 })).toBeTrue();
  expect(match({ line: 10, endLine: 13 })).toBeTrue();
  expect(match({ line: 10, endLine: 13, anchor: "import" })).toBeFalse();
  expect(match({ line: 1, endLine: 2 })).toBeFalse();
  expect(match({ line: 11, endLine: 15 })).toBeFalse();
  expect(match({ line: 5, endLine: 5, path: "other.ts" })).toBeFalse();
  const unlocated = { ...other, location: null, subject: "Platform Test" };
  expect(sameOccurrence({ original, candidate: unlocated })).toBeFalse();
  expect(sameOccurrence({ original: unlocated, candidate: other })).toBeFalse();
  expect(
    sameOccurrence({
      original: unlocated,
      candidate: { ...unlocated, subject: " platform  TEST " },
    }),
  ).toBeTrue();
  expect(
    sameOccurrence({ original: unlocated, candidate: { ...unlocated, subject: "other" } }),
  ).toBeFalse();
});

test("independent lease release diagnoses can use different freeform codes", () => {
  const original = {
    location: { path: "CONTRACT.md", line: 9, column: 41, endLine: 9, endColumn: 60 },
    subject: "lease",
    anchor: "release on failure",
    code: "LEASE_CLOSE_ERROR_EXCLUSION",
    observed: "Close skips lease release on error",
    expected: "Always release the lease",
    consequence: "Lease remains held",
    guidance: "Release before returning",
  };
  const candidate = {
    ...original,
    code: "LEASE_ERROR_RETURN_RELEASE",
    observed: "Error return bypasses release of the lease",
    consequence: "Next caller cannot acquire the lease",
  };
  expect(sameOccurrence({ original, candidate })).toBeTrue();
});

test.concurrent("one worker submits partial reports without closing a row and only the coordinator accepts them", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  const events: ChecklistDoc[] = [];
  const seen: TranscriptContext[] = [];
  const f = script((ctx) => {
    seen.push(ctx);
    return partial(ctx);
  });
  const r = await check(repo.root, f.stream, options, events);
  expect(r.exit).toBe(0);
  const half = events.find((d) => d.batches[0]?.reports.length === 1);
  expect(half?.batches[0]?.status).toBe("reported");
  expect(half?.rows[0]?.settled).toBeFalse();
  expect(half?.activity.spend.requests).toBeGreaterThan(0);
  expect(events.at(-1)?.batches[0]?.reports).toHaveLength(2);
  const root = seen.filter((c) => tools(c).includes("delegate"));
  const first = root[0];
  if (!first) throw Error("No coordinator");
  expect(tools(first)).toEqual([
    "checklist",
    "policy",
    "read",
    "search",
    "probe",
    "read_tool_result",
    "delegate",
    "update",
    "finish",
  ]);
  for (const ctx of root) expect(ctx.messages[0]).toEqual(first.messages[0]);
});

test.concurrent("compiler proofs survive receiver uncertainty and reopen consulted claims on input changes", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  const { launches, sandbox } = compiler(repo);
  const edit = (n: number) =>
    repo.write("loose.ts", "export function run(client: Client){ client.deliver(" + n + ") }");
  edit(1);
  const provider = script((ctx) =>
    tools(ctx).includes("delegate")
      ? coordinator(ctx)
      : worker(ctx, false, assignment(ctx).work[0].clause === "mail#send"),
  );
  const run = () => check(repo.root, provider.stream, options, [], false, "all", sandbox);
  const first = await run();
  const tsc = (r: typeof first) => r.claims.find((c) => c.row === "typescript@1#tsc");
  const mail = (r: typeof first) => r.claims.find((c) => c.clause === "mail#send");
  expect(tsc(first)?.dependencies).toBeString();
  expect(mail(first)?.dependencies).toBeString();
  repo.write("notes.txt", "unrelated");
  const warm = await run();
  expect(tsc(warm)?.state).toBe("unchanged");
  expect(mail(warm)?.state).toBe("unchanged");
  edit(2);
  const changed = await run();
  expect(launches).toEqual(["--noEmit", "--noEmit"]);
  expect(tsc(changed)?.state).toBe("pass");
  expect(mail(changed)?.state).toBe("pass");
  expect(changed.claims.find((c) => c.clause === "mail#cancel")?.state).toBe("unchanged");
  expect(mail(changed)?.why.some((w) => w.kind === "probe")).toBeTrue();
}, 20000);

test("a waiting confirmation gets the next free slot ahead of queued reviews", async () => {
  using repo = fixture();
  repo.write(
    ".contracts/other/CONTRACT.md",
    '---\nid: other\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Delivery {#send}\nOnly send once.',
  );
  const events: ChecklistDoc[] = [];
  const provider = script((ctx) => {
    if (!tools(ctx).includes("delegate"))
      return worker(ctx, assignment(ctx).work[0].claim === "C1");
    const [summary] = parsedResults(ctx);
    if (!summary)
      return reply(call("delegate", { selection: "pending-semantic", partition: "claim" }));
    return reply(call("finish", { accept: summary.acceptableDecisions }));
  });
  const limits = { ...options.limits, maxConcurrency: 1 };
  const report = await check(repo.root, provider.stream, { ...options, limits }, events);
  expect(events.at(-1)?.batches.map((batch) => batch.proposal)).toEqual([null, "V1", null]);
  expect(report.exit).toBe(1);
});
