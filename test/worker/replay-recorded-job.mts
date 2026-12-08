/** Running the real worker on a recorded live run's request, served from its recordings with the network unreachable. */
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { Result, Schema } from 'effect';
import { AnyRequest, type Job } from 'tenet/protocol';
import { SETTINGS } from '../jobs/index.mts';
import type { CheckedRun } from './read-done.mts';
import { readFixture } from './read-fixture.mts';
import { MODELS, openReplay } from './replay-fixture.mts';
import { replayRequest } from './replay-request.mts';

/** The recorded request's own fields: its contracts and its payload, checked when the whole request is decoded. */
const Contracts = Schema.Array(Schema.Unknown);
const Given = Schema.Struct({ contracts: Contracts, payload: Schema.Unknown });
const decodeGiven = Schema.decodeUnknownResult(Given, { onExcessProperty: 'error' });
const decodeRequest = Schema.decodeUnknownResult(AnyRequest, { onExcessProperty: 'error' });

/**
 * Input of `replayRecordedJob`. `budget` is the live run's budget in dollars. The recorded run of `job` is in
 * `fixtures/<job>-replay`, which holds `project.json`, `recordings.json` and `request.json`.
 */
type ReplayRecordedJobInput = { readonly budget: number; readonly context: TestContext; readonly job: Job };

/** The events and the `done` of the worker replaying the recorded job on the recorded project. */
export async function replayRecordedJob({ budget, context, job }: ReplayRecordedJobInput): Promise<CheckedRun> {
  const fixture = join(import.meta.dirname, 'fixtures', `${job}-replay`);
  const { project, replay } = await openReplay({ context, fixture });
  const recorded = await readFixture({ fixture, name: 'request.json' });
  const given = decodeGiven(recorded);
  const fields = { ...Result.getOrThrow(given), job, protocol: 1, root: project, settings: { ...SETTINGS, budget_usd: budget, models: MODELS }, state_dir: join(project, '.tenet') };
  const decoded = decodeRequest(fields);
  const request = Result.getOrThrow(decoded);

  return await replayRequest({ replay, request });
}
