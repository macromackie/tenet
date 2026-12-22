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
