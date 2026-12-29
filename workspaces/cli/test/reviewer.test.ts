import { expect, test } from "bun:test";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { freeze } from "../src/git.ts";
import { MODELS, openReviewers } from "../src/reviewer.ts";
import { FILES, Repository } from "./fixture.ts";

test("reopening the same review file counts only this run's calls", async () => {
  using repository = new Repository(FILES);
  using snapshot = freeze(repository.root);
  const faux = fauxProvider({ provider: "openrouter", models: [{ id: MODELS.check.modelId }] });
  const provider = {
    ...faux.provider,
    streamSimple() {
      const stream = createAssistantMessageEventStream();
      const message = fauxAssistantMessage(fauxToolCall("verdict", { findings: [] }), {
        stopReason: "toolUse",
      });
      message.usage = { ...message.usage, cost: { ...message.usage.cost, total: 0.01 } };
      stream.push({ type: "done", reason: "toolUse", message });
      return stream;
    },
  };
  for (const calls of [2, 1]) {
    const reviewers = await openReviewers(`${repository.root}/review.db`, snapshot, { provider });
    try {
      for (let i = 0; i < calls; i++)
        await reviewers.ask({ role: "check", instructions: "Check a file.", question: `File ${i}` });
      expect(await reviewers.cost()).toBe(calls * 0.01);
    } finally {
      await reviewers.close();
    }
  }
});

for (const failures of [[403], [400, 403]]) {
  test(`stop at an access denial and explain it (${failures.join(" then ")})`, async () => {
    using repository = new Repository(FILES);
    using snapshot = freeze(repository.root);
    const faux = fauxProvider({ provider: "openrouter", models: [{ id: MODELS.check.modelId }] });
    let calls = 0;
    faux.setResponses([
      ...failures.map((code) => async () => {
        calls++;
        throw new Error(
          code === 403 ? "403 API key budget limit exceeded (private details)" : "400 request rejected",
        );
      }),
      async () => {
        calls++;
        return fauxAssistantMessage(fauxToolCall("verdict", { findings: [] }), { stopReason: "toolUse" });
      },
    ]);
    const reviewers = await openReviewers(":memory:", snapshot, { provider: faux.provider });
    try {
      const reply = await reviewers.ask({ role: "check", instructions: "Check a file.", question: "a.ts" });
      expect(calls).toBe(failures.length);
      expect("unfinished" in reply && reply.unfinished).toMatch(/HTTP 403.*budget.*reset/i);
      expect(JSON.stringify(reply)).not.toContain("private details");
    } finally {
      await reviewers.close();
    }
  });
}

for (const failure of ["slow", "refused"]) {
  test(`only a refusal drops the final verdict requirement (${failure} request)`, async () => {
    using repository = new Repository(FILES);
    using snapshot = freeze(repository.root);
    const faux = fauxProvider({ provider: "openrouter", models: [{ id: MODELS.check.modelId }] });
    const payloads: unknown[] = [];
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("read", { path: "src/a.ts" }), { stopReason: "toolUse" }),
      async (_, options, __, model) => {
        payloads.push(await options?.onPayload?.({}, model));
        if (failure === "refused") throw new Error("400: host refuses tool_choice");
        return new Promise<never>((_, reject) =>
          options?.signal?.addEventListener("abort", () => reject(new Error("stopped"))),
        );
      },
      async (_, options, __, model) => {
        payloads.push(await options?.onPayload?.({}, model));
        return fauxAssistantMessage(fauxToolCall("verdict", { findings: [] }), { stopReason: "toolUse" });
      },
    ]);
    const reviewers = await openReviewers(":memory:", snapshot, { provider: faux.provider });
    try {
      const reply = await reviewers.ask({ role: "check", instructions: "Check a file.", question: "a.ts" });
      expect(reply).toEqual({ answer: { findings: [] } });
      const forced = { tool_choice: { type: "function", function: { name: "verdict" } } };
      expect(payloads[0]).toMatchObject(forced);
      if (failure === "slow") expect(payloads[1]).toMatchObject(forced);
      else expect(payloads[1]).not.toHaveProperty("tool_choice");
    } finally {
      await reviewers.close();
    }
  }, 10_000);
}
