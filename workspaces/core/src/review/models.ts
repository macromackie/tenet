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
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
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
  yield* restoreAccess(models, budget);
  for (const id of new Set(choices.map((c) => c.provider))) {
    const provider = yield* Effect.try({
      try: () => resolve(id, choices, source),
      catch: modelError,
    });
    if (!provider) continue;
    const stream = provider.streamSimple.bind(provider);
    models.setProvider({
      ...provider,
      streamSimple: guarded(stream, { models, assignments }, budget, services),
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
const restoreAccess = Effect.fnUntraced(function* (models: Catalog["models"], budget: Budget) {
  const prior = yield* durable(() => budget.h.snapshot(denied, ctx));
  const gate = access(models);
  for (const item of prior?.failures ?? []) gate.blocked.set(item.provider, item.reason);
});
export const activate = Effect.fnUntraced(function* (
  models: Catalog["models"],
  choice: Choice,
  role: string,
) {
  const blocked = access(models).blocked.get(choice.provider);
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
const denied = defineDoc<{ failures: { provider: string; reason: Denial }[] }>({
  kind: "tenet.credential-denials",
  scope: "session",
  version: 1,
  initial: () => ({ failures: [] }),
  checkpointWhen: () => true,
});
type Gate = { blocked: Map<string, Denial>; errors: Map<string, RubricReason> };
const gates = new WeakMap<Catalog["models"], Gate>();
export function access(models: Catalog["models"]): Gate {
  return gates.getOrInsertComputed(models, () => ({ blocked: new Map(), errors: new Map() }));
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
  const open = Effect.try({ try: () => stream(...args), catch: streamFailure });
  return lazyStream(args[0], () => Effect.runPromise(open), undefined, args[2]?.signal);
}

async function block(gate: Gate, budget: Budget, provider: string, reason: Denial) {
  if (gate.blocked.has(provider)) return;
  gate.blocked.set(provider, reason);
  await budget.h.commit(async (tx) => {
    (await tx.doc(denied)).failures.push({ provider, reason });
  }, ctx);
}
function monitored(stream: StreamFn, catalog: Catalog, budget: Budget): StreamFn {
  const { models, assignments } = catalog;
  const gate = access(models);
  async function* events(...args: Parameters<StreamFn>): AsyncGenerator<AssistantMessageEvent> {
    const [model, , opts] = args;
    const provider = model.provider;
    const assignment = assignments.lookup(opts?.sessionId);
    if (gate.blocked.has(provider)) return;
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
      await block(gate, budget, provider, reason);
      const errorMessage = "Provider " + reason + " failed";
      if (assignment.role === "coordinator") budget.failure = problem(errorMessage, "provider");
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
        const reason = gate.blocked.get(args[0].provider);
        if (reason) return Effect.runPromise(problem("Provider " + reason + " failed", "provider"));
        return measured(...args);
      },
      undefined,
      args[2]?.signal,
    );
}
