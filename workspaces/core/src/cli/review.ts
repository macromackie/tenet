import { Effect } from "effect";
import { usage } from "./io.ts";
import { fingerprint } from "../snapshot/index.ts";
import type { ReviewOptions } from "../review/index.ts";
type Env = Readonly<Record<string, string | undefined>>;
function cap(env: Env, name: string, fallback: number, integer = true) {
  const raw = env[name] ?? String(fallback);
  const value = Number(raw);
  if (
    !raw.trim() ||
    !Number.isFinite(value) ||
    value < 0 ||
    (integer && !Number.isSafeInteger(value))
  )
    return Effect.fail(usage("Expected a nonnegative limit for " + name));
  return Effect.succeed(value);
}
function defaults(env: Env) {
  if (env.OPENROUTER_API_KEY?.trim())
    return { provider: "openrouter", model: "openai/gpt-6.1-terra", authorized: true };
  if (env.ANTHROPIC_API_KEY?.trim())
    return { provider: "anthropic", model: "claude-sonnet-4-6", authorized: true };
  return {
    provider: "openai",
    model: "gpt-6.1-terra",
    authorized: Boolean(env.OPENAI_API_KEY?.trim()),
  };
}
function parseModel(raw: string, defaultProvider: string) {
  const match = /^(openrouter|anthropic|openai)[/:](.*)$/u.exec(raw);
  const provider = match?.[1] ?? defaultProvider;
  const id = match?.[2] ?? raw;
  const suffix = /:(off|low|medium|high|xhigh|max)$/u.exec(id);
  return { provider, modelId: suffix ? id.slice(0, suffix.index) : id, override: suffix?.[1] };
}
function choice(
  raw: string | undefined,
  defaultProvider: string,
  fallback: string,
  level = "medium",
) {
  if (raw === undefined)
    return Effect.succeed({ provider: defaultProvider, modelId: fallback, effort: level });
  const { provider, modelId, override } = parseModel(raw, defaultProvider);
  if (!/^[\w.-]+(?:[/:][\w.-]+)*$/u.test(modelId) || /(^|[/:])sk-/iu.test(modelId))
    return Effect.fail(usage("Invalid review model. Use provider/model[:effort]."));
  const effort = override ?? (modelId === fallback && provider === defaultProvider ? level : "off");
  return Effect.succeed({ provider, modelId, effort });
}
export const reviewOptions = Effect.fn("tenet.cli.reviewOptions")(function* (
  env: Env = process.env,
) {
  const limits = {
    maxTokens: yield* cap(env, "TENET_MAX_TOKENS", 5_000_000),
    maxUsd: yield* cap(env, "TENET_MAX_USD", 5, false),
    maxWallMs: yield* cap(env, "TENET_MAX_WALL_MS", 180_000),
    maxCalls: 256,
    maxConcurrency: 8,
    maxSpawns: 64,
  };
  const { authorized, provider, model } = defaults(env);
  const fast = provider === "anthropic" ? "claude-haiku-4-5" : model;
  return {
    limits,
    authorized,
    coordinator: yield* choice(env.TENET_COORDINATOR_MODEL, provider, model),
    fast: yield* choice(env.TENET_REVIEW_MODEL, provider, fast, "low"),
    standard: yield* choice(env.TENET_REVIEW_MODEL, provider, model),
    challenger: yield* choice(env.TENET_CHALLENGE_MODEL, provider, model),
    trust: fingerprint(["disclosure/2", authorized, process.getuid?.() ?? null]),
  } satisfies ReviewOptions;
});
