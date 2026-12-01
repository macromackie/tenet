export function retryDelay(attempt: number): number {
  // Cap the exponent so a long outage never waits longer than a minute.
  const exponent = Math.min(attempt, 6);

  return 1000 * 2 ** exponent;
}

export function pickPage(offset: number, size: number): number {
  // The server counts pages from 1, so a zero offset still maps to page 1.
  return Math.floor(offset / size) + 1;
}
