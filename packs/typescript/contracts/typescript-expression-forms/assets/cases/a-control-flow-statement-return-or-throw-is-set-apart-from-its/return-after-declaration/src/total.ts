export function total(prices: number[]): number {
  const sum = prices.reduce((left, right) => left + right, 0);
  return sum;
}
