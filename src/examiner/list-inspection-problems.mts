/** The problems of a set of cases that only the project can show. */

import type { Case } from '../protocol/index.mts';
import type { CaseStatus, InspectCase } from './types.mts';

/** Input of `listInspectionProblems`. */
type ListInspectionProblemsInput = { readonly cases: readonly Case[]; readonly inspectCase: InspectCase };

/** The kinds whose edits must change the code. */
const CHANGING_KINDS: ReadonlySet<Case['kind']> = new Set(['bug', 'rewrite']);

type ReadProblemInput = { readonly case: Case; readonly status: CaseStatus };

/** A bug or a rewrite whose edits change no file plants nothing. `edits: []` is the code as it is, which is allowed. */
function readProblem({ case: exam, status }: ReadProblemInput): readonly string[] {
  const label = `case "${exam.name}"`;
  const edits = exam.edits ?? [];

  if (status === 'stale') {
    return [
      `${label}: its edits do not apply to the code today; copy each find text exactly from the file as the read tool shows it, and set line or occurrence when it appears more than once; use an empty find only to add a file that does not exist yet, in a folder where code lives`,
    ];
  }

  const mustChange = CHANGING_KINDS.has(exam.kind) && edits.length > 0;

  if (status === 'unchanged' && mustChange) {
    return [`${label}: its edits leave every file unchanged; a ${exam.kind} must change the code`];
  }

  return [];
}

/**
 * Asks the project about every case and lists the problems: a case whose edits do not apply, and a bug or rewrite
 * whose edits change nothing. An empty list means the cases are accepted.
 */
export async function listInspectionProblems({ cases, inspectCase }: ListInspectionProblemsInput): Promise<readonly string[]> {
  const problems: string[] = [];

  for (const exam of cases) {
    // oxlint-disable-next-line no-await-in-loop -- Cases are inspected one at a time, so the project is copied for one case at a time.
    const status = await inspectCase({ case: exam });

    const found = readProblem({ case: exam, status });

    problems.push(...found);
  }

  return problems;
}
