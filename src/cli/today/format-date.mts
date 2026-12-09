/** Formats a UTC calendar date as `YYYY-MM-DD`. */

const ISO_DATE_LENGTH = 10;

/** Input of `formatDate`. */
type FormatDateInput = Readonly<{ now: Date }>;

/** Formats the UTC calendar date of `now` as `YYYY-MM-DD`. */
export function formatDate({ now }: FormatDateInput): string {
  return now.toISOString().slice(0, ISO_DATE_LENGTH);
}
