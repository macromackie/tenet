const MAX_RETRIES = 3;
export const RETRY_LABEL = 'retry';
const startedAt = Date.now();

export function readRetryState(attempt: number): string {
  return attempt < MAX_RETRIES ? `${RETRY_LABEL} after ${Date.now() - startedAt}` : 'stop';
}
