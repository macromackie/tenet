import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/** Input of a byte hash. */
type HashBytesInput = Readonly<{ bytes: Uint8Array }>;

/** Hash bytes as the contract format does: BLAKE3 over the bytes as they are, written as `blake3:<hex>`. */
export function hashBytes({ bytes }: HashBytesInput): string {
  const digest = blake3(bytes);

  return `blake3:${bytesToHex(digest)}`;
}
