/**
 * The real worker on a `fix` job, replayed from a recording of one live run, with the network unreachable. A discount
 * that lost its clamp makes a cart total negative. The lead's patch restores the clamp and the keeper of the patched
 * file accepts it. A keeper that judges a patch has no `write` tool, so no check changes and nothing is examined.
 */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import type { Event } from 'tenet/protocol';
import type { CheckedRun } from './read-done.mts';
import { replayRecordedJob } from './replay-recorded-job.mts';

/** The event kinds the order names as they are. */
const ORDERED_KINDS: ReadonlySet<string> = new Set(['done', 'patch']);

/** Each event's kind, with the contract of a receipt and the writer's contract folder of a check write. */
function readOrder(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event === 'receipt') {
      return [`receipt ${event.contract}`];
    }

    if (event.event === 'wrote' && event.path.includes('/assets/checks/')) {
      return [`checks ${event.path.split('/assets/')[0] ?? ''}`];
    }

    if (ORDERED_KINDS.has(event.event)) {
      return [event.event];
    }

    return [];
  });
}

/** The event as a patch, none for any other kind. */
function listPatch(event: Event): readonly Extract<Event, { readonly event: 'patch' }>[] {
  if (event.event !== 'patch') {
    return [];
  }

  return [event];
}

/** Input of `summarizeRun`. */
type SummarizeRunInput = CheckedRun;

/** The run's patches, whether it ended `ok`, and its order of patch, receipt, check write and done events. */
function summarizeRun({ done, events }: SummarizeRunInput): Readonly<Record<string, unknown>> {
  const patches = events.flatMap((event) => listPatch(event));
  const order = readOrder(events);
  const acceptedBy = patches.map((patch) => patch.accepted_by);
  const fixes = patches.map((patch) => patch.fixes);

  return { acceptedBy, fixes, ok: done.ok, order };
}

async function checkRecordedFixJobReplaysWith(context: TestContext): Promise<void> {
  // The recorded run: the project files before the fix, the agent recordings, and the contracts and targets.
  const { done, events } = await replayRecordedJob({ budget: 0.3, context, job: 'fix' });

  const summary = summarizeRun({ done, events });

  assert.deepEqual(
    summary,
    { acceptedBy: [['price-discount', 'cart-total']], fixes: [[{ clause: 'a-cart-total-is-never-negative', contract: 'cart-total' }]], ok: true, order: ['patch', 'done'] },
  );
}

void describe('fix replay', () => {
  // Clause lead/a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract-holding-and
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  // Clause keepers/a-keeper-writes-only-under-assets-checks-and-assets-notes-md-of (a keeper judging a patch writes nothing)
  void it('a recorded fix job replays with no network: one patch, no check write and no exam', async (context) => await checkRecordedFixJobReplaysWith(context));
});
