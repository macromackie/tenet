/** Hashing UTF-8 text as `blake3:<hex>`. */
import { hashBytes } from '../../cases/index.mts';

const ENCODER = new TextEncoder();

/** Input of `hashText`. */
type HashTextInput = { readonly text: string };

/** Hash UTF-8 text as `blake3:<hex>`. */
export function hashText({ text }: HashTextInput): string {
  const bytes = ENCODER.encode(text);

  return hashBytes({ bytes });
}
