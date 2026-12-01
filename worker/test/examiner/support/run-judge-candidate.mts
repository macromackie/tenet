/** Runs `judgeCandidate` against the fakes, for the examiner tests. */

import { Option } from 'effect';
import { judgeCandidate } from '../../../examiner/index.mts';
import type { AgentFailure, Candidate, Failure, SecondReading, Source, SuiteReport } from '../../../protocol/index.mts';
import { buildContract } from './build-contract.mts';
import { buildFakeAgent, type FakeAgent, type Turn } from './build-fake-agent.mts';
import { buildFakeRead } from './build-fake-read.mts';
import { buildSettings } from './build-settings.mts';
import { EXAMINER_MODEL, GOVERNED } from './constants.mts';

/** Input of `runJudgeCandidate`. By default the violation came from a failing check and no fixed suite is configured. */
export type RunJudgeCandidateInput = {
  readonly failure?: Failure;
  readonly source: Source;
  readonly suite?: SuiteReport;
  readonly turns: readonly Turn[];
};

/** What the job returned, and what the fake runtime saw. */
export type JudgeRun = { readonly agent: FakeAgent; readonly result: AgentFailure | SecondReading };

/** The failing check every second reading sees unless a test gives another failure. */
const FAILED_CHECK: Failure = { by: 'check', output: 'refund(150, 100) returned 150', run: ['node', '--test', 'cap.test.mjs'] };

type BuildCandidateInput = { readonly base: Candidate; readonly suite: Option.Option<SuiteReport> };

/** A candidate carries a suite report only when a fixed suite is configured. */
function buildCandidate({ base, suite }: BuildCandidateInput): Candidate {
  if (Option.isNone(suite)) {
    return base;
  }

  return { ...base, suite: suite.value };
}

/** Runs the second reader on one candidate bug of the `refunds` contract's clause with a scripted model. */
export async function runJudgeCandidate({ failure = FAILED_CHECK, source, suite, turns }: RunJudgeCandidateInput): Promise<JudgeRun> {
  const { clause, contract } = buildContract({ pack: null, source });
  const none = Option.none<AgentFailure>();
  const agent = buildFakeAgent({ failure: none, turns });
  const { read } = buildFakeRead();
  const settings = buildSettings({ examiner: EXAMINER_MODEL });
  const findings = [{ label: 'refund exceeds charge', line: 3, path: GOVERNED }];
  const configured = Option.fromUndefinedOr(suite);
  const candidate = buildCandidate({ base: { clause, contract, failures: [failure], findings }, suite: configured });
  const result = await judgeCandidate({ candidate, read, runAgent: agent.runAgent, settings });

  return { agent, result };
}
