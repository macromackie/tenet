/** The id of a question, as the contract format and the Rust `question_id` define it. */
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/** The id keeps this many hex characters of the hash. */
const ID_HEX_CHARS = 8;

/** Input of `deriveQuestionId`. */
type DeriveQuestionIdInput = { readonly clause?: string; readonly kind: string; readonly text: string };

/** `q-` and the first 8 hex characters of BLAKE3 over the UTF-8 bytes of kind, NUL, clause (or empty), NUL, text. */
export function deriveQuestionId({ clause = '', kind, text }: DeriveQuestionIdInput): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(`${kind}\0${clause}\0${text}`);
  const hash = blake3(bytes);
  const hex = bytesToHex(hash);

  return `q-${hex.slice(0, ID_HEX_CHARS)}`;
}
