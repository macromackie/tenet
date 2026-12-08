/** Formats a USD cost amount for terminal summary and funnel rows. */

/** One cent, in dollars. */
const CENT_USD = 0.01;

/** Decimal places shown for sub-cent amounts. */
const SUB_CENT_DECIMALS = 3;

/** Decimal places shown for amounts of one cent or more. */
const DOLLAR_DECIMALS = 2;

/** Input of `formatCost`. */
type FormatCostInput = { readonly usd: number };

/** Formats a dollar amount: `$0` when nothing was spent, three decimals below a cent, else two. */
export function formatCost({ usd }: FormatCostInput): string {
  if (usd <= 0 || !Number.isFinite(usd)) {
    return '$0';
  }

  if (usd < CENT_USD) {
    return `$${usd.toFixed(SUB_CENT_DECIMALS)}`;
  }

  return `$${usd.toFixed(DOLLAR_DECIMALS)}`;
}
