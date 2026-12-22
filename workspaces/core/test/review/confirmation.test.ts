import { expect, test } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { assignment, tools, worker } from "./challenge.ts";
import { check, fixture, options, parsedResults, reply, script } from "./harness.ts";

function checkpoint(ctx: TranscriptContext) {
  const response = worker(ctx, "source");
  for (const block of response.content)
    if (block.type === "toolCall" && block.name === "report") block.arguments.final = false;
  return response;
}

test("one full delegate starts two blind confirmations before either reporter returns", async () => {
  const clauses = ["retry", "a", "b", "c", "d", "z"];
  using repo = fixture(clauses.map((id) => "\n## Check {#" + id + "}\nCheck " + id).join("\n"));
  repo.write("mail.ts", "export const send=0, retry=0, a=0, b=0, c=0, d=0, z=0");
  const events: ChecklistDoc[] = [];
  const reporters = new Set<string>();
  const verifying = new Set<string>();
  const both = Promise.withResolvers<void>();
  const coordinator: unknown[] = [];
  const provider = script(async (ctx) => {
    const names = tools(ctx);
    const outputs = parsedResults(ctx);
    if (names.includes("delegate")) {
      coordinator.push(...outputs);
      if (!outputs.length)
        return reply(call("delegate", { selection: "pending-semantic", partition: "claim" }));
      return reply(call("finish", { accept: outputs[0].acceptableDecisions }));
    }
    const { work } = assignment(ctx);
    const clause = work[0].clause;
    if (!names.includes("codemode")) {
      verifying.add(clause);
      if (verifying.size === 2) both.resolve();
      await both.promise;
      return worker(ctx, "source");
    }
    if (outputs.some((r) => r.ok)) {
      await both.promise;
      return fauxAssistantMessage("Reported");
    }
    if (reporters.size < 2) reporters.add(clause);
    if (!reporters.has(clause)) {
      await both.promise;
      return worker(ctx, false);
    }
    return checkpoint(ctx);
  });
  const limits = { ...options.limits, maxConcurrency: 8 };
  const report = await check(repo.root, provider.stream, { ...options, limits }, events);
  expect(report.exit).toBe(1);
  expect(coordinator).toMatchObject([
    { readyToFinish: true, openProposals: [], confirmed: ["V1", "V2"] },
  ]);
  expect(events.at(-1)?.proposals.map((p) => p.status)).toEqual(["confirmed", "confirmed"]);
}, 20000);
