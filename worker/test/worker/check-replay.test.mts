/**
 * The real worker on a `check` job, replayed from a recording of one live run, with the network unreachable. The run
 * covers a clause settled by its check script and a clause settled by reading: a keeper `check` job finds the
 * reading clause violated, and the second reader confirms it.
 */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Result, Schema } from 'effect';
import { Contract, type Event, ReceiptEntry, type Request } from '../../protocol/index.mts';
import { buildCheckRequest, SETTINGS } from '../jobs/index.mts';
import { readFixture } from './read-fixture.mts';
import { MODELS, openReplay } from './replay-fixture.mts';
import { replayRequest } from './replay-request.mts';

/** The recorded run: the project files, the agent recordings, the contract and the receipt the exam left. */
const FIXTURE = join(import.meta.dirname, 'fixtures/check-replay');

const Entries = Schema.Record(Schema.String, ReceiptEntry);
const decodeContract = Schema.decodeUnknownResult(Contract, { onExcessProperty: 'error' });
const decodeEntries = Schema.decodeUnknownResult(Entries, { onExcessProperty: 'error' });

/** The clause id, state and decider of every `clause` event. */
function readVerdicts(events: readonly Event[]): readonly (readonly string[])[] {
  return events.flatMap((event) => {
    if (event.event !== 'clause') {
      return [];
    }

    return [[event.clause, event.state, event.by]];
  });
}

/** Input of `buildReplayRequest`. */
type BuildReplayRequestInput = { readonly project: string };

/** The `check` request of the recorded run, on the contract with the receipt its exam left. */
async function buildReplayRequest({ project }: BuildReplayRequestInput): Promise<Request<'check'>> {
  const contractJson = await readFixture({ fixture: FIXTURE, name: 'contract.json' });
  const entriesJson = await readFixture({ fixture: FIXTURE, name: 'entries.json' });
  const contractDecoded = decodeContract(contractJson);
  const entriesDecoded = decodeEntries(entriesJson);
  const contract = Result.getOrThrow(contractDecoded);
  const clauses = Result.getOrThrow(entriesDecoded);
  const receipt = { clauses, contract: 'refunds', schema: 'tenet.receipt/1' } as const;
  const ids = ['refunding-an-empty-batch-returns-an-empty-list', 'a-refund-is-never-larger-than-the-amount-that-was-charged'];

  return buildCheckRequest({ contracts: [{ ...contract, receipt }], payload: { base: null, changed: [], clauses: { refunds: ids } }, root: project, settings: { ...SETTINGS, models: MODELS } });
}

async function checkRecordedCheckJobReplaysWith(context: TestContext): Promise<void> {
  const { project, replay } = await openReplay({ context, fixture: FIXTURE });
  const request = await buildReplayRequest({ project });
  const { done, events } = await replayRequest({ replay, request });
  const seen = { ok: done.ok, verdicts: readVerdicts(events) };

  assert.deepEqual(seen, {
    ok: true,
    verdicts: [
      ['refunding-an-empty-batch-returns-an-empty-list', 'holds', 'script'],
      ['a-refund-is-never-larger-than-the-amount-that-was-charged', 'violated', 'second_reader'],
    ],
  });
}

void describe('check replay', () => {
  // Clause clause-state/a-clause-settled-by-reading-is-decided-by-its-keeper-and-a
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  void it('a recorded check job replays with no network: the script holds and the second reader confirms the violation', async (context) => await checkRecordedCheckJobReplaysWith(context));
});
