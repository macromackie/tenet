/** Telling a synced pack contract that sync still owns from one the project edited. */
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { Contract } from './contract/index.mts';

/** Input of `isPackOwned`. */
type IsPackOwnedInput = { readonly contract: Contract };

/**
 * A pack contract whose `CONTRACT.md` is the one the pack shipped, as its receipt records. Sync owns its checks, cases
 * and receipt, so no keeper writes its checks and no scan examines it. An edited copy is the project's own.
 */
export function isPackOwned({ contract }: IsPackOwnedInput): boolean {
  const shipped = contract.receipt?.pack?.document;
  const encoder = new TextEncoder();
  const bytes = encoder.encode(contract.document);
  const hash = blake3(bytes);

  return contract.pack !== null && shipped === `blake3:${bytesToHex(hash)}`;
}
