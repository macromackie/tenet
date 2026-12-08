/** Formats a millisecond duration as `820ms`, `1.2s`, or `2m 05s`. */

const SECOND_MS = 1_000;
const TENTH_MS = 100;
const MINUTE_SECONDS = 60;
const SECOND_PAD_WIDTH = 2;

/** Input of `formatDuration`. */
type FormatDurationInput = { readonly ms: number };

/** Formats a run time in milliseconds as `820ms`, `1.2s`, or `2m 05s`. */
export function formatDuration({ ms }: FormatDurationInput): string {
  const seconds = Math.floor(ms / SECOND_MS);

  if (seconds === 0) {
    return `${String(ms)}ms`;
  }

  if (seconds < MINUTE_SECONDS) {
    const tenths = Math.floor((ms % SECOND_MS) / TENTH_MS);

    return `${String(seconds)}.${String(tenths)}s`;
  }

  const minutes = Math.floor(seconds / MINUTE_SECONDS);
  const rest = String(seconds % MINUTE_SECONDS).padStart(SECOND_PAD_WIDTH, '0');

  return `${String(minutes)}m ${rest}s`;
}
