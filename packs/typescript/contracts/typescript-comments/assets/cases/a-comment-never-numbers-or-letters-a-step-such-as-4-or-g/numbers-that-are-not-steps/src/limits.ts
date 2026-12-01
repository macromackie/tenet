// 404 means the order was removed, so the client stops polling.
export const GONE = 404;

// 3 retries cover a restart of the worker, 1.5 seconds apart.
export const RETRIES = 3;

// A retry waits longer each time, e.g. 1.5 then 3 seconds.
export const DELAY_MS = 1500;

// I.e. the first call is never delayed.
export const FIRST_DELAY_MS = 0;
