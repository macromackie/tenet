/** The worker's side of the shared protocol fixtures. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Result, Schema } from 'effect';
import { AnyRequest, Event } from 'tenet/protocol';
import { readFixtures } from './read-fixtures.mts';

const decodeEvent = Schema.decodeUnknownResult(Event, { onExcessProperty: 'error' });
const decodeRequest = Schema.decodeUnknownResult(AnyRequest, { onExcessProperty: 'error' });
const encodeEvent = Schema.encodeUnknownResult(Event, { onExcessProperty: 'error' });
const encodeRequest = Schema.encodeUnknownResult(AnyRequest, { onExcessProperty: 'error' });

const JOBS: ReadonlySet<string> = new Set(['ask', 'check', 'examine', 'fix', 'improve', 'require', 'scan']);

async function checkEveryRequestFixtureDecodesAnd(): Promise<void> {
  const fixtures = await readFixtures({ folder: 'requests' });
  const jobs = new Set<string>();

  for (const { name, value } of fixtures) {
    const decoded = decodeRequest(value);
    const request = Result.getOrThrow(decoded);
    const encoded = encodeRequest(request);
    const json = Result.getOrThrow(encoded);

    jobs.add(request.job);
    assert.deepEqual(json, value, name);
  }

  assert.deepEqual(jobs, JOBS);
}

async function checkEveryEventFixtureLineDecodes(): Promise<void> {
  const fixtures = await readFixtures({ folder: 'events' });

  assert.ok(fixtures.length > 0);

  for (const { name, value } of fixtures) {
    const decoded = decodeEvent(value);
    const event = Result.getOrThrow(decoded);
    const encoded = encodeEvent(event);
    const json = Result.getOrThrow(encoded);

    assert.deepEqual(json, value, name);
  }
}

async function checkEveryInvalidFixtureIsRefused(): Promise<void> {
  const fixtures = await readFixtures({ folder: 'invalid' });

  assert.ok(fixtures.length > 0);

  for (const { name, value } of fixtures) {
    const decodedEvent = decodeEvent(value);
    const decodedRequest = decodeRequest(value);
    const isRefused = Result.isFailure(decodedEvent) && Result.isFailure(decodedRequest);

    assert.ok(isRefused, name);
  }
}

function checkUnknownFieldDeepInsideEvent(): void {
  const evidence = [{ extra: true, line: 1, path: 'a', text: 'b' }];
  const event = { clauses: [], contract: 'refunds', event: 'answer', evidence, text: 'yes' };
  const encoded = encodeEvent(event);
  const isRefused = Result.isFailure(encoded);

  assert.ok(isRefused);
}

void describe('fixtures', () => {
  // Clause worker-protocol/the-cli-starts-one-worker-process-for-each-job-and-writes-one
  void it('every request fixture decodes and encodes back to the same JSON value', async () => await checkEveryRequestFixtureDecodesAnd());
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  void it('every event fixture line decodes and encodes back to the same JSON value', async () => await checkEveryEventFixtureLineDecodes());
  // Clause worker-protocol/an-unknown-field-in-a-request-or-an-event-is-an-error-for-the
  // Clause worker-protocol/a-request-carries-protocol-version-1-and-the-worker-refuses-any
  void it('every invalid fixture is refused', async () => await checkEveryInvalidFixtureIsRefused());
  // Clause worker-protocol/an-unknown-field-in-a-request-or-an-event-is-an-error-for-the
  void it('an unknown field deep inside an event is refused when the worker writes it', () => checkUnknownFieldDeepInsideEvent());
});
