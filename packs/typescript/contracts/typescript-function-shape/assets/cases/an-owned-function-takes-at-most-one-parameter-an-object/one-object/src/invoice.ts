type FormatLineInput = { readonly amount: number };
type ReadTotalInput = { readonly lines: readonly number[]; readonly taxRate: number };

function formatLine({ amount }: FormatLineInput): string {
  return `${amount}`;
}

export function readTotal({ lines, taxRate }: ReadTotalInput): string {
  return lines.map((amount) => formatLine({ amount: amount * taxRate })).join(',');
}
