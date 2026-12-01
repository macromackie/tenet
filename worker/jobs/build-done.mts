/** Building the one `done` event from how a job ended. */
import { Option, Result } from 'effect';
import type { DoneEvent, JobError } from '../protocol/index.mts';
import type { JobResult } from './handle.mts';
import { stripControl } from './strip-control.mts';

/** What a handler threw or how its promise rejected. */
export type Thrown = { readonly cause: unknown };

/** How a handler ended: its result or what it threw, and whether the job was cancelled before that. */
export type Settled = {
  readonly isAborted: boolean;
  readonly outcome: Result.Result<JobResult, Thrown>;
};

/** Input of `buildDone`. None means the handler had not ended when the job was given up. */
type BuildDoneInput = { readonly finished: Option.Option<Settled> };

/** Input of `buildFailed`. */
type BuildFailedInput = { readonly error: JobError; readonly result: Option.Option<JobResult> };

/** Input of `buildReturned`. */
type BuildReturnedInput = { readonly result: JobResult };

/** Input of `buildSettled`. */
type BuildSettledInput = { readonly settled: Settled };

const CANCELLED = { code: 'cancelled', message: 'standard input closed, so the job stopped' } as const satisfies JobError;
const NOT_AN_ERROR = 'the job failed with a value that is not an error';

/** Builds a failed `done` event, keeping the cost and requests of a result when there is one. */
function buildFailed({ error, result }: BuildFailedInput): DoneEvent {
  const costs = Option.map(result, (value) => value.costUsd);
  const counts = Option.map(result, (value) => value.requests);
  const message = stripControl({ text: error.message });
  const costUsd = Option.getOrElse(costs, () => 0);
  const requests = Option.getOrElse(counts, () => 0);

  return { cost_usd: costUsd, error: { code: error.code, message }, event: 'done', ok: false, requests };
}

/** Builds the `done` event of a handler that returned a result. */
function buildReturned({ result }: BuildReturnedInput): DoneEvent {
  if (result.error === undefined) {
    return { cost_usd: result.costUsd, event: 'done', ok: true, requests: result.requests };
  }

  const kept = Option.some(result);

  return buildFailed({ error: result.error, result: kept });
}

/** Input of `buildThrown`. */
type BuildThrownInput = Thrown;

/** Builds the `done` event of a handler that threw, without its stack. */
function buildThrown({ cause }: BuildThrownInput): DoneEvent {
  const result = Option.none<JobResult>();

  if (cause instanceof Error) {
    return buildFailed({ error: { code: 'internal', message: cause.message }, result });
  }

  return buildFailed({ error: { code: 'internal', message: NOT_AN_ERROR }, result });
}

/** Builds the `done` event of a handler that ended. */
function buildSettled({ settled }: BuildSettledInput): DoneEvent {
  const { isAborted, outcome } = settled;

  if (isAborted) {
    const result = Result.getSuccess(outcome);

    return buildFailed({ error: CANCELLED, result });
  }

  if (Result.isFailure(outcome)) {
    return buildThrown(outcome.failure);
  }

  return buildReturned({ result: outcome.success });
}

/**
 * Builds the `done` event: `cancelled` when standard input closed before the handler ended, `internal` when it threw,
 * and otherwise from its result. Every message is stripped of control characters.
 */
export function buildDone({ finished }: BuildDoneInput): DoneEvent {
  if (Option.isNone(finished)) {
    const result = Option.none<JobResult>();

    return buildFailed({ error: CANCELLED, result });
  }

  return buildSettled({ settled: finished.value });
}
