/** The submit tool of the case writer, which accepts only cases the gate can use. */

import { Result } from 'effect';
import type { Clause, Contract, Tool } from '../protocol/index.mts';
import { buildCasesFile } from './build-cases-file.mts';
import { CASES_PARAMETERS, CASES_TOOL, decodeCasesSubmission, type SubmittedCase } from './cases-submission.mts';
import { listCaseProblems } from './list-case-problems.mts';
import { listInspectionProblems } from './list-inspection-problems.mts';
import { buildRejection } from './tool-refused.mts';
import type { InspectCase } from './types.mts';

/** Input of `buildCasesSubmit`. */
type BuildCasesSubmitInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly inspectCase: InspectCase;
};

type ExecuteInput = { readonly arguments: unknown };

type ReadCasesInput = { readonly contract: Contract; readonly toolArguments: unknown };

/** Decodes the submitted cases and refuses them when any rule that needs no project is broken. */
function readCases({ toolArguments, contract }: ReadCasesInput): readonly SubmittedCase[] {
  const decoded = decodeCasesSubmission(toolArguments);

  if (Result.isFailure(decoded)) {
    throw buildRejection({ problems: [decoded.failure.message], tool: CASES_TOOL });
  }

  const { cases } = decoded.success;
  const problems = listCaseProblems({ cases, contract });

  if (problems.length > 0) {
    throw buildRejection({ problems, tool: CASES_TOOL });
  }

  return cases;
}

/**
 * Builds the `submit_cases` tool. Its call is refused, with every problem named, when the arguments do not decode,
 * when a rule of the cases is broken, or when the project shows a case stale or a bug or rewrite that changes nothing.
 */
export function buildCasesSubmit({ clause, contract, inspectCase }: BuildCasesSubmitInput): Tool {
  async function execute({ arguments: toolArguments }: ExecuteInput): Promise<unknown> {
    const cases = readCases({ contract, toolArguments });
    const file = buildCasesFile({ cases, clause: clause.id, contract });
    const inspected = await listInspectionProblems({ cases: file.cases, inspectCase });

    if (inspected.length > 0) {
      throw buildRejection({ problems: inspected, tool: CASES_TOOL });
    }

    const names = file.cases.map((exam) => exam.name).join(', ');

    return `accepted the cases ${names}`;
  }

  return {
    description: 'Submit every case of the exam for this clause. A refused call says what to fix.',
    execute,
    name: CASES_TOOL,
    parameters: CASES_PARAMETERS,
  };
}
