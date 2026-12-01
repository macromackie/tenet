const MAX_AGE_MS = 60_000;

export function isFresh(writtenAt: number, now: number): boolean {
  // Entries older than a minute are stale because the upstream refreshes every 30 seconds.
  return now - writtenAt < MAX_AGE_MS;
}
