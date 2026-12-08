/** Formats a UTC calendar date as `YYYY-MM-DD`. */

const YEAR_WIDTH = 4;
const DATE_PART_WIDTH = 2;
const MONTH_OFFSET = 1;

/** Input of `formatDate`. */
type FormatDateInput = Readonly<{ now: Date }>;

/** Formats the UTC calendar date of `now` as `YYYY-MM-DD`. */
export function formatDate({ now }: FormatDateInput): string {
  const rawYear = now.getUTCFullYear();
  const rawMonth = now.getUTCMonth() + MONTH_OFFSET;
  const rawDay = now.getUTCDate();
  const year = String(rawYear).padStart(YEAR_WIDTH, '0');
  const month = String(rawMonth).padStart(DATE_PART_WIDTH, '0');
  const day = String(rawDay).padStart(DATE_PART_WIDTH, '0');

  return `${year}-${month}-${day}`;
}
