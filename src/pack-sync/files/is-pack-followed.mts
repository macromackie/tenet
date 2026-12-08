/** Telling whether a synced pack contract's `CONTRACT.md` still matches its receipt. */
import type { Receipt } from '../../protocol/index.mts';
import { hashText } from './hash-text.mts';

/** Input of `isPackFollowed`. */
type IsPackFollowedInput = { readonly document: string; readonly receipt: Receipt };

/** Tell whether `document` has the hash that `receipt.pack.document` recorded. */
export function isPackFollowed({ document, receipt }: IsPackFollowedInput): boolean {
  if (receipt.pack === undefined) {
    return false;
  }

  const digest = hashText({ text: document });

  return receipt.pack.document === digest;
}
