/** The replay model source: every turn comes from a recording, and nothing touches the network. */
import {
  createFauxCore,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type AssistantMessage,
  type FauxContentBlock,
  type FauxResponseFactory,
  type Model,
  type ProviderStreams,
} from '@earendil-works/pi-ai';
import { Option } from 'effect';
import type { ActiveJob, Budget, JobSessions, RecordedTurn } from '../session/index.mts';
import { createSealedModels } from './create-sealed-models.mts';
import { installProvider } from './install-provider.mts';
import type { ModelSource, ResolvedModel } from './types.mts';
import { wrapStreams } from './wrap-streams.mts';

/** The provider and model id of every replayed job. */
const REPLAY_ID = 'replay';

/** Input of `createReplayModels`. */
type CreateReplayModelsInput = { readonly budget: Budget; readonly sessions: JobSessions };

type RenderTurnInput = { readonly turn: RecordedTurn };

function renderTurn({ turn }: RenderTurnInput): AssistantMessage {
  const shown = Option.map(turn.text, (said) => [fauxText(said)]);
  const text = Option.getOrElse(shown, () => []);
  const calls = Option.getOrElse(turn.calls, () => []);
  const blocks: FauxContentBlock[] = [...text, ...calls.map((call) => fauxToolCall(call.tool, call.arguments))];

  if (calls.length > 0) {
    return fauxAssistantMessage(blocks, { stopReason: 'toolUse' });
  }

  return fauxAssistantMessage(blocks, { stopReason: 'stop' });
}

type ServeTurnInput = { readonly job: ActiveJob; readonly turnIndex: number };

/** Serves turn `turnIndex` of the job's recording, or fails the job with the file that lacks it. */
function serveTurn({ job, turnIndex }: ServeTurnInput): AssistantMessage {
  if (job.replay === 'live') {
    return fauxAssistantMessage('', { errorMessage: 'a live job reached the replay provider', stopReason: 'error' });
  }

  const turn = job.replay.recording.turns[turnIndex];

  if (turn === undefined) {
    const number = String(turnIndex + 1);
    const message = `the recording at ${job.replay.file} has no turn ${number}`;

    job.fail({ failure: { kind: 'replay_missing', message } });

    return fauxAssistantMessage('', { errorMessage: message, stopReason: 'error' });
  }

  return renderTurn({ turn });
}

type BuildReplayStreamsInput = { readonly sessions: JobSessions };

type ReplayStreams = { readonly models: readonly Model<string>[]; readonly streams: ProviderStreams };

/** Builds faux streams that answer each request from the recording of the job that sent it. */
function buildReplayStreams({ sessions }: BuildReplayStreamsInput): ReplayStreams {
  const core = createFauxCore({ models: [{ id: REPLAY_ID }], provider: REPLAY_ID });

  // oxlint-disable-next-line max-params -- pi-ai calls a faux response factory with the context, options, state and model.
  const respond: FauxResponseFactory = (context, options) => {
    core.appendResponses([respond]);

    const sessionId = Option.fromNullishOr(options?.sessionId);
    const found = Option.flatMap(sessionId, (id) => sessions.find({ sessionId: id }));
    const turnIndex = context.messages.filter((message) => message.role === 'assistant').length;

    if (Option.isNone(found)) {
      return fauxAssistantMessage('', { errorMessage: 'no running job owns this request', stopReason: 'error' });
    }

    return serveTurn({ job: found.value, turnIndex });
  };

  core.setResponses([respond]);

  return { models: core.models, streams: { stream: core.stream, streamSimple: core.streamSimple } };
}

/**
 * Creates the replay source. Turn k of a job is the number of assistant messages already in the request, so replay
 * needs no state and works across forks, parallel jobs and restarts.
 */
export function createReplayModels(input: CreateReplayModelsInput): ModelSource {
  const { models, streams } = buildReplayStreams(input);
  const api = wrapStreams({ ...input, streams });
  const registry = createSealedModels();
  const ref = { modelId: REPLAY_ID, provider: REPLAY_ID };

  installProvider({ api, baseUrl: REPLAY_ID, key: REPLAY_ID, models, providerId: REPLAY_ID, registry });

  async function resolveModel(): Promise<ResolvedModel> {
    return await Promise.resolve({ ref });
  }

  return { models: registry, resolveModel };
}
