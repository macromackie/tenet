import { Effect } from "effect";
import { ReviewProviderService, type Dispatch } from "./provider.ts";
import { modelError } from "./errors.ts";
import type { Assignments } from "./tracing.ts";
import { createModels, getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import * as E from "../evidence/index.ts";
import type { ModelChoice, ReviewOptions } from "./index.ts";
import type { Budget } from "./budget.ts";
import { metered } from "./meter.ts";

export function modelName({ model }: ModelChoice) {
  return model.provider + "/" + model.modelId;
}

export type Config = ReviewOptions & { provider: Dispatch };
export function settingsDigest(options: Config) {
  const { coordinator, tiers, classify } = options;
  return E.semanticDigest({
    coordinator,
    tiers,
    classify,
    injected: options.provider.injected,
    classifier: options.provider.classifier,
  });
}

export function verifier(options: Config, reviewer: ModelChoice, challenger: ModelChoice) {
  return {
    model: modelName(reviewer),
    effort: reviewer.thinkingLevel,
    challengerModel: modelName(challenger),
    settingsDigest: E.semanticDigest([settingsDigest(options), challenger.thinkingLevel]),
  };
}

export const prepareModels = Effect.fnUntraced(function* (
  options: ReviewOptions,
  budget: Budget,
  assignments: Assignments,
) {
  const dispatch = yield* ReviewProviderService;
  const services = yield* Effect.context<never>();
  const models = createModels();
  const choices = [options.coordinator, ...Object.values(options.tiers)];
  for (const id of new Set(choices.map((c) => c.model.provider))) {
    const provider = yield* dispatch.resolve(id, choices);
    if (!provider) return null;
    const stream = provider.streamSimple.bind(provider);
    models.setProvider({
      ...provider,
      streamSimple: metered(stream, budget, assignments, services),
    });
    if (
      !(yield* Effect.tryPromise({ try: () => models.getAuth(id), catch: modelError }).pipe(
        Effect.catch(() => Effect.succeed(undefined)),
      ))
    )
      return null;
  }
  for (const { model, thinkingLevel } of choices) {
    const selected = models.getModel(model.provider, model.modelId);
    if (!selected || !getSupportedThinkingLevels(selected).includes(thinkingLevel)) return null;
  }
  if (options.classify && !models.getProvider("openrouter")) {
    const provider = yield* dispatch.resolve("openrouter", choices);
    if (provider) models.setProvider(provider);
  }
  return models;
});
