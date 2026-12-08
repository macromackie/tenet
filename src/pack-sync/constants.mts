/** Shared filenames, folder names, and validation patterns of pack sync. */

/** The configuration file at the project root. */
export const CONFIG_FILE = 'tenet.toml';

/** The document filename of a contract folder. */
export const CONTRACT_FILE = 'CONTRACT.md';

/** The assets folder inside a contract folder. */
export const ASSETS_DIRECTORY = 'assets';

/** The cases folder inside `assets/`. */
export const CASES_DIRECTORY = 'cases';

/** The checks folder inside `assets/`. */
export const CHECKS_DIRECTORY = 'checks';

/** The receipt filename inside `assets/`. */
export const RECEIPT_FILE = 'receipt.json';

/** The project-owned keeper notes file inside `assets/`. */
export const NOTES_FILE = 'notes.md';

/** The pack manifest filename at the root of a pack folder. */
export const MANIFEST_FILE = 'pack.toml';

/** Lower-case kebab-case name pattern for packs and contracts. */
export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/v;

/** Maximum allowed characters in a pack or contract name. */
export const MAX_NAME_LENGTH = 64;

/** Return value of `indexOf` when no match is found. */
export const NOT_FOUND = -1;

/** Concurrency limit for local filesystem operations. */
export const IO_CONCURRENCY = 8;
