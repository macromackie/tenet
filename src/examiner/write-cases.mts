/** Writes the exam cases of one clause with one examiner job. */

import { Option, Result } from 'effect';
import { type AgentFailure, type CasesFile, type Contract, isPackOwned } from '../protocol/index.mts';
import { buildCasesFile } from './build-cases-file.mts';
import { buildCasesSubmit } from './build-cases-submit.mts';
import { CASES_INSTRUCTIONS } from './cases-instructions.mts';
import { decodeCasesSubmission } from './cases-submission.mts';
import { ExaminerRefused } from './examiner-refused.mts';
import { guardRead } from './guard-read.mts';
import { runExaminerJob, type ReadSubmittedInput } from './run-examiner-job.mts';
import type { WriteCasesInput } from './types.mts';

/** Maximum model requests a cases-writing job may spend before aborting without a submission. */
const CASES_MAX_REQUESTS = 12;

/** Input of `describeGoverns`. */
type DescribeGovernsInput = { readonly contract: Contract };

/** The line that shows the contract's governs globs and what they are relative to, so a new file can match one. */
function describeGoverns({ contract }: DescribeGovernsInput): string {
  const named = Option.liftPredicate(contract.scope, (scope) => scope !== '');
  const described = Option.map(named, (scope) => `the scope ${scope}`);
  const base = Option.getOrElse(described, () => 'the project root');

  return `Governs globs, relative to ${base}: ${contract.governs.join(', ')}`;
}

/** Input of `readCasesFile`: the input of the examiner job's `readSubmitted` port. */
type ReadCasesFileInput = ReadSubmittedInput;

/**
 * Runs one examiner job that writes the cases of one clause, and returns its cases file or why the job failed.
 * The model sees the clause, the contract document, the governed files and the governs globs, and may read project files except the
 * keeper's checks and receipt. A pack contract the project has not edited ships its cases, so it is refused, as is an
 * examiner that is the keeper. An edited one is the project's own. The cases are returned, not written.
 */
export async function writeCases({ clause, contract, inspectCase, read, runAgent, settings }: WriteCasesInput): Promise<AgentFailure | CasesFile> {
  if (isPackOwned({ contract })) {
    const message = `contract ${JSON.stringify(contract.name)} comes from pack ${JSON.stringify(contract.pack)}, and a pack ships its own cases`;

    throw new ExaminerRefused({ message });
  }

  const submit = buildCasesSubmit({ clause, contract, inspectCase });
  const governs = describeGoverns({ contract });
  const guarded = guardRead({ contract, read });

  function readCasesFile({ submitted }: ReadCasesFileInput): CasesFile {
    const decoded = decodeCasesSubmission(submitted);
    const { cases } = Result.getOrThrow(decoded);

    return buildCasesFile({ cases, clause: clause.id, contract });
  }

  return await runExaminerJob({
    clause,
    contract,
    instructions: CASES_INSTRUCTIONS,
    job: `cases-${clause.id}`,
    lines: [governs],
    maxRequests: CASES_MAX_REQUESTS,
    readSubmitted: readCasesFile,
    runAgent,
    settings,
    submit,
    task: `Write the exam cases for the clause "${clause.sentence}".`,
    tools: [guarded],
  });
}
