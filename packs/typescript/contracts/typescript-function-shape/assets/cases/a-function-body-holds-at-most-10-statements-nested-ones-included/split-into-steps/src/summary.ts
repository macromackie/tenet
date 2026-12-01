type Line = { readonly amount: number };
type ReadSummaryInput = { readonly lines: readonly Line[]; readonly taxRate: number };

function readTotal(lines: readonly Line[]): number {
  return lines
    .filter((line) => {
      const isPositive = line.amount > 0;

      return isPositive;
    })
    .reduce((sum, line) => sum + line.amount, 0);
}

export function readSummary({ lines, taxRate }: ReadSummaryInput): string {
  const total = readTotal(lines);
  const tax = total * taxRate;
  const rounded = Math.round(tax);
  const gross = total + rounded;
  const label = `${gross}`;
  const padded = label.padStart(8);

  console.log(padded);

  return padded;
}
