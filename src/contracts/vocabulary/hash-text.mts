/** Hashing UTF-8 strings with BLAKE3. */
import { Buffer } from 'node:buffer';
import { hashBytes } from '../../cases/index.mts';

/** Input of `hashText`. */
type HashTextInput = Readonly<{ text: string }>;

/** Hashes a UTF-8 string as BLAKE3 over its bytes, written as `blake3:<hex>`. */
export function hashText({ text }: HashTextInput): string {
  const bytes = Buffer.from(text, 'utf-8');

  return hashBytes({ bytes });
}
