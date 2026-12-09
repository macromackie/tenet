/** Relays one model request into the stream the harness reads, and prices its turn. */
import type {
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import { Option } from 'effect';
import type { ActiveJob, Budget } from '../session/index.mts';
import { readTurnCost } from './read-turn-cost.mts';

/** Starts the provider's request with the given options. */
export type OpenStream = (options: SimpleStreamOptions) => AssistantMessageEventStream;

/** Input of the `RequestRelay` constructor. */
type RequestRelayInput = { readonly model: Model<string>; readonly out: AssistantMessageEventStream };

/** Input of `RequestRelay.refuse`. */
type RefuseInput = { readonly text: string };

/** Input of `RequestRelay.forward`. */
type ForwardInput = {
  readonly budget: Budget;
  readonly job: ActiveJob;
  readonly openStream: OpenStream;
  readonly options: SimpleStreamOptions;
};

type WatchInput = Pick<ForwardInput, 'options'>;

type EventInput = ForwardInput & { readonly event: AssistantMessageEvent };

type ApplyPriceInput = { readonly message: AssistantMessage; readonly usd: number };

type SettleMessageInput = ForwardInput & { readonly message: AssistantMessage; readonly reported: readonly number[] };

function readCostField(usage: unknown): Option.Option<number> {
  if (typeof usage !== 'object' || usage === null) {
    return Option.none();
  }

  if (!('cost' in usage) || typeof usage.cost !== 'number') {
    return Option.none();
  }

  return Option.some(usage.cost);
}

function readReportedCost(chunk: unknown): Option.Option<number> {
  if (typeof chunk !== 'object' || chunk === null || !('usage' in chunk)) {
    return Option.none();
  }

  return readCostField(chunk.usage);
}

function applyPrice({ message, usd }: ApplyPriceInput): AssistantMessage {
  const cost = { ...message.usage.cost, total: usd };

  return { ...message, usage: { ...message.usage, cost } };
}

/** Owns the stream of one request: a refusal, or the provider's events with the turn's cost written in. */
export class RequestRelay {
  readonly #model: Model<string>;
  readonly #out: AssistantMessageEventStream;
  readonly #reported: number[] = [];
  readonly #state = { isSettled: false };

  constructor({ model, out }: RequestRelayInput) {
    this.#model = model;
    this.#out = out;
  }

  /** Ends the request with an error and no provider call. */
  refuse({ text }: RefuseInput): void {
    const model = this.#model;
    const cost = { cacheRead: 0, cacheWrite: 0, input: 0, output: 0, total: 0 };
    const usage = { cacheRead: 0, cacheWrite: 0, cost, input: 0, output: 0, totalTokens: 0 };

    const message: AssistantMessage = {
      api: model.api,
      content: [],
      errorMessage: text,
      model: model.id,
      provider: model.provider,
      role: 'assistant',
      stopReason: 'error',
      timestamp: Date.now(),
      usage,
    };

    this.#out.push({ error: message, reason: 'error', type: 'error' });
    this.#out.end(message);
  }

  /** Starts the provider's request and passes its events on. The first final message settles the cost. */
  async forward(input: ForwardInput): Promise<void> {
    const watched = this.#watch({ options: input.options });
    const inner = input.openStream(watched);

    for await (const event of inner) {
      const priced = this.#settleEvent({ ...input, event });

      this.#out.push(priced);
    }

    this.#out.end();
  }

  #watch({ options }: WatchInput): SimpleStreamOptions {
    const reported = this.#reported;

    // oxlint-disable-next-line max-params -- pi-ai passes each raw chunk with its model.
    async function onProviderStreamEvent(chunk: unknown, chunkModel: Model<string>): Promise<void> {
      const cost = readReportedCost(chunk);

      if (Option.isSome(cost)) {
        reported.push(cost.value);
      }

      await options.onProviderStreamEvent?.(chunk, chunkModel);
    }

    return { ...options, onProviderStreamEvent };
  }

  #settleEvent(input: EventInput): AssistantMessageEvent {
    const { event } = input;

    if (this.#state.isSettled) {
      return event;
    }

    if (event.type === 'done') {
      return { ...event, message: this.#settleMessage({ ...input, message: event.message, reported: this.#reported }) };
    }

    if (event.type === 'error') {
      return { ...event, error: this.#settleMessage({ ...input, message: event.error, reported: this.#reported }) };
    }

    return event;
  }

  #settleMessage({ budget, job, message, reported }: SettleMessageInput): AssistantMessage {
    const newest = reported.at(-1);
    const last = Option.fromNullishOr(newest);
    const usd = readTurnCost({ message, model: this.#model, reported: last });

    this.#state.isSettled = true;

    const usage = {
      cacheReadTokens: message.usage.cacheRead,
      inputTokens: message.usage.input,
      outputTokens: message.usage.output,
    };

    budget.settle({ model: job.model, role: job.role, usd });
    job.addTurn({ usage, usd });

    return applyPrice({ message, usd });
  }
}
