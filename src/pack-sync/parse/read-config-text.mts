/** Reading `tenet.toml` as an `Option<string>` Effect with ENOENT mapped to `Option.none()`. */
import { readFile } from 'node:fs/promises';
import { Effect, Option } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';
import { CONFIG_FILE } from '../constants.mts';
import type { PackSyncError } from '../types.mts';

/** Input of `readConfigText`. */
type ReadConfigTextInput = { readonly disk: string };

type ErrorInput = { readonly error: unknown };
type ConfigFailure = { readonly error: PackSyncError; readonly isMissing: boolean };

/** Tell whether an error is a Node ENOENT filesystem error. */
function isNotFound({ error }: ErrorInput): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Convert an unknown I/O error into a `PackSyncError` for `tenet.toml`. */
function mapConfigError({ error }: ErrorInput): PackSyncError {
  if (error instanceof Error) {
    return buildSyncError({ problem: { message: error.message, path: CONFIG_FILE } });
  }

  return buildSyncError({ problem: { message: 'cannot access tenet.toml', path: CONFIG_FILE } });
}

/** Map a `tenet.toml` read error into a `ConfigFailure`. */
function handleReadError(error: unknown): ConfigFailure {
  return { error: mapConfigError({ error }), isMissing: isNotFound({ error }) };
}

/** Recover from missing `tenet.toml` with `Option.none()`, failing on other errors. */
function handleReadFailure(failure: ConfigFailure): Effect.Effect<Option.Option<string>, PackSyncError> {
  if (failure.isMissing) {
    const none = Option.none<string>();

    return Effect.succeed(none);
  }

  return Effect.fail(failure.error);
}

/** Wrap existing `tenet.toml` text in `Option.some()`. */
function wrapConfigContent(content: string): Effect.Effect<Option.Option<string>, PackSyncError> {
  const some = Option.some(content);

  return Effect.succeed(some);
}

/** Read `tenet.toml` at `disk`, returning `Option.none()` when the file is absent. */
export function readConfigText({ disk }: ReadConfigTextInput): Effect.Effect<Option.Option<string>, PackSyncError> {
  async function tryRead(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const attempt = Effect.tryPromise({ catch: handleReadError, try: tryRead });

  return Effect.matchEffect(attempt, { onFailure: handleReadFailure, onSuccess: wrapConfigContent });
}
