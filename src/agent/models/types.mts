/** Types of the model sources. */
import type { MutableModels } from '@earendil-works/pi-ai';
import type { AgentFailure } from '../../protocol/index.mts';

/** A model as pi-durable addresses it. */
export type ModelRef = { readonly modelId: string; readonly provider: string };

/** Input of `ModelSource.resolveModel`. */
export type ResolveModelInput = { readonly model: string };

/** A model ready to use, or why it is not. */
export type ResolvedModel = { readonly failure: AgentFailure } | { readonly ref: ModelRef };

/** Where model turns come from: the provider, or recordings. */
export type ModelSource = {
  readonly models: MutableModels;
  readonly resolveModel: (input: ResolveModelInput) => Promise<ResolvedModel>;
};
