export const internals = { calls: 0, cache: new Map<string, number>() };

export function _roundCents(amount: number): number {
  internals.calls += 1;
  return Math.round(amount * 100) / 100;
}

export function receiptTotal(amounts: number[]): number {
  return _roundCents(amounts.reduce((sum, amount) => sum + amount, 0));
}
