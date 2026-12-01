const MAX_AGE_MS = 60_000;

/* Changed in March 2023 after the outage: the limit was 5 minutes before. */
export function isFresh(writtenAt: number, now: number): boolean {
  return now - writtenAt < MAX_AGE_MS;
}
