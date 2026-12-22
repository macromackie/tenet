import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { test, expect } from "bun:test";
import { check, fixture, options, script, results, parsedResults } from "./harness.ts";
import { coordinator, partial, tools, worker } from "./challenge.ts";
import { type ChecklistDoc } from "../../src/check/index.ts";
const childRoot = process.env.TENET_TEST_CRASH;
if (childRoot)
  test("parked process fixture", async () => {
    const provider = script((ctx, config) => {
      if (process.env.TENET_TEST_REMINDER === "1") {
        if (ctx.messages.filter((m) => m.role === "user").length > 1)
          process.kill(process.pid, "SIGKILL");
        return fauxAssistantMessage("first yield");
      }
      if (tools(ctx).includes("delegate")) return coordinator(ctx);
      if (config?.reasoning !== "high") return fauxAssistantMessage("No report");
      if (results(ctx).length) process.kill(process.pid, "SIGKILL");
      return worker(ctx, false);
    });
    await check(childRoot, provider.stream);
  }, 15000);
async function crash(root: string, reminder = false) {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "test",
      import.meta.path,
      "--test-name-pattern",
      "^parked process fixture$",
    ],
    {
      env: { ...process.env, TENET_TEST_CRASH: root, TENET_TEST_REMINDER: reminder ? "1" : "0" },
      stdout: "ignore",
      stderr: "pipe",
      timeout: 10000,
    },
  );
  const errors = await new Response(child.stderr).text();
  await child.exited;
  expect(child.signalCode, errors).toBe("SIGKILL");
}
test.concurrent("process death during a parked retry preserves root, task, committed observation and conservative spend", async () => {
  using repo = fixture();
  await crash(repo.root);
  const events: ChecklistDoc[] = [];
  const f = script((ctx) =>
    tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, false),
  );
  const r = await check(repo.root, f.stream, options, events);
  expect(r.run).toBe("R1");
  expect(r.exit).toBe(0);
  expect(events[0]?.batches).toHaveLength(2);
  expect(events[0]?.batches[1]?.submission).toBeNumber();
  expect(r.diagnostics?.partial).toBeTrue();
  expect(events.at(-1)?.batches).toHaveLength(2);
  const evidence = events.at(-1)?.evidence;
  expect(evidence?.map((e) => e.kind)).toEqual(["policy", "file"]);
  expect(evidence?.[0]).toEqual(events[0]?.evidence[0]);
  expect(r.spend.uncertainTokens).toBeGreaterThan(0);
  expect(r.spend.requests).toBe(f.state.callCount + 6);
}, 25000);
test.concurrent("an edit after process death requires a different run", async () => {
  using repo = fixture();
  await crash(repo.root);
  repo.write("mail.ts", "export const send=2");
  const f = script((ctx) =>
    tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, false),
  );
  const r = await check(repo.root, f.stream);
  expect(r.run).toBe("R2");
  expect(r.exit).toBe(0);
  expect(r.spend.uncertainTokens).toBe(0);
}, 25000);

test.concurrent("death after the committed root reminder never grants a second continuation", async () => {
  using repo = fixture();
  await crash(repo.root, true);
  const f = script(() => fauxAssistantMessage("second yield"));
  const r = await check(repo.root, f.stream);
  expect(r.run).toBe("R1");
  expect(r.spend.requests).toBe(3);
  expect(f.state.callCount).toBe(1);
  expect(r.claims[0]?.gaps[0]?.code).toBe("abandoned");
  expect(r.spend.uncertainTokens).toBeGreaterThan(0);
}, 25000);

test.concurrent("a truncated worker is reminded to report only its remaining claim", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  let truncated = false;
  let reminder = "";
  const f = script((ctx) => {
    if (tools(ctx).includes("report")) {
      if (!truncated && parsedResults(ctx).some((r) => r.ok)) {
        truncated = true;
        return fauxAssistantMessage("{", { stopReason: "length" });
      }
      if (truncated && !reminder) reminder = JSON.stringify(ctx.messages.at(-1));
    }
    return partial(ctx);
  });
  const result = await check(repo.root, f.stream);
  expect(reminder).toContain("C2");
  expect(reminder).not.toContain("C1");
  expect(reminder).toContain("B1");
  expect(result.exit).toBe(0);
});
