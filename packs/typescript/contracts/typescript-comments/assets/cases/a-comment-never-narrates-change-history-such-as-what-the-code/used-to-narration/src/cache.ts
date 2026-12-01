const MAX_AGE_MS = 60_000;

export function isFresh(writtenAt: number, now: number): boolean {
  // This used to compare against the clock of the server; now it uses the caller's clock.
  return now - writtenAt < MAX_AGE_MS;
}
