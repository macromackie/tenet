/** Looks up a `ClauseReport` by contract name and clause id inside a `Report`. */
import { Option } from 'effect';
import type { ClauseReport, Report } from '../../model/index.mts';

/** Input of `findClause`. */
type FindClauseInput = {
  readonly contract: string;
  readonly id: string;
  readonly report: Report;
};

/** Finds the first clause matching `contract` and `id` in `report`, if present. */
export function findClause({ contract, id, report }: FindClauseInput): Option.Option<ClauseReport> {
  for (const candidate of report.contracts) {
    if (candidate.name !== contract) {
      continue;
    }

    const found = candidate.clauses.find((clause) => clause.id === id);

    if (found !== undefined) {
      return Option.some(found);
    }
  }

  return Option.none();
}
