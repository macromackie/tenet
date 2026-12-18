import { Effect } from "effect";
import { brief } from "../../src/check/briefing.ts";
import { config, fake, output } from "../tools/probe.ts";

import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { assignment, tools, worker } from "./challenge.ts";
import { check, fixture, options, parsedResults, reply, script } from "./harness.ts";

const extra = "\n## Cancellation {#cancel}\nStop on cancellation.";
function coordinate({ ctx, input }: { ctx: TranscriptContext; input: Record<string, string> }) {
  const [result] = parsedResults(ctx);
  if (!result) return reply(call("delegate", input));
  return reply(call("finish", { accept: result.acceptableDecisions ?? [] }));
}

test("first turn delegates one worker per open claim and confirms before a sibling returns", async () => {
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
  const result = await check(repo.root, provider.stream, options, events);
  const doc = events.at(-1);
  expect(doc?.batches.map((b) => b.parts.length)).toEqual([1, 1, 1]);
  expect(blind.length).toBeGreaterThan(0);
  expect(blind.join("")).not.toMatch(/PRIVATE_REVIEWER_NARRATIVE|V1/u);
  expect(doc?.proposals[0]?.status).toBe("confirmed");
  expect(result.exit).toBe(1);
}, 20000);

test("row selection leaves other contracts for the coordinator", async () => {
  using repo = fixture(extra);
  repo.write(
    ".contracts/other/CONTRACT.md",
    '---\nid: other\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Another {#other}\nCheck mail.',
  );
  const rows: string[] = [];
  let first: string[] = [];
  const events: ChecklistDoc[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) {
      const [mail, other] = parsedResults(ctx);
      if (!mail) return reply(call("delegate", { rows: ["mail"] }));
      if (!other) {
        first = [...rows];
        return reply(call("delegate", { rows: ["other"] }));
      }
      return reply(call("finish", { accept: other.acceptableDecisions }));
    }
    rows.push(assignment(ctx).work[0].row);
    return worker(ctx, false);
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(new Set(first)).toEqual(new Set(["mail"]));
  expect(events.at(-1)?.batches).toHaveLength(3);
  expect(result.exit).toBe(0);
}, 20000);

test("opening counts late rows and pending probes even when claim details overflow", async () => {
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
});

test("the compiler starts alongside semantic work and commits before the worker returns", async () => {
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
      return coordinate({ ctx, input: { selection: "all-open", probes: "start-required" } });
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

test("unknown rows cannot widen a request and the coordinator can retry", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  let refused = false;
  const provider = script((ctx) => {
    if (!tools(ctx).includes("delegate")) return worker(ctx, false);
    const [invalid, valid] = parsedResults(ctx);
    if (!invalid) return reply(call("delegate", { rows: ["mail", "absent"] }));
    refused = invalid.ok === false;
    if (!valid) return reply(call("delegate", { rows: ["mail"] }));
    return reply(call("finish", { accept: valid.acceptableDecisions }));
  });
  const result = await check(repo.root, provider.stream, options, events);
  expect(refused).toBeTrue();
  expect(events.at(-1)?.batches).toHaveLength(1);
  expect(result.exit).toBe(0);
}, 20000);
