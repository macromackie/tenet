// The server drops requests above this size,
// and the client retries them once with the body split in two.
export const MAX_BYTES = 1024;

// `MAX_RETRIES` counts the first call too.
export const MAX_RETRIES = 3;

// 30 seconds is the longest the proxy keeps a socket open.
export const TIMEOUT_MS = 30_000;

// eslint-disable-next-line no-console
export const log = console.log;

// @ts-expect-error The provider types lack this option.
export const options: { retries: number } = { retries: 1, extra: true };
