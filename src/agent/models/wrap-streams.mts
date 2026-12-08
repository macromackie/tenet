/** Wraps a provider's streams with the run's budget, the per-job request limit and cost accounting. */
import {
  createAssistantMessageEventStream,
  type Model,
  type ProviderStreams,
  type SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import { Effect, Option } from 'effect';
import type { ActiveJob, Budget, JobSessions } from '../session/index.mts';
import { type OpenStream, RequestRelay } from './request-relay.mts';

/** Input of `wrapStreams`. */
type WrapStreamsInput = {
  readonly budget: Budget;
  readonly sessions: JobSessions;
  readonly streams: ProviderStreams;
};

type GuardInput = WrapStreamsInput & {
  readonly openStream: OpenStream;
  readonly options: SimpleStreamOptions;
  readonly relay: RequestRelay;
};

type StartRequestInput = { readonly budget: Budget; readonly job: ActiveJob };

/** Input of `admitRequest`: the job and the run budget, as for `startRequest`. */
type AdmitRequestInput = StartRequestInput;

/** Counts the request against the job's cap and admits it into the budget, and fails the job when it may not start. */
async function admitRequest({ budget, job }: AdmitRequestInput): Promise<Option.Option<string>> {
  const capped = job.startRequest();

  if (Option.isSome(capped)) {
    job.fail({ failure: capped.value });

    return Option.some(capped.value.message);
  }

  const admission = await budget.admit();

  if (admission === 'refused') {
    const message = 'the run spent its dollar budget';

    job.fail({ failure: { kind: 'budget', message } });

    return Option.some(message);
  }

  return Option.none();
}

/** Decides whether a job's next request may start. A job that already failed, for example when cancelled, starts none. */
async function startRequest({ budget, job }: StartRequestInput): Promise<Option.Option<string>> {
  const failed = job.readFailure();

  if (Option.isSome(failed)) {
    return Option.some(failed.value.message);
  }

  return await admitRequest({ budget, job });
}

async function guardRequest(input: GuardInput): Promise<void> {
  const { budget, options, relay, sessions } = input;
  const found = sessions.find({ sessionId: options.sessionId ?? '' });

  if (Option.isNone(found)) {
    relay.refuse({ text: 'no running job owns this request' });

    return;
  }

  const refusal = await startRequest({ budget, job: found.value });

  if (Option.isSome(refusal)) {
    relay.refuse({ text: refusal.value });

    return;
  }

  await relay.forward({ ...input, job: found.value });
}

/** Wraps `stream` and `streamSimple`. No request reaches the provider unless a running job owns it and money remains. */
export function wrapStreams(input: WrapStreamsInput): ProviderStreams {
  const { streams } = input;

  // oxlint-disable-next-line max-params -- pi-ai calls a stream function with the model, the context and the options.
  function stream(model: Model<string>, context: Parameters<ProviderStreams['stream']>[1], options?: SimpleStreamOptions) {
    const out = createAssistantMessageEventStream();
    const relay = new RequestRelay({ model, out });
    const openStream: OpenStream = (watched) => streams.streamSimple(model, context, watched);
    const guarded = Effect.promise(async () => await guardRequest({ ...input, openStream, options: options ?? {}, relay }));

    Effect.runFork(guarded);

    return out;
  }

  return { ...streams, stream, streamSimple: stream };
}
