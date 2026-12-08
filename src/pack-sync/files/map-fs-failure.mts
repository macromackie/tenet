/** Mapping unknown Node filesystem errors into an optional error code and `PackSyncError`. */
import { Option } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';
import { PackSyncError } from '../types.mts';

/** Structured filesystem failure holding an optional Node error code and wrapped `PackSyncError`. */
export type FsFailure = { readonly code: Option.Option<string>; readonly error: PackSyncError };

/** Input of `mapFsFailure`. */
type MapFsFailureInput = { readonly error: unknown; readonly fallback?: string; readonly path: string };

type ErrorInput = { readonly error: unknown };

/** Extract a Node error code string when present on `error`. */
function readFsCode({ error }: ErrorInput): Option.Option<string> {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return Option.some(error.code);
  }

  return Option.none();
}

/** Extract an optional Node error code and wrapped `PackSyncError` from an unknown filesystem failure. */
export function mapFsFailure({ error, fallback = 'filesystem operation failed', path }: MapFsFailureInput): FsFailure {
  const code = readFsCode({ error });

  if (error instanceof PackSyncError) {
    return { code, error };
  }

  if (error instanceof Error) {
    return { code, error: buildSyncError({ problem: { message: error.message, path } }) };
  }

  return { code, error: buildSyncError({ problem: { message: fallback, path } }) };
}
