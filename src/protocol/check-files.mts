/** Shared check-file constants and hash comparison for `assets/checks/` and `checks/lib/`. */

/** Shared helper folder under `assets/checks/` whose additions or edits invalidate every script check in the contract. */
export const SHARED_LIB_PREFIX = 'checks/lib/';

/** Input of `hasCurrentCheckFiles`. */
type CheckFilesCurrentInput = Readonly<{
  actualHashes: ReadonlyMap<string, string>;
  recorded: Readonly<Record<string, string>>;
}>;

/**
 * Returns true when every file recorded on a check entry still matches its hash on disk, and every shared helper
 * currently under `checks/lib/` on disk is recorded with the same hash.
 */
export function hasCurrentCheckFiles({ actualHashes, recorded }: CheckFilesCurrentInput): boolean {
  const entries = Object.entries(recorded);
  const recordedHashes = new Map(entries);

  if (!entries.every(([path, hash]) => actualHashes.get(path) === hash)) {
    return false;
  }

  for (const [path, hash] of actualHashes) {
    if (path.startsWith(SHARED_LIB_PREFIX) && recordedHashes.get(path) !== hash) {
      return false;
    }
  }

  return true;
}
