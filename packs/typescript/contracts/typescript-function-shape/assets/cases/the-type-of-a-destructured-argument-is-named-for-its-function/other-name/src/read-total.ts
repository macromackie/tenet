type TotalInput = { readonly lines: readonly number[] };

export function readTotal({ lines }: TotalInput): number {
  return lines.length;
}
