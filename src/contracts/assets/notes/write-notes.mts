/** Validating and writing `assets/notes.md` of a contract folder. */
import { Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import { NOTES_FILE } from '../constants.mts';
import { buildAssetFile, writeAssetText } from '../json/index.mts';
import { checkNotes } from './check-notes.mts';

/** Input of `writeNotes`. */
type WriteNotesInput = Readonly<{ directory: string; root: string; text: string }>;

/** Validates and writes `assets/notes.md` under `directory`. */
export async function writeNotes({
  directory,
  root,
  text,
}: WriteNotesInput): Promise<Result.Result<void, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: NOTES_FILE, root });
  const checked = checkNotes({ path: file.shown, text });

  if (Result.isFailure(checked)) {
    return Result.fail(checked.failure);
  }

  return await writeAssetText({ file, text });
}
