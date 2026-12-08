/** Reading and validating `assets/notes.md` of a contract folder. */
import { Option, Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import { NOTES_FILE } from '../constants.mts';
import { buildAssetFile, readAssetText } from '../json/index.mts';
import { checkNotes } from './check-notes.mts';

/** Input of `readNotes`. */
type ReadNotesInput = Readonly<{ directory: string; root: string }>;

/** Reads and validates `assets/notes.md`, returning `Option.none()` when the file does not exist. */
export async function readNotes({
  directory,
  root,
}: ReadNotesInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: NOTES_FILE, root });
  const read = await readAssetText({ file });

  if (Result.isFailure(read)) {
    return Result.fail(read.failure);
  }

  if (Option.isSome(read.success)) {
    const checked = checkNotes({ path: file.shown, text: read.success.value });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }
  }

  return Result.succeed(read.success);
}
