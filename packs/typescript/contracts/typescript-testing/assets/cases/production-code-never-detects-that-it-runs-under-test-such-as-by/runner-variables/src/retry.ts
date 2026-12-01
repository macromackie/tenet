export const retryDelayMs = process.env.JEST_WORKER_ID === undefined ? 1000 : 0;

export const quickRetries = 'VITEST' in process.env;
