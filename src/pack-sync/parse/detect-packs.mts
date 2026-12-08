/** Detecting which packs apply to a project's file inventory. */
import { isGoverned } from '../../protocol/index.mts';
import type { Pack } from '../types.mts';

/** Input of `detectPacks`. */
type DetectPacksInput = { readonly files: readonly string[]; readonly packs: readonly Pack[] };

type ApplicableInput = { readonly files: readonly string[]; readonly pack: Pack };

/** Tell whether `pack`'s `detect` globs match at least one file in `files`. */
function isPackApplicable({ files, pack }: ApplicableInput): boolean {
  return files.some((file) => isGoverned({ governs: pack.detect, path: file }));
}

/** Return the `<name>@<version>` references of every pack that applies to `files`. */
export function detectPacks({ files, packs }: DetectPacksInput): readonly string[] {
  const matched = packs.filter((pack) => isPackApplicable({ files, pack }));

  return matched.map((pack) => `${pack.name}@${pack.version}`);
}
