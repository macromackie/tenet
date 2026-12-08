/** Applying non-overlapping text range splices to a document from end to start. */
import type { TextSplice } from '../types.mts';

/** Input of `applySplices`. */
type ApplySplicesInput = Readonly<{ splices: readonly TextSplice[]; text: string }>;

/** Applies `splices` in descending start-offset order and returns the resulting string. */
export function applySplices({ splices, text }: ApplySplicesInput): string {
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const ordered = splices.toSorted((left, right) => right.start - left.start);
  let edited = text;

  for (const splice of ordered) {
    const before = edited.slice(0, splice.start);
    const after = edited.slice(splice.end);

    edited = `${before}${splice.text}${after}`;
  }

  return edited;
}
