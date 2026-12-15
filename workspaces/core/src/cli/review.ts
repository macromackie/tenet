import { Effect } from "effect";
import { usage } from "./io.ts";
import type { ModelChoice, ReviewOptions } from "../review/index.ts";

type Environment = Readonly<Record<string, string | undefined>>;

function providerFor(env: Environment) {
  if (env.OPENROUTER_API_KEY?.trim()) return "openrouter";
  if (env.ANTHROPIC_API_KEY?.trim()) return "anthropic";
  if (env.OPENAI_API_KEY?.trim()) return "openai";
  return undefined;
}

const cap = Effect.fnUntraced(function* (
  env: Environment,
  name: string,
  fallback: number,
  integer = true,
) {
  const value = env[name];
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n)))
    return yield* usage(`${name} must be a finite nonnegative ${integer ? "integer" : "number"}`);
  return n;
});

const modelId = Effect.fnUntraced(function* (
  env: Environment,
  override: string | undefined,
  fallback: string,
) {
  const id = override?.trim();
  if (!id) return fallback;
  const keys = ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"];
  if (keys.some((key) => env[key]?.trim() === id) || /(^|[/:])sk-/iu.test(id))
    return yield* usage("Expected a model ID, received a credential");
  if (!/^[\w.-]+(?:[/:][\w.-]+)*$/u.test(id)) return yield* usage("Invalid review model ID");
  return id;
});

export const reviewOptions = Effect.fnUntraced(function* (env: Environment = process.env) {
  const limits = {
    maxTokens: yield* cap(env, "TENET_MAX_TOKENS", 200_000),
    maxUsd: yield* cap(env, "TENET_MAX_USD", 5, false),
    maxSpawns: 32,
    maxWallMs: yield* cap(env, "TENET_MAX_WALL_MS", 120_000),
    maxConcurrency: 4,
  };
  const provider = providerFor(env);
  if (!provider) return undefined;
  const prefix = provider === "openrouter" ? "openai/" : "";
  const small = provider === "anthropic" ? "claude-haiku-4-5" : prefix + "gpt-5.4-mini";
  const large = provider === "anthropic" ? "claude-sonnet-4-6" : prefix + "gpt-5.4";

  const choice = Effect.fnUntraced(function* (override: string | undefined, fallback: string) {
    return {
      model: { provider, modelId: yield* modelId(env, override, fallback) },
      thinkingLevel: "off",
    } satisfies ModelChoice;
  });

  return {
    coordinator: yield* choice(env.TENET_COORDINATOR_MODEL, small),
    tiers: {
      fast: yield* choice(env.TENET_REVIEW_MODEL, small),
      standard: yield* choice(env.TENET_REVIEW_MODEL, large),
      deep: yield* choice(env.TENET_CHALLENGE_MODEL, large),
    },
    classify:
      provider === "openrouter" && !/^(?:0|false)$/iu.test(env.TENET_CLASSIFY?.trim() ?? ""),
    limits,
  } satisfies ReviewOptions;
});
