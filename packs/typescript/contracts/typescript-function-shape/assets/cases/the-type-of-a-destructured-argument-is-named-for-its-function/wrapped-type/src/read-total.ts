type ReadTotalInput = { readonly lines: readonly number[] };

export function readTotal({ lines }: Readonly<ReadTotalInput>): number {
  return lines.length;
}
