function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function receiptTotal(amounts: number[]): number {
  return roundCents(amounts.reduce((sum, amount) => sum + amount, 0));
}
