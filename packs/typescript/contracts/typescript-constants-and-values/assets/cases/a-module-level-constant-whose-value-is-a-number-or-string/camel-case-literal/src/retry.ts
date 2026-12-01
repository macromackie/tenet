const maxRetries = 3;

export function canRetry(attempt: number): boolean {
  return attempt < maxRetries;
}
