/** Rendering a `Receipt` as deterministic sorted-key JSON with a trailing newline. */
import type { Receipt } from '../../vocabulary/index.mts';
import { renderSortedJson } from '../json/index.mts';

/** Input of `renderReceipt`. */
type RenderReceiptInput = Readonly<{ receipt: Receipt }>;

/** Renders `receipt` with sorted keys, no timestamps, and a trailing newline. */
export function renderReceipt({ receipt }: RenderReceiptInput): string {
  return renderSortedJson({ value: receipt });
}
