/** How one clause came out, from its newest receipt entry. */
import { Option } from 'effect';
import type { ReceiptEntry } from '../protocol/index.mts';
import type { ClauseResult, PackClause } from './types.mts';

/** Input of `readClauseResult`. `isCurrent` says whether the entry still matches the synced files. */
type ReadClauseResultInput = {
  readonly clause: PackClause;
  readonly entry: Option.Option<ReceiptEntry>;
  readonly isCurrent: boolean;
};

/** A clause with no current entry is not examined. One whose exam failed is failed. Otherwise it is settled. */
export function readClauseResult({ clause, entry, isCurrent }: ReadClauseResultInput): ClauseResult {
  if (Option.isNone(entry)) {
    return { clause, entry, outcome: 'not_examined', problem: Option.some('it has no receipt entry') };
  }

  if (!isCurrent) {
    return { clause, entry, outcome: 'not_examined', problem: Option.some('its receipt entry is not current') };
  }

  const settled = entry.value.settled_by;

  if (entry.value.exam?.passed !== true || settled === 'none') {
    return { clause, entry, outcome: 'failed', problem: Option.some('its keeper failed the exam') };
  }

  return { clause, entry, outcome: settled, problem: Option.none() };
}
