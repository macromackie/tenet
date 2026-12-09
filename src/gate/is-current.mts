/** Whether a receipt entry still describes the files on disk. */

import { Option } from 'effect';
import { hasCurrentCheckFiles } from '../protocol/index.mts';
import type { IsCurrentInput } from './types.mts';

/**
 * An entry is current when its sentence hash, its checks' recorded `files` (and any shared `checks/lib/` helpers),
 * and its exam's `cases` hash match the files on disk. Unrelated sibling check files added under `assets/checks/` do
 * not invalidate this entry. An entry with no exam has no cases hash to match, so it is never current.
 */
export function isCurrent({ cases, entry, files, sentence }: IsCurrentInput): boolean {
  const checksCurrent = entry.checks.every((check) => hasCurrentCheckFiles({ actualHashes: files, recorded: check.files }));

  if (entry.sentence !== sentence || !checksCurrent) {
    return false;
  }

  const recorded = Option.fromNullishOr(entry.exam?.cases);

  return Option.isSome(recorded) && Option.isSome(cases) && recorded.value === cases.value;
}
