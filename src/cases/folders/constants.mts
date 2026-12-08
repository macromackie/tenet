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

/**
 * Dependency and build artifact folders left visible in a view without recursing through them for skipped entries.
 * A skipped entry inside the project hides only `.git`, state folders, replaced scope entries, or contract answers.
 */
export const UNWALKED_DIRECTORIES: ReadonlySet<string> = new Set([
  '.cache',
  '.mypy_cache',
  '.next',
  '.nuxt',
  '.pytest_cache',
  '.ruff_cache',
  '.venv',
  '__pycache__',
  'node_modules',
  'target',
  'venv',
]);
