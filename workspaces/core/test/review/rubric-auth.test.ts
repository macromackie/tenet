import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { providerReason } from "../../src/review/provider/guard-stream.ts";
import { tools } from "./challenge.ts";
import { check, direct, fixture, options, script } from "./harness.ts";

function sender() {
  const repo = fixture();
  writeFileSync(
    join(repo.root, "mail.ts"),
    "export function send(ok:boolean){if(ok)return 1;return 0}",
  );
  writeFileSync(join(repo.root, "client.ts"), "import {send} from './mail';send(true)");
  return repo;
}

test("only actual auth status codes signal denial", () => {
  for (const [message, reason] of [
    ["401 Unauthorized", "authentication"],
    ["HTTP/1.1 403", "authorization"],
    ["HTTP 402", "budget"],
    ["Unknown rubric model", "missing-model"],
    ["Unsupported rubric effort", "unsupported-effort"],
    ["HTTP 404 no endpoints", "unavailable-endpoint"],
    ["Network timeout after 401 ms", "network"],
  ] as const)
    expect(providerReason(message)).toBe(reason);
});

for (const [status, reason] of [
  [401, "authentication"],
  [403, "authorization"],
] as const)
  test(
    "a terminal " +
      status +
      " stops admission across models without reporting the reserve as spend",
    async () => {
      using repo = sender();
      const f = script(() =>
        fauxAssistantMessage("", {
          stopReason: "error",
          errorMessage: status + ': {"message":"private-detail"}',
        }),
      );
      const result = await check(repo.root, f.stream, {
        ...options,
        worker: { ...options.worker, modelId: "other" },
      });
      expect(f.state.callCount).toBe(1);
      expect(result.spend).toMatchObject({ requests: 1, actualUsd: 0 });
      expect(result.spend.actualTokens).toBe(result.spend.tokens - result.spend.uncertainTokens);
      expect(result.spend.reservedTokens).toBeGreaterThan(0);
      const row = result.maintenance?.results.find((r) => r.criterion === "decision-owner");
      expect(row?.audit?.judge).toMatchObject({ state: "unattempted", reason });
      expect(JSON.stringify(result)).not.toContain("private-detail");
    },
  );

test("a denied judge stops further OpenRouter requests", async () => {
  using repo = sender();
  let denied = 0;
  const provider = script((...[ctx, , , model]) => {
    if (tools(ctx).includes("delegate")) return direct(ctx);
    if (model.id === "other") {
      denied++;
      return fauxAssistantMessage("", { stopReason: "error", errorMessage: "HTTP 401 rejected" });
    }
    return fauxAssistantMessage(
      JSON.stringify({ kind: "gap", reason: "No caller behavior for delayed delivery" }),
    );
  });
  const result = await check(repo.root, provider.stream, {
    ...options,
    worker: { ...options.worker, modelId: "other" },
    limits: { ...options.limits, maxConcurrency: 1 },
  });
  const rows = result.maintenance?.results ?? [];
  expect(denied).toBe(1);
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.slice(1).every(({ audit }) => audit?.judge.state === "unattempted")).toBeTrue();
  for (const { audit } of rows) {
    expect(audit?.judge.reason).toBe("authentication");
  }
}, 20000);

test("a structured rejection without a status in the message still stops the credential", async () => {
  using repo = sender();
  let attempts = 0;
  const report = await check(repo.root, () => {
    attempts++;
    throw Object.assign(new Error("private payload"), { status: 401 });
  });
  expect(attempts).toBe(1);
  expect(report.spend.actualUsd).toBe(0);
  expect(report.maintenance?.gaps.join(" ")).toContain("authentication");
  expect(JSON.stringify(report)).not.toContain("private payload");
}, 15000);
