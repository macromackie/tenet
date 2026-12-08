/** Picks where model turns come from. */
import { Option } from 'effect';
import { createLiveModels, createReplayModels, type ModelSource } from './models/index.mts';
import type { Budget, JobSessions } from './session/index.mts';
import type { AgentRuntimeInput } from './types.mts';

/** Input of `createSource`. */
type CreateSourceInput = AgentRuntimeInput & { readonly budget: Budget; readonly sessions: JobSessions };

/** Replay wins over a key, so a replayed run never reaches the network. Neither gives no source. */
export function createSource(input: CreateSourceInput): Option.Option<ModelSource> {
  if (Option.isSome(input.replay)) {
    const replay = createReplayModels(input);

    return Option.some(replay);
  }

  return Option.map(input.key, (key) => createLiveModels({ ...input, key }));
}
