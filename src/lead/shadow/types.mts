/** Types of shadow rewrites: the piece, its clean versions, and how they compare with the original. */

import type { Kind } from '../../protocol/index.mts';
import type { FoundCandidate } from '../find/index.mts';

/**
 * A piece to rewrite. `path` is relative to the project root, `entry` is the exported function the harness calls,
 * and `isolated` says the piece runs in isolation: it loads nothing at run time but Node's built-in modules.
 */
export type ShadowPiece = { readonly entry: string; readonly isIsolated: boolean; readonly kind: Kind; readonly path: string };

/** One clean version: a module that exports the entry, and a module whose default export generates inputs from a seed. */
export type ShadowVersion = { readonly code: string; readonly inputs: string };

/** Why no shadow was written or compared: the piece is not an isolated function or machine, or its language is not covered. */
export type ShadowSkipped = { readonly kind: 'skipped' | 'unsupported'; readonly reason: string };

/** The clean versions that were written, the jobs that failed, and what they cost. */
export type Shadows = {
  readonly costUsd: number;
  readonly failures: readonly string[];
  readonly kind: 'written';
  readonly versions: readonly ShadowVersion[];
};

/** How the clean versions compared with the original. `disagreements` counts inputs on which the clean versions disagree. */
export type ShadowComparison =
  | ShadowSkipped
  | { readonly candidates: readonly FoundCandidate[]; readonly disagreements: number; readonly inputs: number; readonly kind: 'compared' }
  | { readonly kind: 'failed'; readonly reason: string };

/** The extensions a shadow module is written with: TypeScript as `.mts`, JavaScript as `.mjs`. */
export type ShadowExtension = '.mjs' | '.mts';
