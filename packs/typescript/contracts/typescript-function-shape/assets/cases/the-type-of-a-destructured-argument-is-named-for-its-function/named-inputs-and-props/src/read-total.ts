type ReadTotalInput = { readonly lines: readonly number[] };

export function readTotal({ lines }: ReadTotalInput): number {
  return lines.length;
}
