/** Whether a receipt entry still describes the files on disk. */

import { Option } from 'effect';
import type { CheckEntry } from '../protocol/index.mts';
import type { IsCurrentInput } from './types.mts';

type HasCurrentFilesInput = { readonly check: CheckEntry; readonly files: ReadonlyMap<string, string> };

/** The check names exactly the files under `assets/checks/` on disk, each with the hash the receipt recorded. */
function hasCurrentFiles({ check, files }: HasCurrentFilesInput): boolean {
  const recorded = Object.entries(check.files);

  return recorded.length === files.size && recorded.every(([path, hash]) => files.get(path) === hash);
}

/**
 * An entry is current when its sentence hash, its checks' `files`, and its exam's `cases` hash match the files on
 * disk. `files` holds every file under `assets/checks/` on disk, so a file added, changed or removed there makes the
 * entry stale. An entry with no exam has no cases hash to match, so it is never current.
 */
export function isCurrent({ cases, entry, files, sentence }: IsCurrentInput): boolean {
  if (entry.sentence !== sentence || !entry.checks.every((check) => hasCurrentFiles({ check, files }))) {
    return false;
  }

  const recorded = Option.fromNullishOr(entry.exam?.cases);

  return Option.isSome(recorded) && Option.isSome(cases) && recorded.value === cases.value;
}
