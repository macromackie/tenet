type Line = { readonly amount: number };
type ReadSummaryInput = { readonly lines: readonly Line[]; readonly taxRate: number };

export function readSummary({ lines, taxRate }: ReadSummaryInput): string {
  let total = 0;

  for (const line of lines) {
    if (line.amount > 0) {
      total += line.amount;
    }
  }

  const tax = total * taxRate;
  const rounded = Math.round(tax);
  const gross = total + rounded;
  const label = `${gross}`;
  const padded = label.padStart(8);

  console.log(padded);

  return padded;
}
