import { brief } from "../../src/check/run/briefing.ts";
import { compilerProjects, config, fake, output } from "../tools/probe.ts";

import { expect, test } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { Effect } from "effect";
import { assignment, tools, worker } from "./challenge.ts";
import { check, fixture, options, parsedResults, reply, script } from "./harness.ts";

const extra = "\n## Cancellation {#cancel}\nStop on cancellation.";
function coordinate({ ctx, input }: { ctx: TranscriptContext; input: Record<string, string> }) {
  const [result] = parsedResults(ctx);
  if (!result) return reply(call("delegate", input));
  return reply(call("finish", { accept: result.acceptableDecisions ?? [] }));
}

test.concurrent("the host publishes both ready compiler receipts together while a worker is active", async () => {
  using repo = fixture();
  for (const [path, text] of Object.entries(compilerProjects(2))) repo.write(path, text);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const committed = Promise.withResolvers<void>();
  const launches: string[] = [];
  const sandbox = fake(({ argv, cwd }) => {
    if (argv[0] !== "tsc" || cwd === ".") return Effect.succeed(output());
    return Effect.promise(async () => {
      launches.push(cwd);
      if (launches.length === 2) started.resolve();
      await release.promise;
      return output("a.ts(1,1): error TS2322: Invalid type.\n", 2);
    });
  });
  const events = new (class extends Array<ChecklistDoc> {
    override push(doc: ChecklistDoc) {
      if (doc.findings.some((f) => f.code.includes("2322"))) committed.resolve();
      return super.push(doc);
    }
  })();
  const provider = script(async (ctx) => {
    if (tools(ctx).includes("delegate")) {
      await started.promise;
      return coordinate({ ctx, input: { selection: "pending-semantic" } });
    }
    release.resolve();
    await committed.promise;
    return worker(ctx, false, false);
  });
  const report = await check(repo.root, provider.stream, options, events, false, "all", sandbox);
  const first = events.find((doc) => doc.findings.some((f) => f.code.includes("2322")));
  expect(launches.toSorted()).toEqual(["0", "1"]);
  expect(first?.batches.some((b) => b.status === "assigned")).toBeTrue();
  expect(first?.findings.filter((f) => f.code.includes("2322"))).toHaveLength(2);
  expect(report.exit).toBe(1);
}, 20000);

test.concurrent("first turn delegates one worker per open claim and confirms before a sibling returns", async () => {
  using repo = fixture(extra);
  const events: ChecklistDoc[] = [];
  const both = Promise.withResolvers<void>();
  const verified = Promise.withResolvers<void>();
  const started = new Set<string>();
  const blind: string[] = [];
  const input = {
    selection: "pending-semantic",
    partition: "claim",
    probes: "start-required",
    confirmation: "on-proposal",
  };
  const provider = script(async (ctx) => {
    const names = tools(ctx);
    if (names.includes("delegate")) return coordinate({ ctx, input });
    const { work } = assignment(ctx);
    if (!names.includes("codemode")) {
      blind.push(JSON.stringify(ctx));
      verified.resolve();
    } else {
      started.add(work[0].clause);
      if (started.size === 2) both.resolve();
      await both.promise;
      if (work[0].clause.endsWith("#cancel")) await verified.promise;
    }
    return worker(ctx, true);
  });
  const settings = { ...options, limits: { ...options.limits, maxConcurrency: 2 } };
  const result = await check(repo.root, provider.stream, settings, events);
  const doc = events.at(-1);
  expect(doc?.batches.map((b) => b.parts.length)).toEqual([1, 1, 1]);
  expect(blind.length).toBeGreaterThan(0);
  expect(blind.join("")).not.toMatch(/PRIVATE_REVIEWER_NARRATIVE|V1/u);
  expect(doc?.proposals[0]?.status).toBe("confirmed");
  expect(result.exit).toBe(1);
}, 20000);

test.concurrent("row selection leaves other contracts for the coordinator", async () => {
  using repo = fixture(extra);
  repo.write(
    ".contracts/other/CONTRACT.md",
    '---\nid: other\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Another {#other}\nCheck mail.',
  );
  const rows: string[] = [];
  let first: string[] = [];
  const readiness: boolean[] = [];
  const events: ChecklistDoc[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) {
      const [mail, other] = parsedResults(ctx);
      if (!mail) return reply(call("delegate", { rows: ["mail"] }));
      if (!other) {
        readiness.push(mail.readyToFinish);
        first = [...rows];
        return reply(call("delegate", { rows: ["other"] }));
      }
      readiness.push(other.readyToFinish);
      return reply(call("finish", { accept: other.acceptableDecisions }));
    }
    rows.push(assignment(ctx).work[0].row);
    return worker(ctx, false);
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(readiness).toEqual([false, true]);
  expect(new Set(first)).toEqual(new Set(["mail"]));
  expect(events.at(-1)?.batches).toHaveLength(3);
  expect(result.exit).toBe(0);
}, 20000);

test.concurrent("opening counts late rows and pending probes even when claim details overflow", async () => {
  const open = Array.from({ length: 400 }, (...[, i]) => ({
    row: i < 380 ? "mail" : "retry",
    id: "C" + (i + 1),
  }));
  const packet = await Effect.runPromise(
    brief(
      { changes: [], prior: null, open, rows: [], pointers: [], probes: ["P1", "P2"] },
      Buffer.byteLength,
    ),
  );
  expect(Buffer.byteLength(JSON.stringify(packet))).toBeLessThanOrEqual(4000);
  expect(packet).toContain("mail × 380");
  expect(packet).toContain("retry × 20");
  expect(packet).toContain("Pending probes (2)");
  expect(packet).toContain(
    'delegate({selection:"pending-semantic",partition:"auto",probes:"start-required",confirmation:"on-proposal"})',
  );
  expect(packet).not.toContain("probe({");
});

test("consequential rechecks override direct review even for one claim", async () => {
  const input = { changes: [], prior: null, open: ["C1"], rows: [], pointers: [], probes: ["P1"] };
  const direct = await Effect.runPromise(brief(input, Buffer.byteLength));
  expect(direct).toContain("probe({pending:true,wait:false})");
  expect(direct).not.toContain("delegate(");
  const recheck = await Effect.runPromise(
    brief({ ...input, independent: ["C1"] }, Buffer.byteLength),
  );
  expect(recheck).toContain('delegate({claims:["C1"]');
  expect(recheck).not.toContain("probe({");
});

test.concurrent("the compiler starts alongside semantic work and commits before the worker returns", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("typescript@1"));
  repo.write("tsconfig.json", "{}");
  const running = Promise.withResolvers<void>();
  const committed = Promise.withResolvers<void>();
  const events = new (class extends Array<ChecklistDoc> {
    override push(doc: ChecklistDoc) {
      if (doc.findings.some((f) => f.code.includes("2322"))) committed.resolve();
      return super.push(doc);
    }
  })();
  const sandbox = fake(({ argv }) =>
    argv[0] === "tsc"
      ? Effect.promise(async () => {
          await running.promise;
          return output("mail.ts(1,1): error TS2322: Invalid type.\n", 2);
        })
      : Effect.succeed(output()),
  );
  const provider = script(async (ctx) => {
    if (tools(ctx).includes("delegate"))
      return coordinate({
        ctx,
        input: { selection: "pending-semantic", probes: "start-required" },
      });
    running.resolve();
    await committed.promise;
    return worker(ctx, false, false);
  });
  const result = await check(repo.root, provider.stream, options, events, false, "all", sandbox);
  expect(
    events.some((doc) => doc.findings.length && doc.batches.some((b) => b.status === "assigned")),
  ).toBeTrue();
  expect(result.exit).toBe(1);
}, 20000);

test.concurrent("unknown and ambiguous row selections cannot widen a request and the coordinator can retry", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  let refused = false;
  const provider = script((ctx) => {
    if (!tools(ctx).includes("delegate")) return worker(ctx, false);
    const [invalid, ambiguous, valid] = parsedResults(ctx);
    if (!invalid) return reply(call("delegate", { rows: ["mail", "absent"] }));
    if (!ambiguous)
      return reply(call("delegate", { rows: ["mail"], selection: "pending-semantic" }));
    refused = invalid.ok === false && ambiguous.ok === false;
    if (!valid) return reply(call("delegate", { rows: ["mail"] }));
    return reply(call("finish", { accept: valid.acceptableDecisions }));
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(refused).toBeTrue();
  expect(events.at(-1)?.batches).toHaveLength(1);
  expect(result.exit).toBe(0);
}, 20000);

test.concurrent("a partial failure starts verification before either explicit delegate returns", async () => {
  using repo = fixture(extra);
  const sibling = Promise.withResolvers<void>();
  const verified = Promise.withResolvers<void>();
  const summaries: unknown[] = [];
  const provider = script(async (ctx) => {
    const names = tools(ctx);
    const outputs = parsedResults(ctx);
    if (names.includes("delegate")) {
      if (!outputs.length)
        return reply(...["C1", "C2"].map((claim) => call("delegate", { claims: [claim] })));
      summaries.push(...outputs);
      return reply(
        call("finish", {
          accept: outputs.flatMap((s) => s.ready.map((d: { id: string }) => d.id)),
        }),
      );
    }
    const { work } = assignment(ctx);
    if (!names.includes("codemode")) {
      verified.resolve();
      return worker(ctx, true);
    }
    if (work[0].clause.endsWith("#cancel")) {
      sibling.resolve();
      await verified.promise;
      return worker(ctx, false);
    }
    await sibling.promise;
    if (outputs.some((r) => r.ok)) {
      await verified.promise;
      return fauxAssistantMessage("Checkpoint complete");
    }
    const message = worker(ctx, true);
    for (const block of message.content)
      if (block.type === "toolCall" && block.name === "report") block.arguments.final = false;
    return message;
  });
  const result = await check(repo.root, provider.stream, {
    ...options,
    limits: { ...options.limits, maxConcurrency: 3 },
  });
  expect(result.exit).toBe(1);
  expect(summaries).toContainEqual(expect.objectContaining({ confirmed: ["V1"], unfinished: [] }));
  expect(summaries).toContainEqual(
    expect.objectContaining({ ready: [expect.objectContaining({ outcome: "pass" })] }),
  );
}, 20000);

test.concurrent("two missing reports require manual review or explicit escalation", async () => {
  using repo = fixture();
  const summaries: unknown[] = [];
  const events: ChecklistDoc[] = [];
  const provider = script((ctx, config) => {
    if (!tools(ctx).includes("delegate"))
      return config?.reasoning === "high" ? worker(ctx, false) : fauxAssistantMessage("No report");
    const outputs = parsedResults(ctx);
    if (outputs.length < 3) return reply(call("delegate", { selection: "pending-semantic" }));
    if (outputs.length === 3) return reply(call("delegate", { claims: ["C1"], effort: "high" }));
    summaries.push(...outputs);
    return reply(call("finish", { accept: outputs[3].acceptableDecisions }));
  });
  const result = await check(repo.root, provider.stream, options, events);
  const failure = { claim: "C1", reason: "Worker returned without reporting this claim" };
  expect(summaries[0]).toMatchObject({ failed: [{ ...failure, attempts: 1 }], manual: [] });
  expect(summaries[1]).toMatchObject({ manual: [{ ...failure, attempts: 2 }] });
  expect(summaries[2]).toMatchObject({
    batches: 0,
    complete: false,
    manual: [{ ...failure, attempts: 2 }],
  });
  expect(summaries[3]).toMatchObject({ ready: [{ claim: "C1", outcome: "pass" }], manual: [] });
  expect(events.at(-1)?.batches.map((b) => b.effort)).toEqual(["off", "off", "high"]);
  expect(result.exit).toBe(0);
}, 20000);
