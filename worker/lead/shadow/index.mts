/** Shadow rewrites: clean versions of a piece written without its body, and the harness that compares them with it. */
export { compareShadows } from './compare-shadows.mts';
export { findShadowCandidates } from './find-shadow-candidates.mts';
export { HARNESS_SOURCE } from './harness-source.mts';
export { ReadRefused } from './read-refused.mts';
export { readShadowPiece, type ReadablePiece, SignatureScan } from './source/index.mts';
export { SHADOW_INSTRUCTIONS } from './shadow-prompt.mts';
export type { ShadowComparison, ShadowPiece, ShadowVersion } from './types.mts';
export { writeShadows } from './write-shadows.mts';
