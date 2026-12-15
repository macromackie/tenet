import { Context, Effect, Layer } from "effect";
import {
  fauxProvider,
  type Provider,
  type Models,
  type ClassifierFunction,
} from "@earendil-works/pi-ai";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import type { ModelChoice, StreamFn } from "./index.ts";
import { modelError } from "./errors.ts";

export type ReviewProvider = {
  readonly stream?: StreamFn;
  readonly classifier?: ClassifierFunction;
};

function providerFor(id: string, choices: ModelChoice[], injected: boolean): Provider | undefined {
  if (injected) {
    const ids = choices.filter((c) => c.model.provider === id).map((c) => c.model.modelId);
    const models = Array.from(new Set(ids), (modelId) => ({ id: modelId, reasoning: true }));
    const { provider } = fauxProvider({ provider: id, api: "faux", models });
    if (id !== "openrouter") return provider;
    const classifiers =
      openrouterProvider()
        .getAllModels?.()
        .filter((m) => m.type === "classifier") ?? [];
    return { ...provider, getAllModels: () => [...provider.getModels(), ...classifiers] };
  }
  if (id === "openrouter") return openrouterProvider();
  if (id === "anthropic") return anthropicProvider();
  if (id === "openai") return openaiProvider();
  return undefined;
}

function dispatch({ stream, classifier }: ReviewProvider) {
  return {
    injected: !!stream,
    classifier: !!classifier,
    resolve(id: string, choices: ModelChoice[]) {
      return Effect.try({
        try: () => {
          const provider = providerFor(id, choices, !!stream);
          if (!provider || !stream) return provider;
          return { ...provider, streamSimple: stream };
        },
        catch: modelError,
      });
    },
    routing(models: Models) {
      return Effect.gen(function* () {
        if (classifier) return classifier;
        if (stream) return;
        const auth = yield* Effect.tryPromise({
          try: () => models.getAuth("openrouter"),
          catch: modelError,
        });
        return auth ? models.classify.bind(models) : undefined;
      });
    },
  };
}

export type Dispatch = ReturnType<typeof dispatch>;
export class ReviewProviderService extends Context.Service<ReviewProviderService, Dispatch>()(
  "tenet/review/Provider",
) {}
export function reviewProviderLayer(provider: ReviewProvider = {}) {
  return Layer.succeed(ReviewProviderService, dispatch(provider));
}
