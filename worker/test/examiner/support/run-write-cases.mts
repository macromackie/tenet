/** Runs `writeCases` against the fakes, for the examiner tests. */

import { Option } from 'effect';
import { writeCases, type CaseStatus } from '../../../examiner/index.mts';
import type { AgentFailure, CasesFile, Contract } from '../../../protocol/index.mts';
import { buildContract } from './build-contract.mts';
import { buildFakeAgent, type FakeAgent, type Turn } from './build-fake-agent.mts';
import { buildFakeRead, type FakeRead } from './build-fake-read.mts';
import { buildInspectCase, type FakeInspect } from './build-inspect-case.mts';
import { buildSettings } from './build-settings.mts';
import { EXAMINER_MODEL } from './constants.mts';

/**
 * Input of `runWriteCases`. By default the contract has no pack and every case with edits applies. With `edited` the
 * project changed the contract's document after the pack shipped it.
 */
export type RunWriteCasesInput = {
  readonly examiner?: string;
  readonly failure?: AgentFailure;
  readonly isEdited?: boolean;
  readonly pack?: Contract['pack'];
  readonly statuses?: Readonly<Record<string, CaseStatus>>;
  readonly turns: readonly Turn[];
};

/** What the job returned, and what each fake saw. */
export type WriteCasesRun = {
  readonly agent: FakeAgent;
  readonly inspect: FakeInspect;
  readonly read: FakeRead;
  readonly result: AgentFailure | CasesFile;
};

/** Runs the case writer on the `refunds` contract's one clause with a scripted model. */
export async function runWriteCases(input: RunWriteCasesInput): Promise<WriteCasesRun> {
  const { isEdited = false, examiner = EXAMINER_MODEL, pack = null, statuses = {}, turns } = input;
  const { clause, contract } = buildContract({ isEdited, pack, source: { from: 'the doc comment on `refund()`', type: 'derived' } });
  const failure = Option.fromUndefinedOr(input.failure);
  const agent = buildFakeAgent({ failure, turns });
  const read = buildFakeRead();
  const inspect = buildInspectCase({ statuses });
  const settings = buildSettings({ examiner });

  const result = await writeCases({
    clause,
    contract,
    inspectCase: inspect.inspectCase,
    read: read.read,
    runAgent: agent.runAgent,
    settings,
  });

  return { agent, inspect, read, result };
}
