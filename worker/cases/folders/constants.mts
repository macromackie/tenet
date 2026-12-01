/** The folder names that place a contract's folder in the tree, in the state directory and in a view. */

/** The folder that holds a scope's contracts. */
export const CONTRACTS_DIRECTORY = '.contracts';

/** The state directory's folder that mirrors every contract folder of a private run. */
export const PRIVATE_DIRECTORY = 'private';

/**
 * The project's default state directory. A view always leaves it out, and a view of a private run whose state
 * directory lies outside the project holds that state directory's `private/` folder here.
 */
export const DEFAULT_STATE_DIRECTORY = '.tenet';
