/**
 * The real worker on an `examine` job, replayed from a recording of one live run, with the network unreachable. A
 * clause with a check script passes its exam by script. A clause with no check passes by reading. The keeper's
 * readings during the gate have no `write` tool, so no check changes and no clause is examined twice.
 */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import type { Event } from '../../protocol/index.mts';
import { replayRecordedJob } from './replay-recorded-job.mts';

/** Each receipt as its clause, whether it passed and what settled it, and each check write as `checks`. */
function readOrder(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event === 'receipt') {
      return [`${event.clause} ${String(event.entry.exam?.passed)} ${event.entry.settled_by}`];
    }

    if (event.event === 'wrote' && event.path.includes('/assets/checks/')) {
      return ['checks'];
    }

    return [];
  });
}

async function checkRecordedExamineJobReplaysWith(context: TestContext): Promise<void> {
  // The recorded run: the project files before the exam, the agent recordings, and the contract and clauses.
  const { done, events } = await replayRecordedJob({ budget: 0.4, context, job: 'examine' });
  const order = readOrder(events);

  assert.deepEqual(
    { ok: done.ok, order },
    {
      ok: true,
      order: ['refunding-an-empty-batch-returns-an-empty-list true script', 'a-refund-is-never-larger-than-the-amount-that-was-charged true reading'],
    },
  );
}

void describe('examine replay', () => {
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  // Clause keepers/a-keeper-writes-only-under-assets-checks-and-assets-notes-md-of (a reading in the gate writes nothing)
  void it('a recorded examine job replays with no network: both clauses pass, each once, and the gate\'s readings write no check', async (context) => await checkRecordedExamineJobReplaysWith(context));
});
