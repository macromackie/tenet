import { Effect } from "effect";
import { usage } from "./io.ts";
import { fingerprint } from "../snapshot/index.ts";
import { openRouterEndpoint, type ReviewOptions } from "../review/index.ts";
type Env = Readonly<Record<string, string | undefined>>;
function cap(env: Env, name: string, fallback: number, integer = true) {
  const raw = env[name] ?? String(fallback);
  const value = Number(raw);
  if (
    !raw.trim() ||
    !Number.isFinite(value) ||
    value <= 0 ||
    (integer && !Number.isSafeInteger(value))
  )
    return Effect.fail(
      usage("Expected a positive limit for " + name + " (Tenet requires live LLM review)"),
    );
  return Effect.succeed(value);
}
const terra = "openai/gpt-6.1-terra";
const ember = "meta/muse-ember-1.1";
const effortSuffix = /:(off|minimal|low|medium|high|xhigh|max)$/u;
function choice(raw: string = terra, level = "medium") {
  const route = raw.replace(/^openrouter[/:]/u, "");
  const suffix = effortSuffix.exec(route);
  const modelId = suffix ? route.slice(0, suffix.index) : route;
  if (!/^[\w.-]+\/[\w.-]+(?:[/:][\w.-]+)*$/u.test(modelId) || /(^|[/:])sk-/iu.test(modelId))
    return Effect.fail(usage("Invalid OpenRouter model. Use vendor/model[:effort]."));
  const effort = suffix?.[1] ?? (modelId === terra || modelId === ember ? level : "off");
  return Effect.succeed({ provider: "openrouter" as const, modelId, effort });
}

export const reviewOptions = Effect.fn("tenet.cli.reviewOptions")(function* ({
  command,
  env = process.env,
}: {
  command: "check" | "ask";
  env?: Env;
}) {
  if (!env.OPENROUTER_API_KEY?.trim())
    return yield* usage(
      "OPENROUTER_API_KEY is required to run tenet " +
        command +
        ". Set OPENROUTER_API_KEY (for example via nexus tokens exec) before running tenet " +
        command +
        ".",
    );
  if (!openRouterEndpoint(env.OPENROUTER_BASE_URL ?? ""))
    return yield* usage(
      "Invalid OPENROUTER_BASE_URL. Use HTTPS or a loopback HTTP URL with a port.",
    );
  const limits = {
    maxTokens: yield* cap(env, "TENET_MAX_TOKENS", 200_000_000),
    maxUsd: yield* cap(env, "TENET_MAX_USD", 25, false),
    maxWallMs: yield* cap(env, "TENET_MAX_WALL_MS", 900_000),
    maxCalls: 8192,
    maxConcurrency: 96,
    maxSpawns: 1024,
  };
  return {
    limits,
    coordinator: yield* choice(env.TENET_COORDINATOR_MODEL),
    worker: yield* choice(env.TENET_WORKER_MODEL ?? ember, "low"),
    pinWorkerEffort: effortSuffix.test(env.TENET_WORKER_MODEL ?? ""),
    trust: fingerprint(["disclosure/2", true, process.getuid?.() ?? null]),
  } satisfies ReviewOptions;
});
