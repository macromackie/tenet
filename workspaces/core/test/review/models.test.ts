import { estimate } from "../../src/review/provider/estimate.ts";
import { expect, test } from "bun:test";
import { resolve } from "../../src/review/provider/model-catalog.ts";

test("OpenRouter routes and their aliases use only validated base URLs", () => {
  const prior = process.env.OPENROUTER_BASE_URL;
  const modelId = "openai/gpt-6.1-terra";
  const workerId = "meta/muse-ember-1.1";
  const choices = [
    { provider: "openrouter", modelId: modelId + ":nitro", effort: "low" },
    { provider: "openrouter", modelId: workerId, effort: "low" },
  ];
  try {
    for (const url of [
      "",
      "http://127.0.0.1:8123/v1",
      "http://localhost:8000/api",
      "https://router.example/api/v1",
    ]) {
      process.env.OPENROUTER_BASE_URL = " " + url + " ";
      const models = resolve(choices, {})?.getModels();
      for (const id of [modelId, modelId + ":nitro", workerId])
        expect(models?.find((m) => m.id === id)?.baseUrl).toBe(
          url || "https://openrouter.ai/api/v1",
        );
    }
    for (const url of [
      "http://localhost",
      "ftp://host",
      "http://127.0.0.1:8080@other",
      "http://other:88",
      "https://key@host",
      "http://localhost:65536",
      "https:///bad",
      "not a URL",
    ]) {
      process.env.OPENROUTER_BASE_URL = url;
      expect(resolve(choices, {})).toBeNull();
    }
  } finally {
    if (prior === undefined) delete process.env.OPENROUTER_BASE_URL;
    else process.env.OPENROUTER_BASE_URL = prior;
  }
});

test("meta/muse-ember-1.1 resolves with OpenRouter pricing and reasoning metadata", () => {
  const workerId = "meta/muse-ember-1.1";
  const model = resolve([{ provider: "openrouter", modelId: workerId, effort: "low" }], {})
    ?.getModels()
    .find((m) => m.id === workerId);
  expect(model?.cost).toMatchObject({ input: 0.07, output: 0.35, cacheRead: 0.002 });
  expect(model?.compat).toMatchObject({ thinkingFormat: "openrouter" });
});

test("upper bounds exclude unreachable tiers but retain possible cache writes and uncertain routes", () => {
  const base = { input: 1, output: 2, cacheRead: 0.5, cacheWrite: 1.25 };
  const tier = { ...base, inputTokensAbove: 1000, cacheWrite: 3, output: 5 };
  const cost = { ...base, tiers: [tier] };
  const content = [{ type: "text" as const, text: "ok" }];
  const result = {
    role: "toolResult" as const,
    toolCallId: "t",
    toolName: "read",
    isError: false,
    timestamp: 1,
    content,
  };
  const bucket = "models/openrouter/openai/gpt-6.1-terra";
  const small = estimate({ messages: [result] }, cost, 100, bucket);
  expect(small).toMatchObject({ inputRate: 1.25, outputRate: 2 });
  expect(estimate({ messages: [result] }, cost, 100, "models/unknown").outputRate).toBe(5);
  const boundary = { ...tier, inputTokensAbove: small.conservative };
  expect(
    estimate({ messages: [result] }, { ...cost, tiers: [boundary] }, 100, bucket).outputRate,
  ).toBe(2);
  const larger = { ...result, toolCallId: "tt" };
  expect(
    estimate({ messages: [larger] }, { ...cost, tiers: [boundary] }, 100, bucket).outputRate,
  ).toBe(5);
  const extra = { ...result, details: { history: "x".repeat(2000) }, timestamp: 100000 };
  expect(estimate({ messages: [extra] }, cost, 100).conservative).toBe(small.conservative);
  const tools = [
    {
      name: "read",
      description: "🌐".repeat(250),
      parameters: { type: "object" as const, properties: {} },
    },
  ];
  expect(estimate({ messages: [result], tools }, cost, 100, bucket)).toMatchObject({
    inputRate: 3,
    outputRate: 5,
  });
  const image = { type: "image" as const, data: "AA==", mimeType: "image/png" };
  expect(
    estimate({ messages: [{ ...result, content: [image] }] }, cost, 100, bucket).outputRate,
  ).toBe(5);
});
