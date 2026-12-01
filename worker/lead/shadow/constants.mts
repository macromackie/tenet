/** Named constants of shadow rewrites. */

import type { Kind } from '../../protocol/index.mts';
import type { ShadowExtension } from './types.mts';

/** How many clean versions are written by default. */
export const SHADOW_COUNT = 3;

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

/** The folder, next to the piece in the sandbox view, that holds the clean versions and the harness. */
export const SHADOW_DIRECTORY = '.tenet-shadow';

/** The harness file name. */
export const HARNESS_FILE = 'harness.mjs';

/** The command that runs the harness in its folder. */
export const HARNESS_ARGV = ['node', HARNESS_FILE] as const;

/** The harness's configuration file name. */
export const CONFIG_FILE = 'config.json';

/** The prefix of every line the harness prints. */
export const LINE_PREFIX = 'TENET_SHADOW ';

/** The seed the input generators get when the caller gives none. */
export const DEFAULT_SEED = 1;

/** How many disagreeing inputs a shadow candidate lists for the second reader. The rest are counted. */
export const MAX_LISTED_INPUTS = 5;

/** How many inputs one generator may give. */
export const MAX_GENERATOR_INPUTS = 200;

/** The wall time of one harness run, in milliseconds. */
export const HARNESS_WALL_MS = 120_000;

/** The output cap of one harness run, in bytes. */
export const HARNESS_OUTPUT_BYTES = 8_388_608;

/** The name of the tool a shadow job submits with. */
export const SHADOW_SUBMIT_TOOL = 'submit_shadow';

/** The name of the tool the lead names a shadow candidate's clause with. */
export const SHADOW_CLAUSE_TOOL = 'submit_clause';
