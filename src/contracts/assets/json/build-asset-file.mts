/** Building the on-disk and display paths of a file under a contract's `assets/` folder. */
import { join } from 'node:path';
import { ASSETS_DIRECTORY } from '../constants.mts';
import type { AssetFile } from '../types.mts';

/** Input of `buildAssetFile`. */
type BuildAssetFileInput = Readonly<{
  directory: string;
  relative: string;
  root: string;
}>;

/** Builds the display path (`<directory>/assets/<relative>`) and disk path under `root`. */
export function buildAssetFile({ directory, relative, root }: BuildAssetFileInput): AssetFile {
  const shown = `${directory}/${ASSETS_DIRECTORY}/${relative}`;
  const disk = join(root, shown);

  return { disk, shown };
}
