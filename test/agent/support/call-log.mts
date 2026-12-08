/** Keeps what a fake was called with, in order. */
export class CallLog<Entry> {
  readonly #entries: Entry[] = [];

  /** Adds one call. */
  record(entry: Entry): void {
    this.#entries.push(entry);
  }

  /** Every call so far, oldest first. */
  readEntries(): readonly Entry[] {
    return [...this.#entries];
  }
}
