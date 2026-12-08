/** Decides whether a job can start, before any storage is opened or any request is made. */
import { Option } from 'effect';
import type { AgentFailure, AgentInput } from '../protocol/index.mts';
import type { JobKey } from './job-keys.mts';
import type { ModelRef, ModelSource } from './models/index.mts';
import { readRecording } from './recording/index.mts';
import type { Budget, ReplaySource } from './session/index.mts';

/** Input of `prepareAgentJob`. */
type PrepareAgentJobInput = {
  readonly budget: Budget;
  readonly input: AgentInput;
  readonly key: JobKey;
  readonly replay: Option.Option<string>;
  readonly source: Option.Option<ModelSource>;
};

/** A job that may start: its model, its recording when the run replays, and where its turns come from. */
export type StartableJob = { readonly ref: ModelRef; readonly replay: ReplaySource | 'live'; readonly source: ModelSource };

type ReadReplayInput = Pick<PrepareAgentJobInput, 'input' | 'key' | 'replay'>;

async function readReplay({ input, key, replay }: ReadReplayInput): Promise<{ readonly failure: AgentFailure } | { readonly source: ReplaySource | 'live' }> {
  if (Option.isNone(replay)) {
    return { source: 'live' };
  }

  return await readRecording({ folder: replay.value, input, ordinal: key.ordinal });
}

const NO_MODEL = { kind: 'no_model', message: 'no model key is set and no replay folder is given' } as const satisfies AgentFailure;

type ReadRefusalInput = Pick<PrepareAgentJobInput, 'budget' | 'source'>;

function readRefusal({ budget, source }: ReadRefusalInput): Option.Option<AgentFailure> {
  if (Option.isNone(source)) {
    return Option.some(NO_MODEL);
  }

  if (budget.isSpent()) {
    return Option.some({ kind: 'budget', message: 'the run spent its dollar budget before this job started' });
  }

  return Option.none();
}

type Prepared = StartableJob | { readonly failure: AgentFailure };

type ResolveInput = PrepareAgentJobInput & { readonly model: ModelSource };

async function readStartable(prepare: ResolveInput): Promise<Prepared> {
  const replay = await readReplay(prepare);

  if ('failure' in replay) {
    return replay;
  }

  const resolved = await prepare.model.resolveModel({ model: prepare.input.model });

  if ('failure' in resolved) {
    return resolved;
  }

  return { ref: resolved.ref, replay: replay.source, source: prepare.model };
}

/** Fails with `no_model` without a model source, with `budget` once the budget is spent, and with a missing recording. */
export async function prepareAgentJob(prepare: PrepareAgentJobInput): Promise<Prepared> {
  const { source } = prepare;
  const refused = readRefusal(prepare);

  if (Option.isSome(refused) || Option.isNone(source)) {
    return { failure: Option.getOrElse(refused, () => NO_MODEL) };
  }

  return await readStartable({ ...prepare, model: source.value });
}
