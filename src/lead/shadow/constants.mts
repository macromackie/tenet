/** Named constants of shadow rewrites. */

import type { Kind } from '../../protocol/index.mts';
import type { ShadowExtension } from './types.mts';

/** How many clean versions must load before an input can be compared. */
export const MIN_CLEAN_VERSIONS = 2;

/** The kinds of piece that get shadow rewrites. */
export const SHADOW_KINDS: ReadonlySet<Kind> = new Set(['function', 'machine']);

/** The file extensions of a piece, mapped to the extension its clean versions are written with. */
export const SHADOW_EXTENSIONS: ReadonlyMap<string, ShadowExtension> = new Map([
  ['.cjs', '.mjs'],
  ['.cts', '.mts'],
  ['.js', '.mjs'],
  ['.mjs', '.mjs'],
  ['.mts', '.mts'],
  ['.ts', '.mts'],
]);

/** The harness file name. */
export const HARNESS_FILE = 'harness.mjs';

/** The command that runs the harness in its folder. */
export const HARNESS_ARGV = ['node', HARNESS_FILE] as const;

/** The prefix of every line the harness prints. */
export const LINE_PREFIX = 'TENET_SHADOW ';

/** How many inputs one generator may give. */
export const MAX_GENERATOR_INPUTS = 200;
