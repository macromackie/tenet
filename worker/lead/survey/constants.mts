/** The bounds of the survey. Each survey job sees at most these many files and bytes. */

/** The most files one survey job holds. */
export const MAX_BATCH_FILES = 40;

/** The most bytes of source one survey job shows, summed over its files. */
export const MAX_BATCH_BYTES = 65_536;

/** The most bytes of one file a survey job shows. The model may read the rest with its `read` tool. */
export const MAX_FILE_BYTES = 16_384;

/** The most project folders a survey job lists, so the model can name an import outside its own folder. */
export const MAX_LISTED_FOLDERS = 200;

/** The folder name that holds contracts. Its files are never surveyed. */
export const CONTRACTS_FOLDER = '.contracts';
