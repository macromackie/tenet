/** Scripted keeper readings for gate tests. */

import type { State } from '../../../protocol/index.mts';
import type { ReadingScript } from './build-fake-read.mts';

/** Input of `buildReadingScript`. `changes` replaces the answers on some cases. */
export type BuildReadingScriptInput = { readonly changes?: Readonly<Record<string, readonly State[]>> };

/** A reading that gives the expected answer three times on every standard case and on `drop-cap`. */
export function buildReadingScript({ changes = {} }: BuildReadingScriptInput): ReadingScript {
  const steady: Readonly<Record<string, readonly State[]>> = {
    'as-is': ['holds', 'holds', 'holds'],
    'ceil-instead-of-floor': ['violated', 'violated', 'violated'],
    'drop-cap': ['violated', 'violated', 'violated'],
    'trunc-for-floor': ['holds', 'holds', 'holds'],
  };

  const entries = Object.entries({ ...steady, ...changes });

  return new Map(entries);
}
