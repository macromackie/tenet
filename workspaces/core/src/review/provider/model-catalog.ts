import { Effect } from "effect";
import {
  createModels,
  fauxProvider,
  getSupportedThinkingLevels,
  type Provider,
  type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { problem, type Choice } from "../../check/index.ts";
import type { ReviewOptions, ReviewProvider } from "./review-options.ts";
import { modelError } from "../journal/review-errors.ts";
import { estimate, generationLimit } from "./estimate.ts";
import type { Budget } from "./budget.ts";
import { resolveStallTimeoutMs } from "./stall.ts";
import { Assignments } from "../journal/tracing.ts";
import { access, guarded, restoreAccess, type Catalog } from "./guard-stream.ts";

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
export function endpoint(value = process.env.OPENROUTER_BASE_URL) {
  const raw = value?.trim();
  if (!raw) return "https://openrouter.ai/api/v1";
  const url = URL.parse(raw);
  if (!url || /[\\?#\s\p{Cc}]|%(?![\da-f]{2})/iu.test(raw)) return null;
  if (
    !/^https:\/\/(?:[^/@:]+|\[[a-f0-9:]+\])(?::\d+)?(?:\/|$)/iu.test(raw) &&
    !/^http:\/\/(localhost|127\.0\.0\.1):\d+(?:\/|$)/iu.test(raw)
  )
    return null;
  if (url.port === "0") return null;
  return raw.replace(/\/+$/u, "");
}

const emberId = "meta/muse-ember-1.1";
const emberCost = { input: 0.07, output: 0.35, cacheRead: 0.002, cacheWrite: 0 };

function withEmber<T extends { id: string; name: string; cost: typeof emberCost }>(models: T[]) {
  if (models.some((m) => m.id === emberId)) return models;
  const template =
    models.find((m) => m.id === emberId + ":free") ??
    models.find((m) => m.id === "meta/muse-ember");
  if (!template) return models;
  return [...models, { ...template, id: emberId, name: "Meta: Muse Ember 1.1", cost: emberCost }];
}

export function resolve(choices: Choice[], source: ReviewProvider): Provider | null {
  const baseUrl = endpoint(source.endpoint);
  if (!baseUrl) return null;
  const routes = new Set(choices.map((c) => c.modelId));
  if (source.stream) {
    const models = Array.from(routes, (id) => ({ id, reasoning: true }));
    const { provider } = fauxProvider({ provider: "openrouter", api: "faux", models });
    return {
      ...provider,
      getModels: () => provider.getModels().map((m) => ({ ...m, baseUrl })),
      streamSimple: source.stream,
    };
  }
  const router = openrouterProvider();
  const models = withEmber(router.getModels().map((m) => ({ ...m, baseUrl })));
  const extra = [...routes].flatMap((id) => {
    const base = id.replace(/:(batch|nitro)$/u, "");
    const model = models.find((m) => m.id === base);
    return model && base !== id && !models.some((m) => m.id === id) ? [{ ...model, id }] : [];
  });
  return {
    ...router,
    getModels: () => [...models, ...extra],
    getAllModels: () => [
      ...withEmber((router.getAllModels?.() ?? models).map((m) => ({ ...m, baseUrl }))),
      ...extra,
    ],
  };
}
export function catalog(ask = false) {
  return {
    models: createModels(),
    assignments: new Assignments({ role: ask ? "ask" : "coordinator", id: "root" }),
  };
}
export const prepare = Effect.fn("tenet.review.prepare")(function* (
  { models, assignments }: Catalog,
  options: ReviewOptions,
  source: ReviewProvider,
  budget: Budget,
  ask = false,
) {
  const choices = ask ? [options.coordinator] : [options.coordinator, options.worker];
  const services = yield* Effect.context<never>();
  yield* restoreAccess(models, budget);
  const provider = yield* Effect.try({ try: () => resolve(choices, source), catch: modelError });
  if (!provider) return yield* problem("Invalid OPENROUTER_BASE_URL", "provider");
  const stream = provider.streamSimple.bind(provider);
  const stallTimeoutMs = resolveStallTimeoutMs(source.stallTimeoutMs);
  models.setProvider({
    ...provider,
    streamSimple: guarded({
      stream,
      catalog: { models, assignments },
      budget,
      services,
      stallTimeoutMs,
    }),
  });
  yield* activate(models, options.coordinator, ask ? "answer" : "coordinator");
  const root = models.getModel(options.coordinator.provider, options.coordinator.modelId);
  if (root && !budget.finalization.coordinator)
    budget.finalization.coordinator = estimate(
      { messages: [] },
      root.cost,
      Math.min(generationLimit.coordinator, root.maxTokens),
    );
  const { provider: workerProvider, modelId } = options.worker;
  const challenge = models.getModel(workerProvider, modelId);
  if (!ask && challenge)
    budget.finalization.challenge = estimate(
      { messages: [] },
      challenge.cost,
      Math.min(generationLimit.worker, challenge.maxTokens),
    );
});
export const activate = Effect.fnUntraced(function* (
  models: Catalog["models"],
  choice: Choice,
  role: string,
) {
  const blocked = access(models).blocked;
  if (blocked) return yield* problem("Provider " + blocked + " failed", "provider");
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
