export function readTotal(lines: readonly { readonly amount: number }[]): number {
  let total = 0;

  for (const line of lines) {
    const amount = line.amount;

    total += amount;
  }

  return total;
}
