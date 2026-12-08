/** The live model source: an OpenAI-compatible endpoint with a custom base URL and one key. */
import type { Model } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { Option } from 'effect';
import type { Budget, JobSessions } from '../session/index.mts';
import { createSealedModels } from './create-sealed-models.mts';
import { installProvider } from './install-provider.mts';
import { type ListedModel, readModelListing } from './read-model-listing.mts';
import type { ModelSource, ResolvedModel, ResolveModelInput } from './types.mts';
import { wrapStreams } from './wrap-streams.mts';

/** The provider id of every live model. */
const PROVIDER_ID = 'openrouter';

/** The listing gives dollars per token, and pi-ai wants dollars per million tokens. */
const TOKENS_PER_MILLION = 1_000_000;

/** The context window of a model whose listing names none. */
const DEFAULT_CONTEXT_WINDOW = 128_000;

/** The answer limit of one turn. */
const MAX_ANSWER_TOKENS = 16_384;

/** Input of `createLiveModels`. */
type CreateLiveModelsInput = {
  readonly baseUrl: string;
  readonly budget: Budget;
  readonly key: string;
  readonly sessions: JobSessions;
};

type ReadPriceInput = { readonly entry: ListedModel; readonly field: 'completion' | 'input_cache_read' | 'input_cache_write' | 'prompt' };

function readPrice({ entry, field }: ReadPriceInput): number {
  const text = Option.flatMap(entry.pricing, (pricing) => pricing[field]);
  const shown = Option.getOrElse(text, () => '0');
  const perToken = Number(shown);

  return perToken * TOKENS_PER_MILLION;
}

type BuildModelInput = { readonly baseUrl: string; readonly entry: ListedModel };

type CanDisableReasoningInput = Pick<BuildModelInput, 'entry'>;

/** Whether the endpoint lets Tenet explicitly turn reasoning off (`effort: 'none'`). */
function canDisableReasoning({ entry }: CanDisableReasoningInput): boolean {
  return Option.exists(entry.reasoning, (reasoning) => {
    const isMandatory = Option.getOrElse(reasoning.mandatory, () => false);
    const supportsNone = Option.exists(reasoning.supported_efforts, (efforts) => efforts.includes('none'));

    return !isMandatory && supportsNone;
  });
}

function buildModel({ baseUrl, entry }: BuildModelInput): Model<'openai-completions'> {
  const cost = {
    cacheRead: readPrice({ entry, field: 'input_cache_read' }),
    cacheWrite: readPrice({ entry, field: 'input_cache_write' }),
    input: readPrice({ entry, field: 'prompt' }),
    output: readPrice({ entry, field: 'completion' }),
  };

  const compat = {
    maxTokensField: 'max_tokens',
    sendSessionAffinityHeaders: true,
    supportsDeveloperRole: false,
    thinkingFormat: 'openrouter',
  } as const;

  const contextWindow = Option.getOrElse(entry.context_length, () => DEFAULT_CONTEXT_WINDOW);

  return {
    api: 'openai-completions',
    baseUrl,
    compat,
    contextWindow,
    cost,
    id: entry.id,
    input: ['text'],
    maxTokens: MAX_ANSWER_TOKENS,
    name: entry.id,
    provider: PROVIDER_ID,
    reasoning: canDisableReasoning({ entry }),
  };
}

/**
 * Creates the live source. The listing is read once, at the first job, and a model missing from it fails that job
 * with `provider`. Every request goes through the run's budget gate.
 */
export function createLiveModels(input: CreateLiveModelsInput): ModelSource {
  const { baseUrl, key } = input;

  const models = createSealedModels();
  const listings = new Map<string, Promise<readonly ListedModel[]>>();
  const streams = openAICompletionsApi();
  const api = wrapStreams({ ...input, streams });

  async function resolveModel({ model }: ResolveModelInput): Promise<ResolvedModel> {
    const pending = listings.get(baseUrl) ?? readModelListing({ baseUrl, key });

    listings.set(baseUrl, pending);

    const listing = await pending;
    const entry = listing.find((listed) => listed.id === model);

    if (entry === undefined) {
      return { failure: { kind: 'provider', message: `model ${model} is not listed by ${baseUrl}` } };
    }

    const built = listing.map((listed) => buildModel({ baseUrl, entry: listed }));

    installProvider({ api, baseUrl, key, models: built, providerId: PROVIDER_ID, registry: models });

    return { ref: { modelId: model, provider: PROVIDER_ID } };
  }

  return { models, resolveModel };
}
