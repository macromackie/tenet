type ReadTotalInput = { readonly lines?: readonly number[] };

export const readTotal = ({ lines = [] }: ReadTotalInput = {}): number => lines.length;

export function countLines(lines: readonly number[]): number {
  return lines.length;
}
