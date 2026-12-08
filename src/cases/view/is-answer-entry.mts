import { CONTRACTS_DIRECTORY } from '../folders/index.mts';
import type { SkipEntryInput } from './view-types.mts';

const ASSETS_DIRECTORY = 'assets';
const ANSWER_ENTRIES: ReadonlySet<string> = new Set(['cases', 'receipt.json']);
const ANSWER_DEPTH = 4;

/** Input of `isAnswerEntry`: the input of the `IsSkipped` rule it serves. */
type IsAnswerEntryInput = SkipEntryInput;

/**
 * Says whether an entry holds an exam's expected answers: a contract's `assets/cases/` or `assets/receipt.json`,
 * wherever the contract folder lies. No view holds them, because a check that could read them could answer from them.
 */
export function isAnswerEntry({ path }: IsAnswerEntryInput): boolean {
  const segments = path.split('/');
  const [contracts, , assets, entry = ''] = segments.slice(-ANSWER_DEPTH);
  const isInAssets = contracts === CONTRACTS_DIRECTORY && assets === ASSETS_DIRECTORY;

  return segments.length >= ANSWER_DEPTH && isInAssets && ANSWER_ENTRIES.has(entry);
}
