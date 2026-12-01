/** Builds the input of one exam for gate tests, with fakes for every port. */

import type { CaseStatus, ExamineInput } from '../../../gate/index.mts';
import { buildBlindCase, type Tree } from '../../../protocol/index.mts';
import { buildCheck } from './build-check.mts';
import { buildContract } from './build-contract.mts';
import { buildFakeRunChecks, type ResultTable } from './build-fake-run-checks.mts';
import { buildStandardCases } from './build-standard-cases.mts';
import { CASE_NAMES } from './case-names.mts';
import { CLAUSE } from './constants.mts';

/** Input of `buildExam`. `overrides` replaces any field of the exam. */
export type BuildExamInput = { readonly overrides?: Partial<ExamineInput>; readonly table: ResultTable };

/** The exam's input and every tree its fake runner has received so far. */
export type BuiltExam = { readonly input: ExamineInput; readonly runnerTrees: readonly Tree[] };

/** Every case applies and changes something. */
async function inspectCase(): Promise<CaseStatus> {
  return await Promise.resolve('applies');
}

/**
 * An exam of the refunds clause with the standard cases, one candidate check per table row, distinct models, cases
 * that all apply, no reading and no fixed suite. The fakes find each case of the exam by what it changes.
 */
export function buildExam({ overrides = {}, table }: BuildExamInput): BuiltExam {
  const cases = buildStandardCases();
  const checks = [...table.keys()].map((name) => buildCheck({ name }));
  const { runChecks, trees } = buildFakeRunChecks({ table });
  const contract = buildContract({ pack: null });

  const input: ExamineInput = {
    cases: { cases, clause: CLAUSE, schema: 'tenet.cases/1' },
    casesHash: 'blake3:cases',
    checks,
    clause: CLAUSE,
    contract,
    inspectCase,
    models: { examiner: 'examiner/large', keeper: 'keeper/small' },
    root: '/project',
    runChecks,
    sentence: 'blake3:sentence',
    ...overrides,
  };

  for (const exam of input.cases.cases) {
    const blind = buildBlindCase({ case: exam });
    const key = JSON.stringify(blind);

    CASE_NAMES.set(key, exam.name);
  }

  return { input, runnerTrees: trees };
}
