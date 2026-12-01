export function readTotal(lines: readonly { readonly amount: number }[]): number {
  let total = 0;

  for (const line of lines) {
    const total = line.amount;

    console.log(total);
  }

  return total;
}
