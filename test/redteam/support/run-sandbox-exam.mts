import type { Examined } from 'tenet/gate';
import type { CheckEntry } from 'tenet/protocol';
import { runGateExam } from '../../gate/index.mts';
import { buildGateExam } from './build-gate-exam.mts';
import { buildRealRunChecks } from './build-real-run-checks.mts';
import { buildTestContract } from './build-test-contract.mts';
import { CLAUSE } from './refunds-project.mts';

/** Input of an exam run on a real project in the real sandbox. */
type RunSandboxExamInput = Readonly<{ checks: readonly CheckEntry[]; root: string }>;

/** Examine the refunds clause on its three cases in a real project: candidate checks run in the sandbox on each view. */
export async function runSandboxExam({ checks, root }: RunSandboxExamInput): Promise<Examined> {
  const contract = buildTestContract({ checks: {}, scope: '' });
  const runChecks = buildRealRunChecks({ clause: CLAUSE, contract });

  const input = buildGateExam({ overrides: { checks, contract, root, runChecks }, rows: {} });

  return await runGateExam(input);
}
