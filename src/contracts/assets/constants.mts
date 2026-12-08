/** Path and size constants for a contract's `assets/` folder. */

/** The folder of a contract that holds what Tenet generates. */
export const ASSETS_DIRECTORY = 'assets';

/** The folder of cases files under `assets/`. */
export const CASES_DIRECTORY = 'cases';

/** The folder of check scripts and helpers under `assets/`. */
export const CHECKS_DIRECTORY = 'checks';

/** The path of a keeper's notes under `assets/`. */
export const NOTES_FILE = 'notes.md';

/** The largest `notes.md`, in UTF-8 bytes (16 KiB). */
export const NOTES_BYTES = 16_384;

/** The three optional sections of `notes.md`, in required order. */
export const NOTES_SECTIONS = ['Scope', 'Answers', 'Learned'] as const;

/** The path of the open questions file under `assets/`. */
export const QUESTIONS_FILE = 'questions.json';

/** The path of the receipt file under `assets/`. */
export const RECEIPT_FILE = 'receipt.json';
