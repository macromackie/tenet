type Pair<Left, Right> = { readonly left: Left; readonly right: Right };

export function describeInvoice<Amount, Unit>(
  this: void,
  { left, right }: Pair<Amount, Unit>,
  prices: Map<string, number> = new Map([['a', 1], ['b', 2]]),
  label = `${String(left)}, ${String(right)}`,
): string {
  if (prices.size > 1) {
    return label;
  }

  return [left, right].join(', ');
}
