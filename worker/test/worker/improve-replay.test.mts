/**
 * The real worker on an `improve` job, replayed from a recording of one live run, with the network unreachable. A
 * clamp whose doc keeps `high` in the range returns `high - 1` at the top. The lead writes three clean versions without
 * the body, the sandbox compares them with the original, and the inputs where they agree and the original differs make
 * a candidate the lead ties to a clause. The second reader confirms it with the clauses the checks found violated, and
 * one kept patch fixes them all.
 */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import type { Event } from '../../protocol/index.mts';
import { replayRecordedJob } from './replay-recorded-job.mts';

/** The clause the shadow candidate is reported against, which the doc's "`high` included" states. */
const UNCHANGED = 'clamp-value-low-high-returns-value-unchanged-whenever-low-value';

/** The event as a patch's fixed clauses, none for any other kind. */
function listFixed(event: Event): readonly string[] {
  if (event.event !== 'patch') {
    return [];
  }

  return event.fixes.map((fix) => fix.clause);
}

async function checkRecordedImproveRoundReplaysWith(context: TestContext): Promise<void> {
  // The recorded run: the project files after `scan`, the agent recordings, and the contract and paths.
  const { done, events } = await replayRecordedJob({ budget: 1, context, job: 'improve' });
  const shown = JSON.stringify(events);
  const fixed = events.flatMap((event) => listFixed(event));
  const byShadowAndCheck = fixed.filter((clause) => clause === UNCHANGED);
  const funnel = events.find((event) => event.event === 'funnel');

  assert.match(shown, /"text":"3 clean versions of clamp in src\/clamp\.mjs, \d+ inputs compared in the sandbox, 0 where the clean versions disagreed and were dropped, 1 candidate, reported against clamp-value-low-high-returns-value-unchanged-whenever-low-value"/v);
  assert.deepEqual([done.ok, fixed.length, byShadowAndCheck.length], [true, 4, 1]);
  assert.deepEqual(funnel, { bugs_confirmed: 4, candidates: 4, clauses_passed: 5, event: 'funnel', fixes_kept: 1, pieces_visited: 1 });
}

void describe('improve replay', () => {
  // Clause lead/a-shadow-rewrite-is-written-without-the-original-body
  // Clause lead/tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its
  // Clause lead/a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and
  void it('a recorded improve round replays with no network: a shadow finds the planted bug and one patch fixes it', async (context) => await checkRecordedImproveRoundReplaysWith(context));
});
