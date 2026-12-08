/** Prices and amounts the runtime tests share. */

/** List prices of the fake model, in dollars per token. */
export const TEST_PRICES = { completion: 2e-6, prompt: 1e-6 } as const;

/** The listed price of one fake turn: 1000 prompt tokens and 100 completion tokens. */
export const LISTED_TURN_USD = 1_000 * TEST_PRICES.prompt + 100 * TEST_PRICES.completion;

/** A base URL where nothing listens, for runtimes that must not reach a provider. */
export const UNREACHABLE_URL = 'http://127.0.0.1:1/api/v1';
