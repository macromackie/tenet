/** Strict UTF-8 decoding for embedded pack files. */
import { Result } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

/** Input of `decodeUtf8`. */
type DecodeUtf8Input = { readonly bytes: Uint8Array; readonly path: string };

/** Decode bytes as strict UTF-8 text, throwing `PackSyncError` on invalid byte sequences. */
export function decodeUtf8({ bytes, path }: DecodeUtf8Input): string {
  const attempt = Result.try(() => UTF8_DECODER.decode(bytes));

  if (Result.isFailure(attempt)) {
    throw buildSyncError({ problem: { message: 'the file is not UTF-8 text', path } });
  }

  return attempt.success;
}
