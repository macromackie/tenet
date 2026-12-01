type FormatLineInput = { readonly amount: number };
type ReadLinesInput = { readonly lines: readonly FormatLineInput[] };

function formatLine({ amount }: FormatLineInput): string {
  return `${amount}`;
}

export function readLines({ lines }: ReadLinesInput): readonly string[] {
  return lines.map(formatLine);
}
