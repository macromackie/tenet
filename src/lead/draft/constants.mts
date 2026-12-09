/** The bounds and fixed names of drafting. */

/** The most bytes of the piece's own source one draft prompt shows. */
export const MAX_SOURCE_BYTES = 131_072;

/** The most bytes of one file of the piece a draft prompt shows. */
export const MAX_DRAFT_FILE_BYTES = 32_768;

/** The most bytes of imported contracts one draft prompt shows. Contracts past it are named only. */
export const MAX_IMPORTED_BYTES = 49_152;

/** The most clauses one drafted contract has (aligned with `MAX_IMPROVE_CLAUSES_PER_ROUND`). */
export const MAX_CLAUSES = 5;

/** The longest clause sentence. */
export const MAX_SENTENCE_CHARS = 200;

/** The longest contract name. */
export const MAX_NAME_CHARS = 64;

/** The longest description. */
export const MAX_DESCRIPTION_CHARS = 1_024;

/** The most contract names a draft prompt lists as taken. */
export const MAX_LISTED_NAMES = 300;

/** The most paths a governs problem lists. */
export const MAX_LISTED_PATHS = 8;

/** The name of the contract that `[fixed] suite` becomes. */
export const FIXED_SUITE_NAME = 'fixed-suite';

/** The name of the contract that `[fixed] surface` becomes. */
export const FIXED_SURFACE_NAME = 'fixed-surface';

/** Names the fixed contracts hold for the whole run. No drafted contract may take them. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([FIXED_SUITE_NAME, FIXED_SURFACE_NAME]);
