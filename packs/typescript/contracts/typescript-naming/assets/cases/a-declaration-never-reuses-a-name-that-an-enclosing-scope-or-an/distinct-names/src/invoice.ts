export function readTotal(lines: readonly { readonly amount: number }[]): number {
  let total = 0;

  for (const line of lines) {
    total += line.amount;
  }

  return total;
}
