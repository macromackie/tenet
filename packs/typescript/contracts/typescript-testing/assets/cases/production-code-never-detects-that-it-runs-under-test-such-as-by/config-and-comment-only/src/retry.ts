// Tests set RETRY_DELAY_MS to 0, the same way a runner such as VITEST would.
export const retryDelayMs = Number(process.env.RETRY_DELAY_MS ?? '1000');

export const runnerNames = ['VITEST', 'JEST_WORKER_ID'];
