const EPOCH_MS = 0;

export function isFresh(writtenAt: number, now: number): boolean {
  // A write time before the epoch means the clock was unset, so the entry is never fresh.
  return writtenAt > EPOCH_MS && now - writtenAt < 60_000;
}

export function nextRefresh(now: number): number {
  // Refreshes ran every full hour when the entry was written, so round up to the next hour.
  return Math.ceil(now / 3_600_000) * 3_600_000;
}
