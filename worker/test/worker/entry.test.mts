/** The real entry point, run as a child process the way the CLI runs it. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { FLOOD_EVENTS } from './fake-handlers.mts';
import { readDone } from './read-done.mts';
import { readFixtureLine } from './read-fixture-line.mts';
import { runWorkerProcess } from './run-worker-process.mts';

async function checkValidRequestEndsWithOne(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/scan.json' });
  const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: false });
  const { done } = readDone({ run });

  assert.deepEqual(done, {
    cost_usd: 0,
    error: { code: 'no_model', message: 'this job runs the lead, which needs a model key' },
    event: 'done',
    ok: false,
    requests: 0,
  });
}

async function checkRequestWithAnotherProtocolVersion(): Promise<void> {
  const input = await readFixtureLine({ path: 'invalid/wrong-protocol.json' });
  const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: false });
  const { done, events } = readDone({ run });

  assert.equal(events.length, 1);
  assert.equal(done.error?.code, 'protocol');
}

async function checkInvalidRequestEndsWithBad(): Promise<void> {
  const unknownField = await readFixtureLine({ path: 'invalid/unknown-field.json' });
  const inputs = [unknownField, 'not json\n', '{"protocol":1,"job":"check"}\n', ''];

  for (const input of inputs) {
    // oxlint-disable-next-line no-await-in-loop -- Each run is a separate worker process, and running them in turn keeps the machine quiet.
    const run = await runWorkerProcess({ close: 'after-request', input, shouldSwap: false });
    const { done } = readDone({ run });

    assert.equal(done.error?.code, 'bad_request', input);
    assert.doesNotMatch(done.error.message, /\p{Cc}/v);
  }
}

async function checkClosingStandardInputCancelsJob(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/examine.json' });
  const run = await runWorkerProcess({ close: 'after-first-line', input, shouldSwap: true });
  const { done, events } = readDone({ run });

  assert.deepEqual(events[0], { event: 'progress', text: 'waiting' });
  assert.deepEqual(done, {
    cost_usd: 0.25,
    error: { code: 'cancelled', message: 'standard input closed, so the job stopped' },
    event: 'done',
    ok: false,
    requests: 3,
  });
}

async function checkHandlerThatIgnoresCancelIs(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/scan.json' });
  const run = await runWorkerProcess({ close: 'after-first-line', input, shouldSwap: true });
  const { done } = readDone({ run });

  assert.equal(done.error?.code, 'cancelled');
  assert.equal(done.cost_usd, 0);
}

async function checkHandlerThatThrowsEndsWith(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/check.json' });
  const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: true });
  const { done } = readDone({ run });

  assert.deepEqual(done.error, { code: 'internal', message: 'boom second line' });
}

async function checkConsoleOutputGoesToStandard(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/ask.json' });
  const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: true });
  const { done, events } = readDone({ run });

  assert.deepEqual(events, [
    { event: 'progress', text: 'asking' },
    { cost_usd: 0.25, event: 'done', ok: true, requests: 3 },
  ]);
  assert.equal(done.ok, true);
  assert.match(run.stderr, /console noise/v);
}

async function checkHandlerCannotWriteDoneItself(): Promise<void> {
  for (const path of ['requests/fix.json', 'requests/improve.json']) {
    // oxlint-disable-next-line no-await-in-loop -- Each run is a separate worker process, and running them in turn keeps the machine quiet.
    const input = await readFixtureLine({ path });
    // oxlint-disable-next-line no-await-in-loop -- Each run is a separate worker process, and running them in turn keeps the machine quiet.
    const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: true });
    const { done, events } = readDone({ run });

    assert.equal(events.length, 1, path);
    assert.equal(done.error?.code, 'internal', path);
  }
}

async function checkFloodOfLargeEventsArrives(): Promise<void> {
  const input = await readFixtureLine({ path: 'requests/require.json' });
  const run = await runWorkerProcess({ close: 'at-exit', input, shouldSwap: true });
  const { done, events } = readDone({ run });
  const progress = events.filter((event) => event.event === 'progress');
  const order = progress.map((event) => Number(event.contract));
  const expected = [...Array.from({ length: FLOOD_EVENTS }).keys()];

  assert.deepEqual(order, expected);
  assert.deepEqual(done.error, { code: 'provider', message: 'the provider [31m refused' });
}

void describe('entry', () => {
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  // Clause worker-protocol/a-job-that-fails-ends-with-done-and-ok-false-and-the-worker
  void it('a valid request ends with one done event and exit 0, and a lead job without a model key ends with no_model', async () => await checkValidRequestEndsWithOne());
  // Clause worker-protocol/a-request-carries-protocol-version-1-and-the-worker-refuses-any
  void it('a request with another protocol version ends with a protocol error', async () => await checkRequestWithAnotherProtocolVersion());
  // Clause worker-protocol/an-unknown-field-in-a-request-or-an-event-is-an-error-for-the
  void it('an invalid request ends with bad_request', async () => await checkInvalidRequestEndsWithBad());
  // Clause worker-protocol/the-cli-starts-one-worker-process-for-each-job-and-writes-one
  void it('closing standard input cancels the job through its signal', async () => await checkClosingStandardInputCancelsJob());
  void it('a handler that ignores the cancel is given up after the grace period', async () => await checkHandlerThatIgnoresCancelIs());
  // Clause worker-protocol/a-job-that-fails-ends-with-done-and-ok-false-and-the-worker
  void it('a handler that throws ends with internal, its message stripped of control characters and stack', async () => await checkHandlerThatThrowsEndsWith());
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  void it('console output goes to standard error, and a successful job ends ok', async () => await checkConsoleOutputGoesToStandard());
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  void it('a handler cannot write done itself or write an invalid event', async () => await checkHandlerCannotWriteDoneItself());
  void it('a flood of large events arrives whole and in order before done', async () => await checkFloodOfLargeEventsArrives());
});
