import type { CaseStatus, ExamineInput } from '../../../gate/index.mts';
import type { CheckEntry } from '../../../protocol/index.mts';
import { buildTableRunner, type ResultRows } from './build-table-runner.mts';
import { buildTestContract } from './build-test-contract.mts';
import { CLAUSE, REFUNDS_CASES } from './refunds-project.mts';

/** Input of a red team exam: the fake runner's rows, and any field of the exam to replace. */
export type BuildGateExamInput = Readonly<{ overrides?: Partial<ExamineInput>; rows: ResultRows }>;

/** Every case applies and changes something. */
async function inspectApplies(): Promise<CaseStatus> {
  return await Promise.resolve('applies');
}

/** The exam of the refunds clause on its three cases, with one candidate check per row, `node <row name>`. */
export function buildGateExam({ overrides = {}, rows }: BuildGateExamInput): ExamineInput {
  const checks = Object.keys(rows).map((name): CheckEntry => ({ files: { [`checks/${name}`]: `blake3:${name}` }, run: ['node', name] }));

  return {
    cases: { cases: REFUNDS_CASES, clause: CLAUSE, schema: 'tenet.cases/1' },
    casesHash: 'blake3:cases',
    checks,
    clause: CLAUSE,
    contract: buildTestContract({ checks: {}, scope: '' }),
    inspectCase: inspectApplies,
    models: { examiner: 'examiner/large', keeper: 'keeper/small' },
    root: '/project',
    runChecks: buildTableRunner({ rows }),
    sentence: 'blake3:sentence',
    ...overrides,
  };
}
