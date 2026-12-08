/** Cleans a list of paths and computes the maximum Unicode character width for column alignment. */
import { cleanLine, countChars } from '../../clean/index.mts';

/** Input of `cleanAlignedPaths`. */
type CleanAlignedPathsInput = { readonly paths: readonly string[] };

/** Cleaned paths together with the widest display width among them. */
type AlignedPaths = { readonly paths: readonly string[]; readonly width: number };

/** Sanitizes every path with `cleanLine` and returns them with their maximum character width. */
export function cleanAlignedPaths({ paths }: CleanAlignedPathsInput): AlignedPaths {
  const cleaned = paths.map((path) => cleanLine({ text: path }));
  const lengths = cleaned.map((path) => countChars({ text: path }));
  const width = Math.max(0, ...lengths);

  return { paths: cleaned, width };
}
