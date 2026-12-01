/** Fake handlers that `swap-handlers.mts` puts in place of the real dispatch table. Each job tests one path. */
import { once } from 'node:events';
import { Data } from 'effect';
import type { Handlers, HandleInput, JobResult } from '../../jobs/index.mts';

/** How many large events the `require` fake writes, enough to fill a pipe many times over. */
export const FLOOD_EVENTS = 400;

/** The text size of each large event. */
const FLOOD_TEXT_LENGTH = 16_384;

const OK = { costUsd: 0.25, requests: 3 } as const satisfies JobResult;

/** The error the `check` fake throws. */
class Boom extends Data.TaggedError('Boom')<{ readonly message: string }> {}

/** Input of `waitForCancel`. */
type WaitForCancelInput = { readonly signal: AbortSignal };

/** Waits until the job is cancelled, then returns. */
async function waitForCancel({ signal }: WaitForCancelInput): Promise<void> {
  if (signal.aborted) {
    return;
  }

  await once(signal, 'abort');
}

/** Input of `handleAsk`: the input of its job handler. */
type HandleAskInput = HandleInput<'ask'>;

/** `ask`: writes to the console, emits one event and succeeds. */
async function handleAsk({ emit }: HandleAskInput): Promise<JobResult> {
  // oxlint-disable-next-line no-console -- A library that logs must not corrupt the event stream.
  console.log('console noise');
  emit({ event: 'progress', text: 'asking' });

  return await Promise.resolve(OK);
}

/** `check`: throws an error whose message holds control characters. */
async function handleCheck(): Promise<JobResult> {
  await Promise.resolve();

  throw new Boom({ message: 'boom\u0007\nsecond line' });
}

/** Input of `handleExamine`: the input of its job handler. */
type HandleExamineInput = HandleInput<'examine'>;

/** `examine`: reports that it started, then waits for the cancel and returns what it spent. */
async function handleExamine({ emit, signal }: HandleExamineInput): Promise<JobResult> {
  emit({ event: 'progress', text: 'waiting' });
  await waitForCancel({ signal });

  return OK;
}

/** Input of `handleFix`: the input of its job handler. */
type HandleFixInput = HandleInput<'fix'>;

/** `fix`: tries to write the `done` event itself. */
async function handleFix({ emit }: HandleFixInput): Promise<JobResult> {
  emit({ cost_usd: 0, event: 'done', ok: true, requests: 0 });

  return await Promise.resolve(OK);
}

/** Input of `handleImprove`: the input of its job handler. */
type HandleImproveInput = HandleInput<'improve'>;

/** `improve`: emits an event with an unknown field. */
async function handleImprove({ emit }: HandleImproveInput): Promise<JobResult> {
  const event = { event: 'wrote', extra: 1, path: 'x' } as const;

  // The extra field passes the type check here, as it could at run time, and the writer must refuse it.
  emit(event);

  return await Promise.resolve(OK);
}

/** Input of `handleRequire`: the input of its job handler. */
type HandleRequireInput = HandleInput<'require'>;

/** `require`: floods standard output with large events, then fails with its own error. */
async function handleRequire({ emit }: HandleRequireInput): Promise<JobResult> {
  const text = 'x'.repeat(FLOOD_TEXT_LENGTH);

  for (let index = 0; index < FLOOD_EVENTS; index += 1) {
    const contract = String(index);

    emit({ contract, event: 'progress', text });
  }

  return await Promise.resolve({ ...OK, error: { code: 'provider', message: 'the provider\u001B[31m refused' } });
}

/** Input of `handleScan`: the input of its job handler. */
type HandleScanInput = HandleInput<'scan'>;

/** `scan`: started, then ignores the cancel and never ends. */
async function handleScan({ emit }: HandleScanInput): Promise<JobResult> {
  emit({ event: 'progress', text: 'stuck' });

  const silent = new EventTarget();

  // Nothing ever dispatches on this target: the fake ignores its signal, as a broken handler could.
  await once(silent, 'never');

  return OK;
}

/** The fake dispatch table. */
export const handlers = {
  ask: handleAsk,
  check: handleCheck,
  examine: handleExamine,
  fix: handleFix,
  improve: handleImprove,
  require: handleRequire,
  scan: handleScan,
} as const satisfies Handlers;
