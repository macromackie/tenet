/** Turns the cases a model submitted into the cases file of one clause. */

import type { Case, CasesFile, Contract, Edit } from '../protocol/index.mts';
import type { SubmittedCase } from './cases-submission.mts';

/** Input of `buildCasesFile`. Edit paths in `cases` are relative to the project root and lie inside the scope. */
type BuildCasesFileInput = {
  readonly cases: readonly SubmittedCase[];
  readonly clause: string;
  readonly contract: Contract;
};

/** The answer each kind of case expects: a bug is violated, and every other kind holds. */
const EXPECTED = { bug: 'violated', fix: 'holds', good: 'holds', rewrite: 'holds' } as const satisfies Readonly<Record<Case['kind'], Case['expected']>>;

type ConvertEditInput = { readonly edit: Edit; readonly scope: string };

type ConvertCaseInput = { readonly exam: SubmittedCase; readonly scope: string };

/** A case file's edit paths are relative to the contract's scope, and the model writes them from the project root. */
function convertEdit({ edit, scope }: ConvertEditInput): Edit {
  if (scope === '') {
    return edit;
  }

  const prefix = `${scope}/`;

  return { ...edit, path: edit.path.slice(prefix.length) };
}

function convertCase({ exam, scope }: ConvertCaseInput): Case {
  const edits = exam.edits.map((edit) => convertEdit({ edit, scope }));

  return { edits, expected: EXPECTED[exam.kind], kind: exam.kind, name: exam.name, why: exam.why.trim() };
}

/** Builds the `tenet.cases/1` file of one clause, with each expected answer set by the case's kind. */
export function buildCasesFile({ cases, clause, contract }: BuildCasesFileInput): CasesFile {
  const built = cases.map((exam) => convertCase({ exam, scope: contract.scope }));

  return { cases: built, clause, schema: 'tenet.cases/1' };
}
