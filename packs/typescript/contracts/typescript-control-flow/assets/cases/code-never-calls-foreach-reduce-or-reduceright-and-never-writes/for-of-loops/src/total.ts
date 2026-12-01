export function total(rows: readonly number[], prices: Record<string, number>): number {
  let sum = 0;

  for (const row of rows) {
    sum += row;
  }

  for (const [name, price] of Object.entries(prices)) {
    sum += name.length * price;
  }

  return sum + rows.map((row) => row * 2).length;
}
