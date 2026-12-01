type FormatLineInput = { readonly amount: number };
type ReadTotalInput = { readonly lines: readonly number[]; readonly taxRate: number };

const formatLine = ({ amount }: FormatLineInput): string => `${amount}`;

export const readTotal = ({ lines, taxRate }: ReadTotalInput): string =>
  lines.map((amount) => formatLine({ amount: amount * taxRate })).join(',');
