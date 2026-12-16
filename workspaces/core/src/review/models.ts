import { Effect } from "effect";
import {
  createModels,
  fauxProvider,
  getSupportedThinkingLevels,
  type Provider,
  type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { problem, type Choice } from "../check/index.ts";
import type { ReviewOptions, ReviewProvider } from "./provider.ts";
import { modelError } from "./errors.ts";
import { metered } from "./meter.ts";
import { estimate, generationLimit } from "./estimate.ts";
import type { Budget } from "./budget.ts";
import { Assignments } from "./tracing.ts";
export function thinking(choice: Choice): ModelThinkingLevel {
  switch (choice.effort) {
    case "max":
    case "minimal":
    case "low":
    case "medium":
    case "high":
    case "xhigh":
      return choice.effort;
    default:
      return "off";
  }
}
function resolve(id: string, choices: Choice[], source: ReviewProvider): Provider | undefined {
  if (source.stream) {
    const names = choices.filter((c) => c.provider === id).map((c) => c.modelId);
    const models = Array.from(new Set(names), (id) => ({ id, reasoning: true }));
    return {
      ...fauxProvider({ provider: id, api: "faux", models }).provider,
      streamSimple: source.stream,
    };
  }
  if (id === "openrouter") return routed(choices);
  if (id === "openai") return openaiProvider();
  if (id === "anthropic") return anthropicProvider();
  return;
}
function routed(choices: Choice[]): Provider {
  const router = openrouterProvider();
  const models = router.getModels();
  const routes = new Set(choices.filter((c) => c.provider === router.id).map((c) => c.modelId));
  const extra = [...routes].flatMap((id) => {
    const base = id.replace(/:(batch|nitro)$/u, "");
    const model = models.find((m) => m.id === base);
    return model && base !== id && !models.some((m) => m.id === id) ? [{ ...model, id }] : [];
  });
  return {
    ...router,
    getModels: () => [...models, ...extra],
    getAllModels: () => [...(router.getAllModels?.() ?? models), ...extra],
  };
}
export function catalog(ask = false) {
  return {
    models: createModels(),
    assignments: new Assignments({ role: ask ? "ask" : "coordinator", id: "root" }),
  };
}
export type Catalog = { models: ReturnType<typeof createModels>; assignments: Assignments };
export const prepare = Effect.fn("tenet.review.prepare")(function* (
  { models, assignments }: Catalog,
  options: ReviewOptions,
  source: ReviewProvider,
  budget: Budget,
  ask = false,
) {
  if (!options.authorized) return yield* modelError();
  const choices = ask
    ? [options.coordinator]
    : [options.coordinator, options.fast, options.standard, options.challenger];
  const services = yield* Effect.context<never>();
  for (const id of new Set(choices.map((c) => c.provider))) {
    const provider = yield* Effect.try({
      try: () => resolve(id, choices, source),
      catch: modelError,
    });
    if (!provider) continue;
    const stream = provider.streamSimple.bind(provider);
    models.setProvider({
      ...provider,
      streamSimple: metered(stream, budget, assignments, services),
    });
  }
  yield* activate(models, options.coordinator, ask ? "answer" : "coordinator");
  const { provider, modelId } = options.challenger;
  const challenge = models.getModel(provider, modelId);
  if (!ask && challenge)
    budget.challenge = estimate(
      { messages: [] },
      challenge.cost,
      Math.min(generationLimit, challenge.maxTokens),
    );
});
export const activate = Effect.fnUntraced(function* (
  models: Catalog["models"],
  choice: Choice,
  role: string,
) {
  const model = models.getModel(choice.provider, choice.modelId);
  if (!model) return yield* problem("Unknown " + role + " model", "provider");
  const supported = getSupportedThinkingLevels(model);
  if (thinking(choice) !== choice.effort || !supported.includes(thinking(choice)))
    return yield* problem(
      "Unsupported " + role + " effort. Choose " + supported.join(", "),
      "provider",
    );
  if (
    !(yield* Effect.tryPromise({ try: () => models.getAuth(choice.provider), catch: modelError }))
  )
    return yield* problem("No provider access for " + role, "provider");
});
