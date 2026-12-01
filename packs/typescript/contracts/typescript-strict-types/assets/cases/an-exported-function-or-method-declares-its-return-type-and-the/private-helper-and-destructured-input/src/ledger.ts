type ReadTotalInput = { readonly lines: readonly number[] };

function count(lines: readonly number[]) {
  return lines.length;
}

export function readTotal({ lines }: ReadTotalInput): number {
  return count(lines);
}
