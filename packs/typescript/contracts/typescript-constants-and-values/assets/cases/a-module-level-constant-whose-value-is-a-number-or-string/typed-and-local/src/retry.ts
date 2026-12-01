const MAX_RETRIES: number = 3,
  RETRY_LABEL = `retry` as const;

export function readRetryState(attempt: number): string {
  const stop = 'stop';

  return attempt < MAX_RETRIES ? RETRY_LABEL : stop;
}
