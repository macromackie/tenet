/** The report of a pack exam: one table per pack, then every clause that did not pass. */
import { Option } from 'effect';
import type { FailedCase, Failure } from './read-failures.mts';
import type { ContractResult, Outcome } from './types.mts';

/** Input of `renderReport`. */
type RenderReportInput = { readonly contracts: readonly ContractResult[]; readonly failures: readonly Failure[] };

const OUTCOMES = ['script', 'reading', 'failed', 'not_examined'] as const satisfies readonly Outcome[];
const HEADER = ['pack', 'contracts', 'clauses', ...OUTCOMES] as const;
const COLUMN = 14;

type RenderRowInput = { readonly cells: readonly (number | string)[] };

type RenderPackRowInput = { readonly contracts: readonly ContractResult[]; readonly pack: string };

type RenderFailureInput = { readonly failure: Failure };

type RenderCaseInput = { readonly failed: FailedCase };

/** One row of the table, each cell padded to the column width. */
function renderRow({ cells }: RenderRowInput): string {
  const padded = cells.map((cell) => String(cell).padEnd(COLUMN));

  return padded.join('').trimEnd();
}

/** The counts of one pack: contracts, clauses, and clauses by how they came out. */
function renderPackRow({ contracts, pack }: RenderPackRowInput): string {
  const own = contracts.filter((contract) => contract.contract.pack.name === pack);
  const results = own.flatMap((contract) => contract.results);
  const counts = OUTCOMES.map((outcome) => results.filter((result) => result.outcome === outcome).length);

  return renderRow({ cells: [pack, own.length, results.length, ...counts] });
}

/** The first failed case with its kind and its answers. */
function renderCase({ failed }: RenderCaseInput): string {
  const answers = failed.got.join(', ');

  return `; first failed case ${failed.name} (${failed.kind}) answered ${answers}`;
}

/** One clause that did not pass: where it is, what is wrong, and its first failed case with the three answers. */
function renderFailure({ failure }: RenderFailureInput): string {
  const where = `${failure.pack}/${failure.contract}: ${failure.clause}`;
  const described = Option.map(failure.case, (failed) => renderCase({ failed }));
  const detail = Option.getOrElse(described, () => '');

  return `- ${where}\n  ${failure.problem}${detail}`;
}

/** Renders the tables and the failures as plain text. */
export function renderReport({ contracts, failures }: RenderReportInput): string {
  const names = contracts.map((contract) => contract.contract.pack.name);
  const packNames = [...new Set(names)];
  const rows = packNames.map((pack) => renderPackRow({ contracts, pack }));
  const table = [renderRow({ cells: HEADER }), ...rows].join('\n');

  if (failures.length === 0) {
    return `${table}\n\nEvery clause passed.\n`;
  }

  const lines = failures.map((failure) => renderFailure({ failure }));

  return `${table}\n\n${String(failures.length)} clauses did not pass:\n${lines.join('\n')}\n`;
}
