import { Effect } from "effect";
import {
  createModels,
  lazyStream,
  type AssistantMessageEvent,
  fauxProvider,
  getSupportedThinkingLevels,
  type Provider,
  type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { defineDoc } from "@earendil-works/pi-durable";
import { ctx } from "./harness.ts";
import { problem, type Choice, type RubricReason } from "../check/index.ts";
import type { ReviewOptions, ReviewProvider, StreamFn } from "./provider.ts";
import { modelError, durable } from "./errors.ts";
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
export type Catalog = { models: ReturnType<typeof createModels>; assignments: Assignments };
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
  models.setProvider({
    ...provider,
    streamSimple: guarded(stream, { models, assignments }, budget, services),
  });
  yield* activate(models, options.coordinator, ask ? "answer" : "coordinator");
  const { provider: workerProvider, modelId } = options.worker;
  const challenge = models.getModel(workerProvider, modelId);
  if (!ask && challenge)
    budget.challenge = estimate(
      { messages: [] },
      challenge.cost,
      Math.min(generationLimit.worker, challenge.maxTokens),
    );
});
const restoreAccess = Effect.fnUntraced(function* (models: Catalog["models"], budget: Budget) {
  const prior = yield* durable(() => budget.h.snapshot(denied, ctx));
  const gate = access(models);
  gate.blocked = prior?.reason ?? null;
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

type Denial = "authentication" | "authorization";
const denied = defineDoc<{ reason: Denial | null }>({
  kind: "tenet.openrouter-denial",
  scope: "session",
  version: 1,
  initial: () => ({ reason: null }),
  checkpointWhen: () => true,
});
type Gate = { blocked: Denial | null; errors: Map<string, RubricReason> };
const gates = new WeakMap<Catalog["models"], Gate>();
export function access(models: Catalog["models"]): Gate {
  return gates.getOrInsertComputed(models, () => ({ blocked: null, errors: new Map() }));
}

function statusOf(message: string) {
  const status =
    /(?:^|\berror:\s*|\bHTTP(?:\/\d(?:\.\d)?)?\s+|\bstatus(?: code)?[\s:=]+|["'](?:status|code)["']\s*:\s*)(\d{3})\b/iu.exec(
      message.trim(),
    )?.[1];
  return status;
}
export function providerReason(message: string): RubricReason {
  const status = statusOf(message);
  if (status === "401") return "authentication";
  if (status === "403") return "authorization";
  if (status === "402" || /budget exhausted/iu.test(message)) return "budget";
  if (/unsupported .*effort|reasoning.*not supported/iu.test(message)) return "unsupported-effort";
  if (/unknown .*model|model[_ ]not[_ ]found|no such model/iu.test(message)) return "missing-model";
  if (/no provider access/iu.test(message)) return "no-provider";
  if (status === "404" || /no endpoints/iu.test(message)) return "unavailable-endpoint";
  return "network";
}
function streamFailure(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    (error.status === 401 || error.status === 403)
  )
    return problem("HTTP " + error.status, "provider");
  return error;
}
function openStream(stream: StreamFn, args: Parameters<StreamFn>) {
  const [model, context, options] = args;
  const open = Effect.try({
    try: () => {
      if (model.provider !== "openrouter" || !model.id.startsWith("openai/"))
        return stream(model, context, { ...options, cacheRetention: "short" });
      const compat = { ...model.compat, promptCacheKeyMode: "enabled" as const };
      return stream({ ...model, compat }, context, options);
    },
    catch: streamFailure,
  });
  return lazyStream(args[0], () => Effect.runPromise(open), undefined, args[2]?.signal);
}

async function block(gate: Gate, budget: Budget, reason: Denial) {
  if (gate.blocked) return;
  gate.blocked = reason;
  await budget.h.commit(async (tx) => {
    (await tx.doc(denied)).reason = reason;
  }, ctx);
}
function monitored(stream: StreamFn, catalog: Catalog, budget: Budget): StreamFn {
  const { models, assignments } = catalog;
  const gate = access(models);
  async function* events(...args: Parameters<StreamFn>): AsyncGenerator<AssistantMessageEvent> {
    const [model, , opts] = args;
    const provider = model.provider;
    const assignment = assignments.lookup(opts?.sessionId);
    if (gate.blocked) return;
    const source = openStream(stream, args);
    for await (const event of source) {
      if (event.type !== "error") {
        yield event;
        continue;
      }
      const reason = providerReason(event.error.errorMessage ?? "");
      if (assignment.role === "rubric") gate.errors.set(assignment.id, reason);
      if (reason !== "authentication" && reason !== "authorization") {
        yield event;
        return;
      }
      await block(gate, budget, reason);
      const errorMessage = "Provider " + reason + " failed";
      budget.failure ??= problem(errorMessage, "provider");
      const { role, api, usage, stopReason, timestamp } = event.error;
      yield {
        ...event,
        error: {
          role,
          api,
          usage,
          stopReason,
          timestamp,
          provider,
          model: model.id,
          content: [],
          errorMessage,
        },
      };
      return;
    }
  }
  return (...args) => lazyStream(args[0], async () => events(...args), undefined, args[2]?.signal);
}
function guarded(
  stream: StreamFn,
  catalog: Catalog,
  budget: Budget,
  services: Parameters<typeof metered>[3],
): StreamFn {
  const gate = access(catalog.models);
  const measured = metered(
    monitored(stream, catalog, budget),
    budget,
    catalog.assignments,
    services,
  );
  return (...args) =>
    lazyStream(
      args[0],
      async () => {
        const reason = gate.blocked;
        if (reason) return Effect.runPromise(problem("Provider " + reason + " failed", "provider"));
        return measured(...args);
      },
      undefined,
      args[2]?.signal,
    );
}
