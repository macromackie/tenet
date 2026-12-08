/** Reading an optional UTF-8 text file under a contract's `assets/` folder. */
import type { Option, Result } from 'effect';
import { type ContractProblem, readOptionalText } from '../../vocabulary/index.mts';
import type { AssetFile } from '../types.mts';

/** Input of `readAssetText`. */
type ReadAssetTextInput = Readonly<{ file: AssetFile }>;

/** Reads `file` as UTF-8, returning `Option.none()` when the file does not exist. */
export async function readAssetText({
  file,
}: ReadAssetTextInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  return await readOptionalText({ disk: file.disk, path: file.shown });
}
