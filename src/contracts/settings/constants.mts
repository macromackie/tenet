/** Constants and built-in defaults of `tenet.toml`. */

/** The name of the project settings file at the root. */
export const CONFIG_FILE = 'tenet.toml';

/** The folder name that holds contracts. */
export const CONTRACTS_DIRECTORY = '.contracts';

/** The built-in budget for one command, in dollars. */
export const DEFAULT_BUDGET_USD = 5;

/** The built-in examiner model: strong, fast, and never the keeper's model. */
export const DEFAULT_EXAMINER_MODEL = 'openai/gpt-6.1-terra';

/** The built-in keeper model: small and fast, one per contract. */
export const DEFAULT_KEEPER_MODEL = 'anthropic/claude-haiku-5.5';

/** The built-in lead model: large, one per run. */
export const DEFAULT_LEAD_MODEL = 'anthropic/claude-sonnet-5.5';
