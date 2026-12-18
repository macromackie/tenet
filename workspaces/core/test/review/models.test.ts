import { expect, test } from "bun:test";
import { resolve } from "../../src/review/models.ts";

test("OpenRouter routes and their aliases use only validated base URLs", () => {
  const prior = process.env.OPENROUTER_BASE_URL;
  const modelId = "openai/gpt-6.1-terra";
  const choices = [{ provider: "openrouter", modelId: modelId + ":nitro", effort: "low" }];
  try {
    for (const url of [
      "",
      "http://127.0.0.1:8123/v1",
      "http://localhost:8000/api",
      "https://router.example/api/v1",
    ]) {
      process.env.OPENROUTER_BASE_URL = " " + url + " ";
      const provider = resolve(choices, {});
      const models = provider?.getModels();
      for (const id of [modelId, modelId + ":nitro"])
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
