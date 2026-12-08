/** Scripted `KeyReader` double that yields characters from a preset string. */
import { Option } from 'effect';
import type { KeyReader } from 'tenet/cli';

/** Input of `createTypedKeys`. */
type CreateTypedKeysInput = Readonly<{ keys: string }>;

/** Creates a `KeyReader` yielding each code point of `keys`, then `Option.none()`. */
export function createTypedKeys({ keys }: CreateTypedKeysInput): KeyReader {
  const queue: string[] = [];

  for (const character of keys) {
    queue.push(character);
  }

  async function readKey(): Promise<Option.Option<string>> {
    const next = queue.shift();

    return Option.fromNullishOr(next);
  }

  return { readKey };
}
