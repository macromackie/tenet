/** The bounds of the survey. Each survey job sees at most these many files and bytes. */

/** The most bytes of one file a survey job shows. The model may read the rest with its `read` tool. */
export const MAX_FILE_BYTES = 16_384;

/** The folder name that holds contracts. Its files are never surveyed. */
export const CONTRACTS_FOLDER = '.contracts';
