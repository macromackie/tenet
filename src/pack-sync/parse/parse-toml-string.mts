/** Parsing one TOML string scalar (`"..."` or `'...'`). */
import { Option, Result } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';

/** Input of `parseTomlString`. */
type ParseTomlStringInput = { readonly path: string; readonly raw: string };

type DecodeDoubleInput = { readonly raw: string };

/** Decode a JSON string literal, returning `Option.none()` when invalid or not a string. */
function readJsonString({ raw }: DecodeDoubleInput): Option.Option<string> {
  const value: unknown = JSON.parse(raw);

  if (typeof value === 'string') {
    return Option.some(value);
  }

  return Option.none();
}

/** Safely decode a double-quoted TOML string scalar using JSON string rules. */
function decodeDoubleQuoted({ raw }: DecodeDoubleInput): Option.Option<string> {
  const parsed = Result.try(() => readJsonString({ raw }));

  if (Result.isSuccess(parsed)) {
    return parsed.success;
  }

  return Option.none();
}

/** Parse one TOML string scalar (`"..."` or `'...'`). */
export function parseTomlString({ path, raw }: ParseTomlStringInput): string {
  const trimmed = raw.trim();

  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const decoded = decodeDoubleQuoted({ raw: trimmed });

    if (Option.isSome(decoded)) {
      return decoded.value;
    }
  }

  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }

  const message = `expected a string, got ${JSON.stringify(trimmed)}`;

  throw buildSyncError({ problem: { message, path } });
}
