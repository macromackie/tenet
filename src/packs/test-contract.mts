/** The offline self-test of one pack contract: every script exam again for real, and every shipped entry current. */
import { Option } from 'effect';
import type { Limiter } from '../agent/index.mts';
import type { ReceiptEntry } from '../protocol/index.mts';
import { gradeInUnits } from './grade-in-units.mts';
import { readShippedResults } from './read-shipped-results.mts';
import { renderCanonical } from './render-canonical.mts';
import type { ClauseResult, ContractResult, PackContract } from './types.mts';

/** Input of `testContract`. */
type TestContractInput = {
  readonly contract: PackContract;
  readonly keeper: string;
  readonly limiter: Limiter;
};

type CompareEntryInput = { readonly again: Option.Option<ReceiptEntry>; readonly result: ClauseResult };

type UpdateScriptKeeperInput = { readonly again: ReceiptEntry; readonly shipped: Option.Option<ReceiptEntry> };

/** Script exams run offline without calling a model, so keep the shipped `exam.keeper` before comparing. */
function updateScriptKeeper({ again, shipped }: UpdateScriptKeeperInput): ReceiptEntry {
  const shippedKeeper = Option.flatMap(shipped, (entry) => Option.fromUndefinedOr(entry.exam?.keeper));

  if (again.exam === undefined || Option.isNone(shippedKeeper)) {
    return again;
  }

  return { ...again, exam: { ...again.exam, keeper: shippedKeeper.value } };
}

/** A script clause whose exam, run again, gives an entry other than the shipped one has a problem. */
function compareEntry({ again, result }: CompareEntryInput): ClauseResult {
  if (Option.isNone(again) || Option.isSome(result.problem)) {
    return result;
  }

  const rendered = Option.map(result.entry, (entry) => renderCanonical(entry));
  const shipped = Option.getOrElse(rendered, () => '');
  const updated = updateScriptKeeper({ again: again.value, shipped: result.entry });

  if (shipped === renderCanonical(updated)) {
    return result;
  }

  return { ...result, entry: again, outcome: 'failed', problem: Option.some('its script exam, run again, does not give the shipped entry') };
}

/**
 * Reads every shipped entry against a fresh sync, runs the exam of every script clause again in the sandbox with no
 * model, and compares. A clause passes when its entry is current, its exam passed, and a script exam gives the same
 * entry again.
 */
export async function testContract({ contract, keeper, limiter }: TestContractInput): Promise<ContractResult> {
  const shipped = await readShippedResults({ contract });
  const ids = contract.clauses.filter((clause) => Option.isSome(clause.check)).map((clause) => clause.id);
  const again = await gradeInUnits({ contract, ids, keeper, limiter, way: { kind: 'script' } });

  const results = shipped.map((result) => {
    const found = again.get(result.clause.id);
    const entry = Option.fromUndefinedOr(found);

    return compareEntry({ again: entry, result });
  });

  return { contract, results };
}
